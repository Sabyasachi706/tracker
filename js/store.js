// ---------------------------------------------------------------------------
// store.js — the "database" layer.
//
// The whole database is one JSON file (data/db.json) inside the GitHub repo
// that also hosts this static site. Reads come from the repo; every write is
// a git commit made through the GitHub Contents API, and the commit message
// is an SQL-like statement (INSERT INTO / UPDATE / DELETE FROM). So the repo's
// `git log -- data/db.json` is the complete, replayable query log.
//
// Modes:
//   github — read/write the repo (writes need a token saved in this browser)
//   local  — keep everything in this browser's localStorage (try-out mode)
// ---------------------------------------------------------------------------

const LS_CFG = 'splitpool.config';
const LS_TOKEN = 'splitpool.token';
const LS_LOCAL = 'splitpool.localdb';

export const TABLES = ['users', 'groups', 'contributions', 'expenses', 'transfers'];

export function emptyDb() {
  return { meta: { app: 'SplitPool', schema: 1 }, users: [], groups: [], contributions: [], expenses: [], transfers: [] };
}

// --- configuration ---------------------------------------------------------

function detectRepo() {
  // https://<owner>.github.io/<repo>/  →  owner, repo
  const host = location.hostname;
  if (!host.endsWith('.github.io')) return { owner: '', repo: '' };
  const owner = host.replace('.github.io', '');
  const first = location.pathname.split('/').filter(Boolean)[0];
  return { owner, repo: first || `${owner}.github.io` };
}

export function getConfig() {
  const detected = detectRepo();
  let saved = {};
  try { saved = JSON.parse(localStorage.getItem(LS_CFG) || '{}'); } catch { /* ignore */ }
  const onGithub = !!detected.owner;
  return {
    mode: saved.mode || (onGithub ? 'github' : 'local'),
    owner: saved.owner || detected.owner,
    repo: saved.repo || detected.repo,
    branch: saved.branch || 'main',
    path: saved.path || 'data/db.json',
  };
}

export function saveConfig(cfg) {
  localStorage.setItem(LS_CFG, JSON.stringify(cfg));
}

export const getToken = () => localStorage.getItem(LS_TOKEN) || '';
export const setToken = (t) => (t ? localStorage.setItem(LS_TOKEN, t.trim()) : localStorage.removeItem(LS_TOKEN));

// --- base64 <-> utf-8 helpers ---------------------------------------------

function b64encode(str) {
  const bytes = new TextEncoder().encode(str);
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}
function b64decode(b64) {
  const bin = atob(b64.replace(/\s/g, ''));
  return new TextDecoder().decode(Uint8Array.from(bin, (c) => c.charCodeAt(0)));
}

function normalize(db) {
  const base = emptyDb();
  const out = { ...base, ...(db || {}) };
  for (const t of TABLES) if (!Array.isArray(out[t])) out[t] = [];
  return out;
}

const clone = (o) => JSON.parse(JSON.stringify(o));

// --- SQL-ish statement text for commit messages ----------------------------

const HIDDEN = new Set(['hash', 'salt']); // never put secrets in commit messages

function lit(v) {
  if (v === null || v === undefined) return 'NULL';
  if (typeof v === 'number' || typeof v === 'boolean') return String(v);
  if (Array.isArray(v)) return `[${v.map(lit).join(',')}]`;
  const s = String(v);
  return `'${(s.length > 40 ? s.slice(0, 37) + '...' : s).replace(/'/g, "''")}'`;
}
function whereSql(where) {
  return Object.entries(where).map(([k, v]) => `${k}=${lit(v)}`).join(' AND ');
}
function rowSql(row) {
  const keys = Object.keys(row).filter((k) => !HIDDEN.has(k));
  return `(${keys.join(', ')}) VALUES (${keys.map((k) => lit(row[k])).join(', ')})`;
}
function setSql(patch) {
  return Object.entries(patch).map(([k, v]) => `${k}=${HIDDEN.has(k) ? "'***'" : lit(v)}`).join(', ');
}
const matches = (where) => (row) => Object.entries(where).every(([k, v]) => row[k] === v);

// --- the store ---------------------------------------------------------------

class Store {
  constructor() {
    this.db = emptyDb();
    this.sha = null;
    this.source = 'empty';
    this.lastCommit = null;
  }

  get config() { return getConfig(); }

  canWrite() {
    const c = this.config;
    if (c.mode === 'local') return true;
    return !!(getToken() && c.owner && c.repo);
  }

  apiUrl(path = this.config.path) {
    const c = this.config;
    return `https://api.github.com/repos/${encodeURIComponent(c.owner)}/${encodeURIComponent(c.repo)}/contents/${path.split('/').map(encodeURIComponent).join('/')}`;
  }

