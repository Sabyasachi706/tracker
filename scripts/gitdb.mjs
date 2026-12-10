#!/usr/bin/env node
// ---------------------------------------------------------------------------
// gitdb — run SQL-like queries against data/db.json and commit each change.
//
//   node scripts/gitdb.mjs "SELECT * FROM groups"
//   node scripts/gitdb.mjs "SELECT id, description, amount FROM expenses WHERE groupId='EXP-ABC123' ORDER BY amount DESC LIMIT 5"
//   node scripts/gitdb.mjs "INSERT INTO contributions {\"groupId\":\"EXP-ABC123\",\"userId\":\"U-XXXX\",\"amount\":500}"
//   node scripts/gitdb.mjs "UPDATE expenses SET amount=650, category='Food' WHERE id='E-XXXX'"
//   node scripts/gitdb.mjs "DELETE FROM expenses WHERE id='E-XXXX'"
//   node scripts/gitdb.mjs "INSERT INTO transfers {\"groupId\":\"EXP-ABC123\",\"from\":\"U-A\",\"to\":\"U-B\",\"amount\":2000,\"purpose\":\"expense\"}"
//   node scripts/gitdb.mjs create-admin <username> "<Full Name>"
//   node scripts/gitdb.mjs create-user  <username> "<Full Name>"
//   node scripts/gitdb.mjs reset-password <username>
//   node scripts/gitdb.mjs balances <EXP-ID>
//   node scripts/gitdb.mjs log            # the query history (git log of db.json)
//   node scripts/gitdb.mjs validate       # integrity check (also run by CI)
//
// Every write = git pull --rebase → change db.json → git commit -m "<statement>" → git push
// Flags: --no-push (commit only) · --no-commit (just write the file) · --db <path>
// ---------------------------------------------------------------------------
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { pbkdf2Sync, randomBytes } from 'node:crypto';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';
import { dirname, resolve, relative } from 'node:path';
import { summarize, money } from '../js/split.js';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const flag = (f) => { const i = args.indexOf(f); if (i >= 0) { args.splice(i, 1); return true; } return false; };
const opt = (f) => { const i = args.indexOf(f); if (i >= 0) { const v = args[i + 1]; args.splice(i, 2); return v; } return null; };
const NO_PUSH = flag('--no-push');
const NO_COMMIT = flag('--no-commit');
const DB_PATH = resolve(ROOT, opt('--db') || 'data/db.json');
const TABLES = ['users', 'groups', 'contributions', 'expenses', 'transfers'];
const ITERATIONS = 150000; // must match js/auth.js

// ---------- helpers ----------
const die = (msg) => { console.error(`✖ ${msg}`); process.exit(1); };
const git = (...a) => execFileSync('git', a, { cwd: ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
const hasRemote = () => { try { return !!git('remote'); } catch { return false; } };
const rid = (p, n = 8) => { const abc = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; return `${p}-${[...randomBytes(n)].map((b) => abc[b % abc.length]).join('')}`; };
const PREFIX = { users: 'U', groups: 'EXP', contributions: 'C', expenses: 'E', transfers: 'T' };

function load() {
  if (!existsSync(DB_PATH)) die(`No database at ${DB_PATH}`);
  const db = JSON.parse(readFileSync(DB_PATH, 'utf8'));
  for (const t of TABLES) db[t] ||= [];
  return db;
}

function commit(db, statement) {
  const problems = check(db);
  if (problems.length) die(`Change rejected, it would break the database:\n  - ${problems.join('\n  - ')}`);
  db.meta = { ...(db.meta || {}), updatedAt: new Date().toISOString() };
  writeFileSync(DB_PATH, JSON.stringify(db, null, 2) + '\n');
  if (NO_COMMIT) return console.log(`✔ written (not committed): ${statement}`);
  const rel = relative(ROOT, DB_PATH).replace(/\\/g, '/');
  git('add', rel);
  git('commit', '-m', statement, '--', rel);
  console.log(`✔ committed: ${statement}`);
  if (!NO_PUSH && hasRemote()) { git('push'); console.log('✔ pushed'); }
}

/** pull first so we always change the latest data (like a transaction on the newest snapshot) */
function freshDb() {
  if (!NO_COMMIT && hasRemote()) {
    try { git('pull', '--rebase', '--quiet'); } catch (e) { die(`git pull failed — resolve it first.\n${e.stderr || e.message}`); }
  }
  return load();
}

// ---------- tiny SQL parser ----------
function splitTop(s, sep) {
  const out = []; let cur = ''; let q = null; let depth = 0;
  for (const ch of s) {
    if (q) { cur += ch; if (ch === q) q = null; continue; }
    if (ch === "'" || ch === '"') { q = ch; cur += ch; continue; }
    if (ch === '(' || ch === '[' || ch === '{') depth++;
    if (ch === ')' || ch === ']' || ch === '}') depth--;
    cur += ch;
    if (depth === 0 && cur.endsWith(sep)) { out.push(cur.slice(0, -sep.length)); cur = ''; }
  }
  out.push(cur);
  return out.map((x) => x.trim()).filter(Boolean);
}

function value(raw) {
  const v = raw.trim();
  if (/^'.*'$/s.test(v)) return v.slice(1, -1).replace(/''/g, "'");
  if (/^".*"$/s.test(v)) return v.slice(1, -1);
  if (/^null$/i.test(v)) return null;
  if (/^(true|false)$/i.test(v)) return v.toLowerCase() === 'true';
  if (/^-?\d+(\.\d+)?$/.test(v)) return Number(v);
  if (/^[[{]/.test(v)) return JSON.parse(v);
  die(`Cannot read value: ${v} (quote text like 'this')`);
}

function parseWhere(w) {
  if (!w) return () => true;
  const conds = w.split(/\s+AND\s+/i).map((c) => {
    const m = c.match(/^\s*(\w+)\s*(!=|<>|>=|<=|=|>|<|LIKE)\s*(.+?)\s*$/i);
    if (!m) die(`Cannot read condition: ${c}`);
    const [, k, op, raw] = m; const val = value(raw);
    return (r) => {
      const x = r[k];
      switch (op.toUpperCase()) {
        case '=': return Array.isArray(x) ? x.includes(val) : x === val;
        case '!=': case '<>': return x !== val;
        case '>': return x > val; case '<': return x < val;
        case '>=': return x >= val; case '<=': return x <= val;
        case 'LIKE': return new RegExp(`^${String(val).replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/%/g, '.*').replace(/_/g, '.')}$`, 'i').test(String(x ?? ''));
      }
    };
  });
  return (r) => conds.every((c) => c(r));
}

const tableOf = (t) => { const n = t.toLowerCase(); if (!TABLES.includes(n)) die(`Unknown table "${t}". Tables: ${TABLES.join(', ')}`); return n; };
const safe = (t, r) => (t === 'users' ? (({ salt, hash, ...rest }) => rest)(r) : r);

function runSql(sql) {
  const s = sql.trim().replace(/;$/, '');
  let m;

  if ((m = s.match(/^SELECT\s+(.+?)\s+FROM\s+(\w+)(?:\s+WHERE\s+(.+?))?(?:\s+ORDER\s+BY\s+(\w+)(?:\s+(ASC|DESC))?)?(?:\s+LIMIT\s+(\d+))?$/is))) {
    const [, cols, t, where, order, dir, limit] = m;
    const table = tableOf(t);
    let rows = load()[table].filter(parseWhere(where)).map((r) => safe(table, r));
    if (order) rows.sort((a, b) => (a[order] > b[order] ? 1 : a[order] < b[order] ? -1 : 0) * (/desc/i.test(dir || '') ? -1 : 1));
    if (limit) rows = rows.slice(0, Number(limit));
    if (/^COUNT\(\*\)$/i.test(cols.trim())) return console.log(rows.length);
    if (cols.trim() !== '*') { const keep = cols.split(',').map((c) => c.trim()); rows = rows.map((r) => Object.fromEntries(keep.map((k) => [k, r[k]]))); }
    if (!rows.length) return console.log('(no rows)');
    console.table(rows.map((r) => Object.fromEntries(Object.entries(r).map(([k, v]) => [k, Array.isArray(v) ? v.join(',') : v]))));
    return console.log(`${rows.length} row(s)`);
  }

  if ((m = s.match(/^INSERT\s+INTO\s+(\w+)\s+(?:\(([^)]*)\)\s*VALUES\s*\((.*)\)|(\{.*\}))$/is))) {
    const [, t, cols, vals, json] = m;
    const table = tableOf(t);
    if (table === 'users') die('Use create-user / create-admin so the password gets hashed.');
    let row;
    if (json) row = JSON.parse(json);
    else {
      const ks = cols.split(',').map((c) => c.trim()); const vs = splitTop(vals, ',').map(value);
      if (ks.length !== vs.length) die('Column count does not match value count.');
      row = Object.fromEntries(ks.map((k, i) => [k, vs[i]]));
    }
    row = { id: rid(PREFIX[table], table === 'groups' ? 6 : 8), ...row, createdAt: row.createdAt || new Date().toISOString() };
    if (table === 'groups') { row.members ||= row.ownerId ? [row.ownerId] : []; row.status ||= 'open'; row.currency ||= 'INR'; }
    if (table !== 'groups' && !row.date) row.date = row.createdAt.slice(0, 10);
    if (table === 'transfers') row.purpose ||= 'other';
    if (row.createdBy === undefined && table !== 'groups') row.createdBy = row.userId || (row.paidBy !== 'pool' && row.paidBy) || (row.from !== 'pool' && row.from) || 'cli';
    const db = freshDb();
    if (db[table].some((r) => r.id === row.id)) die(`Duplicate id ${row.id}`);
    db[table].push(row);
    return commit(db, `INSERT INTO ${table} ${JSON.stringify(row)}`);
  }

  if ((m = s.match(/^UPDATE\s+(\w+)\s+SET\s+(.+?)\s+WHERE\s+(.+)$/is))) {
    const [, t, sets, where] = m;
    const table = tableOf(t);
    const patch = Object.fromEntries(splitTop(sets, ',').map((a) => {
      const mm = a.match(/^(\w+)\s*=\s*(.+)$/s); if (!mm) die(`Cannot read assignment: ${a}`);
      if (['id', 'salt', 'hash'].includes(mm[1])) die(`Column "${mm[1]}" cannot be changed with UPDATE.`);
      return [mm[1], value(mm[2])];
    }));
    const db = freshDb();
    const rows = db[table].filter(parseWhere(where));
    if (!rows.length) die('No rows matched.');
    rows.forEach((r) => Object.assign(r, patch, { updatedAt: new Date().toISOString() }));
    console.log(`${rows.length} row(s) updated`);
    return commit(db, `UPDATE ${table} SET ${sets} WHERE ${where}`);
  }

  if ((m = s.match(/^DELETE\s+FROM\s+(\w+)(?:\s+WHERE\s+(.+))?$/is))) {
    const [, t, where] = m;
    if (!where) die('DELETE without WHERE is not allowed.');
    const table = tableOf(t);
    const db = freshDb();
    const test = parseWhere(where);
    const before = db[table].length;
    db[table] = db[table].filter((r) => !test(r));
    const n = before - db[table].length;
    if (!n) die('No rows matched.');
    console.log(`${n} row(s) deleted`);
    return commit(db, `DELETE FROM ${table} WHERE ${where}`);
  }

  die('Unsupported query. Use SELECT, INSERT INTO, UPDATE … SET … WHERE, DELETE FROM … WHERE.');
}

// ---------- integrity check ----------
function check(db) {
  const p = [];
  for (const t of TABLES) {
    if (!Array.isArray(db[t])) { p.push(`table "${t}" missing`); continue; }
    const ids = new Set();
    for (const r of db[t]) { if (!r.id) p.push(`${t}: row without id`); else if (ids.has(r.id)) p.push(`${t}: duplicate id ${r.id}`); ids.add(r.id); }
  }
  const users = new Set(db.users.map((u) => u.id));
  const groups = new Map(db.groups.map((g) => [g.id, g]));
  const usernames = new Set();
  for (const u of db.users) {
    if (usernames.has(u.username)) p.push(`users: duplicate username ${u.username}`); usernames.add(u.username);
    if (!u.salt || !u.hash) p.push(`users: ${u.username} has no password hash`);
  }
  if (db.users.length && !db.users.some((u) => u.role === 'superadmin')) p.push('no superadmin account');
  for (const g of db.groups) for (const m of g.members || []) if (!users.has(m)) p.push(`groups ${g.id}: unknown member ${m}`);
  for (const e of db.expenses) {
    if (!groups.has(e.groupId)) p.push(`expenses ${e.id}: unknown group ${e.groupId}`);
    if (!(Number(e.amount) > 0)) p.push(`expenses ${e.id}: amount must be > 0`);
    if (e.paidBy !== 'pool' && !users.has(e.paidBy)) p.push(`expenses ${e.id}: unknown payer ${e.paidBy}`);
  }
  const expenseIds = new Set(db.expenses.map((e) => e.id));
  for (const e of db.expenses) {
    if (e.categories !== undefined && (!Array.isArray(e.categories) || !e.categories.length)) p.push(`expenses ${e.id}: categories must be a non-empty list`);
    if (e.advanceOf && !expenseIds.has(e.advanceOf)) p.push(`expenses ${e.id}: advanceOf points to missing expense ${e.advanceOf}`);
    if (e.totalCost != null && !(Number(e.totalCost) >= Number(e.amount))) p.push(`expenses ${e.id}: totalCost is less than the amount paid`);
  }
  for (const t of db.transfers) {
    if (!groups.has(t.groupId)) p.push(`transfers ${t.id}: unknown group ${t.groupId}`);
    if (!(Number(t.amount) > 0)) p.push(`transfers ${t.id}: amount must be > 0`);
    for (const side of ['from', 'to']) if (t[side] !== 'pool' && !users.has(t[side])) p.push(`transfers ${t.id}: unknown ${side} ${t[side]}`);
    if (t.from === t.to) p.push(`transfers ${t.id}: from and to are the same`);
  }
  for (const c of db.contributions) {
    if (!groups.has(c.groupId)) p.push(`contributions ${c.id}: unknown group ${c.groupId}`);
    if (!(Number(c.amount) > 0)) p.push(`contributions ${c.id}: amount must be > 0`);
    if (!users.has(c.userId)) p.push(`contributions ${c.id}: unknown user ${c.userId}`);
  }
  return p;
}

// ---------- accounts ----------
function askHidden(question) {
  return new Promise((res) => {
    const rl = createInterface({ input: process.stdin, output: process.stdout, terminal: true });
    rl._writeToOutput = (s) => { if (s.includes(question)) process.stdout.write(s); };
    rl.question(question, (a) => { rl.close(); process.stdout.write('\n'); res(a); });
  });
}
const hash = (pw, salt = randomBytes(16).toString('hex')) => ({ salt, hash: pbkdf2Sync(pw, Buffer.from(salt, 'hex'), ITERATIONS, 32, 'sha256').toString('hex') });

async function newPassword() {
  const pw = process.env.GITDB_PASSWORD || (await askHidden('Password (min 8 chars): '));
  if (pw.length < 8) die('Password must be at least 8 characters.');
  if (!process.env.GITDB_PASSWORD && pw !== (await askHidden('Repeat password: '))) die('Passwords do not match.');
  return pw;
}

async function createUser(role, username, name) {
  if (!username || !name) die(`Usage: create-${role === 'superadmin' ? 'admin' : 'user'} <username> "<Full Name>"`);
  username = username.toLowerCase();
  if (!/^[a-z0-9_.-]{3,24}$/.test(username)) die('Username: 3–24 chars, lowercase letters, numbers, . _ -');
  const pw = await newPassword();
  const db = freshDb();
  if (db.users.some((u) => u.username === username)) die('Username already exists.');
  const row = { id: rid('U'), username, name, role, ...hash(pw), createdAt: new Date().toISOString() };
  db.users.push(row);
  commit(db, `INSERT INTO users (id, username, name, role) VALUES ('${row.id}', '${username}', '${name.replace(/'/g, "''")}', '${role}')`);
}

async function resetPassword(username) {
  if (!username) die('Usage: reset-password <username>');
  const pw = await newPassword();
  const db = freshDb();
  const u = db.users.find((x) => x.username === username.toLowerCase());
  if (!u) die('No such user.');
  Object.assign(u, hash(pw), { updatedAt: new Date().toISOString() });
  commit(db, `UPDATE users SET hash='***' WHERE username='${u.username}'`);
}

function balances(id) {
  const db = load();
  const g = db.groups.find((x) => x.id === String(id).toUpperCase());
  if (!g) die('No such group.');
  const s = summarize(g, db);
  const name = (uid) => (uid === 'pool' ? 'Pool cash' : db.users.find((u) => u.id === uid)?.name || uid);
  const m = (v) => money(v, g.currency);
  console.log(`\n${g.name} (${g.id}) — ${g.status}`);
  console.log(`Capital ${m(s.capital)} · Spent ${m(s.spent)} · Pool cash ${m(s.poolCash)} · Share/person ${m(s.perHead)}${s.due ? ` · Still due on advances ${m(s.due)}` : ''}\n`);
  console.table(s.rows.map((r) => ({ member: name(r.userId), pooled: m(r.contributed), paid: m(r.paid), sent: m(r.sent), received: m(r.received), share: m(r.share), balance: m(r.balance) })));
  console.log('Who pays whom:');
  if (!s.settlements.length) console.log('  everyone is even');
  s.settlements.forEach((t) => console.log(`  ${name(t.from)} → ${t.to === 'pool' ? 'the pool' : name(t.to)}: ${m(t.amount)}`));
}

// ---------- main ----------
const [cmd, ...rest] = args;
const usage = () => console.log(readFileSync(fileURLToPath(import.meta.url), 'utf8').split('\n').slice(2, 20).map((l) => l.replace(/^\/\/ ?/, '')).join('\n'));
switch ((cmd || '').toLowerCase()) {
  case '': case 'help': case '--help': usage(); break;
  case 'create-admin': await createUser('superadmin', rest[0], rest.slice(1).join(' ')); break;
  case 'create-user': await createUser('user', rest[0], rest.slice(1).join(' ')); break;
  case 'reset-password': await resetPassword(rest[0]); break;
  case 'balances': balances(rest[0]); break;
  case 'log': console.log(git('log', '--format=%h  %ad  %an%n    %s', '--date=short', '--', relative(ROOT, DB_PATH).replace(/\\/g, '/')) || '(no history yet)'); break;
  case 'validate': { const p = check(load()); if (p.length) die(`Database problems:\n  - ${p.join('\n  - ')}`); console.log('✔ database is valid'); break; }
  default: runSql([cmd, ...rest].join(' '));
}