  headers(auth = true) {
    const h = { Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28' };
    const t = getToken();
    if (t && auth) h.Authorization = `Bearer ${t}`;
    return h;
  }

  /** Read any JSON file of the repo → { json (null if missing), sha }. */
  async readFile(path, { auth = true } = {}) {
    const c = this.config;
    const res = await fetch(`${this.apiUrl(path)}?ref=${encodeURIComponent(c.branch)}&t=${Date.now()}`, { headers: this.headers(auth), cache: 'no-store' });
    if (res.status === 404) return { json: null, sha: null }; // file not created yet
    if (!res.ok) throw new Error(`GitHub read failed (${res.status}). Check repo/branch/token in Settings.`);
    const body = await res.json();
    const text = body.content ? b64decode(body.content) : await (await fetch(body.download_url, { cache: 'no-store' })).text();
    return { json: JSON.parse(text || 'null'), sha: body.sha };
  }

  /**
   * Change one JSON file as one commit. `fn(draft)` edits a fresh copy of the
   * latest file and may throw to abort. On a conflict the file is re-read and
   * `fn` re-applied. Needs a write token in this browser.
   */
  async writeFile(path, statement, fn, empty = () => ({})) {
    const c = this.config;
    if (!(getToken() && c.owner && c.repo)) throw new Error('This browser is read-only. Add a write token in Settings to save changes.');
    for (let attempt = 0; attempt < 3; attempt++) {
      const fresh = await this.readFile(path);
      const draft = fresh.json ? clone(fresh.json) : empty();
      const result = fn(draft);
      const res = await fetch(this.apiUrl(path), {
        method: 'PUT',
        headers: { ...this.headers(), 'Content-Type': 'application/json' },
        body: JSON.stringify({
          message: statement,
          content: b64encode(JSON.stringify(draft, null, 2) + '\n'),
          branch: c.branch,
          ...(fresh.sha ? { sha: fresh.sha } : {}),
        }),
      });
      if (res.ok) {
        const body = await res.json();
        return { result, draft, sha: body.content?.sha || null, commit: { statement, sha: body.commit?.sha, url: body.commit?.html_url } };
      }
      if (res.status === 409 || res.status === 422) continue; // stale sha → retry on latest
      const err = await res.json().catch(() => ({}));
      if (res.status === 401) throw new Error('GitHub rejected the token (401). It may have been removed or replaced.');
      if (res.status === 403 || res.status === 404) throw new Error(`Token cannot write to ${c.owner}/${c.repo} (${res.status}). It needs "Contents: read & write".`);
      throw new Error(err.message || `GitHub write failed (${res.status})`);
    }
    throw new Error('Too many simultaneous edits — please try again.');
  }

  async fetchRemote() {
    const r = await this.readFile(this.config.path);
    return { db: normalize(r.json || {}), sha: r.sha };
  }

  async fetchStatic() {
    const res = await fetch(`data/db.json?t=${Date.now()}`, { cache: 'no-store' });
    if (!res.ok) throw new Error('static db not found');
    return normalize(await res.json());
  }

  async load() {
    const c = this.config;
    if (c.mode === 'local') {
      const saved = localStorage.getItem(LS_LOCAL);
      if (saved) { this.db = normalize(JSON.parse(saved)); this.source = 'browser storage'; return; }
      try { this.db = await this.fetchStatic(); } catch { this.db = emptyDb(); }
      this.source = 'browser storage (seeded)';
      return;
    }
    // github mode: prefer the API (always fresh + gives us the sha); fall back to the published file
    if (c.owner && c.repo) {
      try {
        const r = await this.fetchRemote();
        this.db = r.db; this.sha = r.sha; this.source = `${c.owner}/${c.repo}@${c.branch}`;
        return;
      } catch (e) {
        if (getToken()) throw e; // a real error the user should see
      }
    }
    this.db = await this.fetchStatic().catch(() => emptyDb());
    this.source = 'published site copy (may lag a few minutes)';
  }

  /**
   * Apply one change as one commit. `fn(draft)` mutates a fresh copy of the
   * latest DB and may throw to abort. On a conflict (someone committed first)
   * the latest DB is re-fetched and `fn` is re-applied.
   */
  async mutate(statement, fn) {
    const c = this.config;
    if (c.mode === 'local') {
      const draft = clone(this.db);
      const result = fn(draft);
      localStorage.setItem(LS_LOCAL, JSON.stringify(draft));
      this.db = draft;
      this.lastCommit = { statement, local: true };
      return result;
    }
    const out = await this.writeFile(c.path, statement, (raw) => {
      const draft = normalize(raw);
      const result = fn(draft);
      draft.meta = { ...draft.meta, updatedAt: new Date().toISOString() };
      Object.keys(raw).forEach((k) => delete raw[k]);
      Object.assign(raw, draft);
      return result;
    }, emptyDb);
    this.db = normalize(out.draft);
    this.sha = out.sha;
    this.lastCommit = out.commit;
    return out.result;
  }

  // --- SQL-like API ---------------------------------------------------------

  select(table, where = {}) { return this.db[table].filter(matches(where)); }
  get(table, id) { return this.db[table].find((r) => r.id === id) || null; }

  insert(table, row) {
    return this.mutate(`INSERT INTO ${table} ${rowSql(row)}`, (d) => { d[table].push(row); return row; });
  }

  update(table, where, patch) {
    return this.mutate(`UPDATE ${table} SET ${setSql(patch)} WHERE ${whereSql(where)}`, (d) => {
      const rows = d[table].filter(matches(where));
      if (!rows.length) throw new Error(`No ${table} row matches ${whereSql(where)} (it may have been deleted).`);
      rows.forEach((r) => Object.assign(r, patch, { updatedAt: new Date().toISOString() }));
      return rows.length;
    });
  }

  remove(table, where) {
    return this.mutate(`DELETE FROM ${table} WHERE ${whereSql(where)}`, (d) => {
      const before = d[table].length;
      d[table] = d[table].filter((r) => !matches(where)(r));
      return before - d[table].length;
    });
  }

  /** Several statements in one commit, e.g. cascading deletes. */
  transaction(statements, fn) {
    return this.mutate(statements.join('; '), fn);
  }

  resetLocal() { localStorage.removeItem(LS_LOCAL); }
}

export const store = new Store();
