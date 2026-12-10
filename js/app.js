import { store, getConfig, saveConfig, getToken, setToken } from './store.js';
import { hashPassword, verifyPassword, validatePassword, validateUsername } from './auth.js';
import { summarize, money, categoriesOf } from './split.js';
import * as access from './keyring.js';

// ---------------------------------------------------------------------------
// helpers
// ---------------------------------------------------------------------------
const $ = (s, el = document) => el.querySelector(s);
const SESSION = 'splitpool.session';
const CATEGORIES = [
  ['Hotel', '🏨', 'var(--teal-soft)'], ['Travel', '✈️', 'var(--blue-soft)'], ['Cab', '🚕', 'var(--cream)'],
  ['Fuel', '⛽', 'var(--orange-soft)'], ['Food', '🍽️', 'var(--cream)'], ['Shopping', '🛍️', 'var(--orange-soft)'],
  ['Groceries', '🛒', 'var(--teal)'], ['Tickets', '🎟️', 'var(--blue-soft)'], ['Activities', '🎉', 'var(--cream-soft)'],
  ['Transport', '🚌', 'var(--cream-soft)'], ['Utilities', '💡', 'var(--blue-soft)'], ['Medical', '💊', 'var(--teal-soft)'],
  ['Other', '📦', 'var(--teal-soft)'],
];
const PURPOSES = {
  expense: 'To pay an expense for the group',
  advance: 'Advance — money to spend for the group later',
  settle: 'Paying back / settling up',
  other: 'Other',
};
const CURRENCIES = ['INR', 'USD', 'EUR', 'GBP', 'AED', 'SGD', 'AUD', 'CAD', 'JPY'];

const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const nowIso = () => new Date().toISOString();
const today = () => new Date().toISOString().slice(0, 10);
const fmtDate = (d) => (d ? new Date(d + (d.length === 10 ? 'T00:00:00' : '')).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' }) : '');
function rid(prefix, len = 8) {
  const abc = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const b = crypto.getRandomValues(new Uint8Array(len));
  return `${prefix}-${[...b].map((x) => abc[x % abc.length]).join('')}`;
}
const initials = (n) => (n || '?').split(/\s+/).map((w) => w[0]).slice(0, 2).join('').toUpperCase();
const hueOf = (id) => [...String(id)].reduce((s, c) => s + c.charCodeAt(0), 0) % 4;
const avatar = (u) => `<span class="avatar c${hueOf(u?.id || '?')}" aria-hidden="true">${esc(initials(u?.name))}</span>`;
const cat = (name) => CATEGORIES.find((c) => c[0] === name) || [name || 'Other', '📦', 'var(--teal-soft)'];
const catChips = (e) => categoriesOf(e).map((c) => { const [n, i] = cat(c); return `<span class="tag">${i} ${esc(n)}</span>`; }).join('');

const ICONS = {
  home: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M3 11l9-7 9 7"/><path d="M5 10v10h14V10"/></svg>',
  admin: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3l8 3v6c0 4.5-3.4 8.3-8 9-4.6-.7-8-4.5-8-9V6z"/><path d="M9 12l2 2 4-4"/></svg>',
  settings: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/></svg>',
  plus: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M12 5v14M5 12h14"/></svg>',
  edit: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z"/></svg>',
  trash: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M3 6h18M8 6V4h8v2M6 6l1 14h10l1-14"/></svg>',
  refresh: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M21 12a9 9 0 1 1-3-6.7L21 8"/><path d="M21 3v5h-5"/></svg>',
  logout: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><path d="M16 17l5-5-5-5M21 12H9"/></svg>',
  back: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M15 18l-6-6 6-6"/></svg>',
};

// ---------------------------------------------------------------------------
// session & permissions
// ---------------------------------------------------------------------------
function me() {
  const id = localStorage.getItem(SESSION);
  return id ? store.db.users.find((u) => u.id === id) || null : null;
}
const isAdmin = (u = me()) => u?.role === 'superadmin';
const userById = (id) => store.db.users.find((u) => u.id === id);
const nameOf = (id) => (id === 'pool' ? 'Pool cash' : id === 'cli' ? 'Admin (CLI)' : userById(id)?.name || 'Removed user');
const canManageGroup = (g, u = me()) => !!u && (isAdmin(u) || g.ownerId === u.id);
const isMember = (g, u = me()) => !!u && g.members.includes(u.id);
const canEditExpense = (e, g, u = me()) => !!u && g.status !== 'settled' && (canManageGroup(g, u) || e.createdBy === u.id || e.paidBy === u.id);
const canEditContribution = (c, g, u = me()) => !!u && g.status !== 'settled' && (canManageGroup(g, u) || c.createdBy === u.id || c.userId === u.id);
const canEditTransfer = (t, g, u = me()) => !!u && g.status !== 'settled' && (canManageGroup(g, u) || t.createdBy === u.id || t.from === u.id || t.to === u.id);
const canRecord = (from, to, g, u = me()) => !!u && g.status !== 'settled' && (canManageGroup(g, u) || from === u.id || to === u.id);

// ---------------------------------------------------------------------------
// toasts, modal forms
// ---------------------------------------------------------------------------
function toast(html, kind = '') {
  const t = document.createElement('div');
  t.className = `toast ${kind}`;
  t.innerHTML = html;
  $('#toasts').append(t);
  setTimeout(() => t.remove(), kind === 'error' ? 7000 : 4500);
}
/**
 * Confirmation after a save: a title plus only the details that changed
 * (e.g. "Amount: ₹5,000 → ₹6,000"). The full commit stays in git history.
 */
function committed(what, details = []) {
  const lines = (Array.isArray(details) ? details : [details]).filter(Boolean);
  const list = lines.length ? `<ul class="changes">${lines.map((l) => `<li>${l}</li>`).join('')}</ul>` : '';
  toast(`<b>${esc(what)}</b>${list}`);
}

const FIELD_LABELS = {
  description: 'Description', amount: 'Amount', paidBy: 'Paid by', categories: 'Categories', isAdvance: 'Advance',
  totalCost: 'Full bill', date: 'Date', userId: 'Contributed by', note: 'Note', from: 'Sent by', to: 'Received by',
  purpose: 'Purpose', name: 'Name', currency: 'Currency',
};
function showValue(key, val, cur) {
  if (key === 'isAdvance') return val ? 'Yes' : 'No'; // missing on older records = No
  if (val === undefined || val === null || val === '' || (Array.isArray(val) && !val.length)) return '—';
  if (key === 'amount' || key === 'totalCost') return money(val, cur);
  if (['paidBy', 'userId', 'from', 'to'].includes(key)) return nameOf(val);
  if (key === 'categories') return val.map((c) => cat(c)[0]).join(', ');
  if (key === 'date') return fmtDate(val);
  if (key === 'purpose') return PURPOSES[val] || val;
  return String(val);
}
/** Lines like "<b>Amount</b>: ₹5,000 → ₹6,000" for the fields an edit actually changed. */
function changeLines(before, patch, cur) {
  const old = { ...before, categories: 'categories' in patch ? categoriesOf(before) : before.categories };
  const out = [];
  for (const [k, v] of Object.entries(patch)) {
    if (!(k in FIELD_LABELS)) continue;
    const a = showValue(k, old[k], cur);
    const b = showValue(k, v, cur);
    if (a !== b) out.push(`<b>${FIELD_LABELS[k]}</b>: ${esc(a)} → ${esc(b)}`);
  }
  return out.length ? out : ['No changes'];
}

function fieldHtml(f) {
  const id = `f_${f.name}`;
  const req = f.required ? 'required' : '';
  const attrs = `id="${id}" name="${esc(f.name)}" ${req} ${f.autocomplete ? `autocomplete="${f.autocomplete}"` : ''} ${f.placeholder ? `placeholder="${esc(f.placeholder)}"` : ''}`;
  const wrap = (html) => (f.showIf ? `<div data-show-if="${esc(f.showIf)}">${html}</div>` : html);
  if (f.type === 'checks') {
    const sel = new Set(f.value || []);
    return wrap(`<fieldset class="field checks"><legend>${esc(f.label)}</legend><div class="check-chips">${f.options.map(([v, l]) =>
      `<label class="check-chip"><input type="checkbox" name="${esc(f.name)}" value="${esc(v)}" ${sel.has(v) ? 'checked' : ''} /><span>${esc(l)}</span></label>`).join('')}</div>${f.hint ? `<small>${f.hint}</small>` : ''}</fieldset>`);
  }
  if (f.type === 'checkbox') {
    return wrap(`<label class="field toggle" for="${id}"><input type="checkbox" id="${id}" name="${esc(f.name)}" ${f.value ? 'checked' : ''} /><span><b>${esc(f.label)}</b>${f.hint ? `<small>${f.hint}</small>` : ''}</span></label>`);
  }
  let control;
  if (f.type === 'select') {
    control = `<select ${attrs}>${f.options.map(([v, l]) => `<option value="${esc(v)}" ${String(v) === String(f.value ?? '') ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select>`;
  } else if (f.type === 'textarea') {
    control = `<textarea ${attrs}>${esc(f.value)}</textarea>`;
  } else {
    const extra = f.type === 'number' ? `min="${f.min ?? '0.01'}" step="${f.step ?? '0.01'}" inputmode="decimal"` : '';
    control = `<input type="${f.type || 'text'}" ${attrs} ${extra} value="${esc(f.value)}" ${f.maxlength ? `maxlength="${f.maxlength}"` : ''} />`;
  }
  return wrap(`<label class="field" for="${id}"><span>${esc(f.label)}</span>${control}${f.hint ? `<small>${f.hint}</small>` : ''}</label>`);
}

function openForm({ title, intro = '', fields = [], submit = 'Save', danger = false, onSubmit }) {
  const back = document.createElement('div');
  back.className = 'modal-backdrop';
  back.innerHTML = `
    <div class="modal" role="dialog" aria-modal="true" aria-labelledby="modal-title">
      <h2 id="modal-title">${esc(title)}</h2>
      ${intro ? `<p class="muted">${intro}</p>` : ''}
      <form novalidate>
        ${fields.map(fieldHtml).join('')}
        <p class="form-error" hidden></p>
        <div class="modal-actions">
          <button type="button" class="btn ghost" data-close>Cancel</button>
          <button type="submit" class="btn ${danger ? 'danger' : 'primary'}">${esc(submit)}</button>
        </div>
      </form>
    </div>`;
  const prevFocus = document.activeElement;
  const close = () => { back.remove(); document.removeEventListener('keydown', onKey); prevFocus?.focus?.(); };
  const onKey = (e) => { if (e.key === 'Escape') close(); };
  document.addEventListener('keydown', onKey);
  back.addEventListener('click', (e) => { if (e.target === back || e.target.closest('[data-close]')) close(); });
  const form = $('form', back);
  const err = $('.form-error', back);
  const btn = $('button[type=submit]', back);
  // show/hide fields that depend on a checkbox (e.g. "full bill" only for advances)
  const syncShowIf = () => back.querySelectorAll('[data-show-if]').forEach((el) => { el.hidden = !form.elements[el.dataset.showIf]?.checked; });
  form.addEventListener('change', syncShowIf);
  syncShowIf();
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!form.reportValidity()) return;
    const fd = new FormData(form);
    const values = Object.fromEntries(fd);
    for (const k in values) if (typeof values[k] === 'string' && !/password|token/i.test(k)) values[k] = values[k].trim();
    for (const f of fields) {
      if (f.type === 'checks') values[f.name] = fd.getAll(f.name);
      if (f.type === 'checkbox') values[f.name] = fd.has(f.name);
    }
    btn.disabled = true;
    const label = btn.textContent;
    btn.textContent = 'Saving…';
    err.hidden = true;
    try {
      await onSubmit(values);
      close();
      render();
    } catch (ex) {
      err.textContent = ex.message || String(ex);
      err.hidden = false;
    } finally {
      btn.disabled = false;
      btn.textContent = label;
    }
  });
  document.body.append(back);
  ($('input, select, textarea', back) || btn).focus();
}

const confirmBox = (title, message, submit, onYes) => openForm({ title, intro: message, submit, danger: true, onSubmit: onYes });

const amountOk = (v) => {
  const n = Number(v);
  if (!isFinite(n) || n <= 0) throw new Error('Enter an amount greater than zero.');
  if (n > 1e9) throw new Error('That amount looks too large.');
  return Math.round(n * 100) / 100;
};

// ---------------------------------------------------------------------------
// router
// ---------------------------------------------------------------------------
function route() {
  const [name = 'home', ...rest] = location.hash.replace(/^#\/?/, '').split('/');
  return { name, arg: decodeURIComponent(rest.join('/')) };
}
const go = (hash) => { if (location.hash === hash) render(); else location.hash = hash; };

const ui = { tab: {}, filter: {} }; // per-group selected tab and category filter

function render() {
  const r = route();
  const u = me();
  const publicRoutes = ['login', 'register'];
  if (!u && !publicRoutes.includes(r.name)) return go('#/login');
  if (u && publicRoutes.includes(r.name)) return go('#/home');

  renderChrome(u, r);
  const views = { login: viewLogin, register: viewRegister, home: viewHome, group: viewGroup, admin: viewAdmin, settings: viewSettings };
  const view = views[r.name] || viewHome;
  if (r.name === 'admin' && !isAdmin(u)) return go('#/home');
  $('#app').className = '';
  $('#app').innerHTML = view(r.arg);
  document.title = `${({ login: 'Log in', register: 'Create account', group: store.get('groups', r.arg)?.name || 'Group', admin: 'Admin', settings: 'Settings' })[r.name] || 'Home'} · SplitPool`;
}

function renderChrome(u, r) {
  const items = u ? [['home', 'Home', ICONS.home], ...(isAdmin(u) ? [['admin', 'Admin', ICONS.admin]] : []), ['settings', 'Settings', ICONS.settings]] : [];
  const active = r.name === 'group' ? 'home' : r.name;
  $('#nav').innerHTML = items.map(([k, l, i]) => `<a href="#/${k}" ${k === active ? 'aria-current="page"' : ''}>${i}<span>${l}</span></a>`).join('');
  $('#nav').hidden = !u;
  $('#who').innerHTML = u
    ? `<button class="btn icon ghost" data-act="refresh" title="Reload latest data" aria-label="Reload latest data">${ICONS.refresh}</button>
       ${avatar(u)}<span class="name small"><b>${esc(u.name)}</b>${isAdmin(u) ? ' <span class="chip role">superadmin</span>' : ''}</span>
       <button class="btn icon ghost" data-act="logout" title="Log out" aria-label="Log out">${ICONS.logout}</button>`
    : `<button class="btn icon ghost" data-act="refresh" title="Reload latest data" aria-label="Reload latest data">${ICONS.refresh}</button>`;

  const cfg = getConfig();
  let banner = '';
  if (cfg.mode === 'local') {
    banner = `<div class="banner"><span>🧪 <b>Local try-out mode</b> — data stays in this browser only.</span>${u ? '<a class="btn small" href="#/settings">Connect GitHub</a>' : ''}</div>`;
  } else if (!store.canWrite()) {
    if (access.isOn() && u) {
      banner = `<div class="banner warn"><span>🔒 <b>Read-only on this device.</b> Enter the invite code once to get saving access.</span><button class="btn small" data-act="enter-invite">Enter invite code</button></div>`;
    } else if (access.loadedOff() && u) {
      banner = `<div class="banner warn"><span>⏸️ <b>Saving is switched off</b> by the superadmin. You can still browse.</span>${isAdmin(u) ? '<a class="btn small" href="#/admin">Turn it on</a>' : ''}</div>`;
    } else if (u) {
      banner = `<div class="banner warn"><span>🔒 <b>Read-only.</b> Saving needs a write key for <span class="mono">${esc(cfg.owner || '?')}/${esc(cfg.repo || '?')}</span> on this device.</span><a class="btn small" href="#/settings">Add write key</a></div>`;
    }
  }
  $('#banner').innerHTML = banner;
}

// ---------------------------------------------------------------------------
// views: auth
// ---------------------------------------------------------------------------
function authShell(inner) {
  return `<section class="auth">
    <div class="hero"><img src="assets/logo.svg" alt="" /><h1>SplitPool</h1><p class="muted">Pool money together, log every expense, split it all equally.</p></div>
    <div class="band" aria-hidden="true"><i></i><i></i><i></i><i></i></div>
    <div class="card">${inner}</div>
  </section>`;
}

function viewLogin() {
  const noUsers = store.db.users.length === 0;
  return authShell(`
    <h2>Log in</h2>
    ${noUsers ? '<p class="note">No accounts exist yet. <a href="#/register"><b>Create the first account</b></a> — it becomes the <b>superadmin</b>.</p>' : ''}
    <form id="login-form" novalidate>
      ${fieldHtml({ name: 'username', label: 'Username', required: true, autocomplete: 'username' })}
      ${fieldHtml({ name: 'password', label: 'Password', type: 'password', required: true, autocomplete: 'current-password' })}
      <p class="form-error" hidden></p>
      <button class="btn primary block" type="submit">Log in</button>
    </form>
    <p class="small muted" style="margin:14px 0 0;text-align:center">New here? <a href="#/register">Create an account</a></p>`);
}

function viewRegister() {
  const first = store.db.users.length === 0;
  const needInvite = !store.canWrite() && access.inviteOpen();
  const closed = !store.canWrite() && !needInvite;
  return authShell(`
    <h2>Create account</h2>
    ${first ? '<p class="small muted">This is the first account, so it will be the <b>superadmin</b>.</p>' : ''}
    ${needInvite ? '<p class="note">Ask the group admin for the <b>invite code</b>. You only need it once.</p>' : ''}
    ${closed ? (access.loadedOff() && !first
      ? '<p class="note warn">Sign-ups are switched off right now. Ask the superadmin.</p>'
      : `<p class="note warn">${first ? 'Creating the first (superadmin) account needs a GitHub write key on this device.' : 'Sign-ups need access from the superadmin.'}</p><p class="small"><button class="btn small" type="button" data-act="connect-dialog">Add write key</button></p>`) : ''}
    <form id="register-form" novalidate>
      ${needInvite ? fieldHtml({ name: 'invite', label: 'Invite code', required: true, autocomplete: 'off' }) : ''}
      ${fieldHtml({ name: 'name', label: 'Your name', required: true, autocomplete: 'name', maxlength: 40 })}
      ${fieldHtml({ name: 'username', label: 'Username', required: true, autocomplete: 'username', hint: 'Lowercase letters, numbers, . _ - (3–24)', maxlength: 24 })}
      ${fieldHtml({ name: 'password', label: 'Password', type: 'password', required: true, autocomplete: 'new-password', hint: 'At least 8 characters' })}
      ${fieldHtml({ name: 'confirm', label: 'Confirm password', type: 'password', required: true, autocomplete: 'new-password' })}
      <p class="form-error" hidden></p>
      <button class="btn primary block" type="submit">Create account</button>
    </form>
    <p class="small muted" style="margin:14px 0 0;text-align:center">Already registered? <a href="#/login">Log in</a></p>`);
}

/** Offer the invite code to a logged-in user whose browser has no saving access yet. */
function askInvite(user, password) {
  openForm({
    title: 'Get saving access',
    intro: 'Enter the invite code from the group admin. You only need it once — after this, logging in gives you access automatically.',
    fields: [
      { name: 'invite', label: 'Invite code', required: true, autocomplete: 'off' },
      ...(password ? [] : [{ name: 'password', label: 'Your password', type: 'password', required: true, autocomplete: 'current-password', hint: 'So your access is saved with your account.' }]),
    ],
    submit: 'Unlock',
    onSubmit: async (v) => {
      const pw = password || v.password;
      if (!password && !(await verifyPassword(pw, user))) throw new Error('Your password is wrong.');
      await access.unlockWithInvite(v.invite);
      await access.saveEntry(user.id, pw);
      await store.load();
      committed('Saving access unlocked', 'Next time it happens automatically when you log in');
    },
  });
}

async function doLogin(form) {
  const v = Object.fromEntries(new FormData(form));
  const user = store.db.users.find((u) => u.username === String(v.username).trim().toLowerCase());
  if (!user || !(await verifyPassword(v.password, user))) throw new Error('Wrong username or password.');
  if (user.disabled) throw new Error('This account is disabled. Contact the superadmin.');
  localStorage.setItem(SESSION, user.id);
  const unlocked = await access.unlockAtLogin(user, v.password);
  if (unlocked === 'ok') await store.load().catch(() => {});
  toast(`Welcome back, ${esc(user.name)}!`);
  go('#/home');
  if (unlocked === 'need-invite') askInvite(user, v.password);
}

async function doRegister(form) {
  const v = Object.fromEntries(new FormData(form));
  const username = String(v.username).trim().toLowerCase();
  const name = String(v.name).trim();
  if (!name) throw new Error('Please enter your name.');
  const bad = validateUsername(username) || validatePassword(v.password);
  if (bad) throw new Error(bad);
  if (v.password !== v.confirm) throw new Error('Passwords do not match.');
  if (store.db.users.some((u) => u.username === username)) throw new Error('That username is taken.');
  if (v.invite !== undefined) await access.unlockWithInvite(v.invite);
  if (!store.canWrite()) throw new Error('Sign-ups are closed right now. Ask the superadmin.');
  const { salt, hash } = await hashPassword(v.password);
  const row = { id: rid('U'), username, name, role: store.db.users.length ? 'user' : 'superadmin', salt, hash, createdAt: nowIso() };
  await store.mutate(`INSERT INTO users (id, username, name, role) VALUES ('${row.id}', '${username}', '${name.replace(/'/g, "''")}', '${row.role}')`, (d) => {
    if (d.users.some((u) => u.username === username)) throw new Error('That username was just taken.');
    row.role = d.users.length ? 'user' : 'superadmin';
    d.users.push(row);
    return row;
  });
  localStorage.setItem(SESSION, row.id);
  await access.saveEntry(row.id, v.password).catch(() => {}); // remember access for next login
  committed('Account created', row.role === 'superadmin' ? 'You are the superadmin' : '');
  go('#/home');
}

// ---------------------------------------------------------------------------
// views: home
// ---------------------------------------------------------------------------
function viewHome() {
  const u = me();
  const groups = store.db.groups.filter((g) => g.members.includes(u.id));
  let net = 0, put = 0;
  const cards = groups.map((g) => {
    const s = summarize(g, store.db);
    const row = s.rows.find((r) => r.userId === u.id) || { balance: 0, put: 0 };
    net += row.balance; put += row.put;
    return `<a class="card group-card" href="#/group/${encodeURIComponent(g.id)}">
      <div class="band" aria-hidden="true"><i></i><i></i><i></i><i></i></div>
      <div class="spread"><h3 style="margin:0">${esc(g.name)}</h3>${g.status === 'settled' ? '<span class="chip ok">Settled</span>' : ''}</div>
      <p class="small muted mono" style="margin:4px 0 12px">${esc(g.id)} · ${g.members.length} member${g.members.length === 1 ? '' : 's'}</p>
      <div class="spread small"><span class="muted">Total spent</span><b>${money(s.spent, g.currency)}</b></div>
      <div class="spread small"><span class="muted">You put in</span><b>${money(row.put, g.currency)}</b></div>
      <div class="spread small"><span class="muted">Your balance</span><b class="${row.balance > 0 ? 'pos' : row.balance < 0 ? 'neg' : ''}">${balanceText(row.balance, g.currency)}</b></div>
    </a>`;
  });
  const cur = groups[0]?.currency || 'INR';
  const mixed = new Set(groups.map((g) => g.currency)).size > 1;
  return `<div class="stack">
    <div class="spread">
      <div><h1>Hi, ${esc(u.name.split(' ')[0])} 👋</h1><p class="muted" style="margin:0">Your shared expense groups.</p></div>
      <div class="row">
        <button class="btn secondary" data-act="join-group">Join with ID</button>
        <button class="btn primary" data-act="new-group">${ICONS.plus} New group</button>
      </div>
    </div>
    <div class="grid stats">
      <div class="stat cream"><div class="label">Groups</div><div class="value">${groups.length}</div><div class="sub">${groups.filter((g) => g.status !== 'settled').length} active</div></div>
      <div class="stat teal"><div class="label">You put in</div><div class="value">${mixed ? '—' : money(put, cur)}</div><div class="sub">capital + paid expenses</div></div>
      <div class="stat blue"><div class="label">Net balance</div><div class="value">${mixed ? '—' : balanceText(net, cur)}</div><div class="sub">${mixed ? 'mixed currencies' : net >= 0 ? 'across all groups' : 'you owe overall'}</div></div>
    </div>
    ${groups.length ? `<div class="grid cards">${cards.join('')}</div>` : `
      <div class="card empty"><div class="art">🪙</div><h2>No groups yet</h2>
        <p>Create a group for a trip, flat or event — or join one with the Expense ID a friend shared.</p>
        <div class="row" style="justify-content:center"><button class="btn secondary" data-act="join-group">Join with ID</button><button class="btn primary" data-act="new-group">${ICONS.plus} New group</button></div>
      </div>`}
  </div>`;
}

function balanceText(b, cur) {
  if (Math.abs(b) < 0.005) return 'Settled up';
  return b > 0 ? `gets ${money(b, cur)}` : `owes ${money(-b, cur)}`;
}

// ---------------------------------------------------------------------------
// views: group
// ---------------------------------------------------------------------------
function viewGroup(id) {
  const u = me();
  const g = store.get('groups', id);
  if (!g) return `<div class="card empty"><div class="art">🔍</div><h2>Group not found</h2><p>It may have been deleted.</p><a class="btn" href="#/home">Back home</a></div>`;
  if (!isMember(g) && !isAdmin(u)) return `<div class="card empty"><div class="art">🔒</div><h2>You're not in this group</h2><p>Ask a member for the Expense ID and join it.</p><button class="btn primary" data-act="join-group" data-id="${esc(g.id)}">Join ${esc(g.id)}</button></div>`;

  const s = summarize(g, store.db);
  const cur = g.currency;
  const manage = canManageGroup(g);
  const open = g.status !== 'settled';
  const tab = ui.tab[g.id] || 'expenses';
  const filter = ui.filter[g.id] || '';
  const allExpenses = store.select('expenses', { groupId: g.id }).sort((a, b) => (b.date + b.createdAt).localeCompare(a.date + a.createdAt));
  const expenses = filter ? allExpenses.filter((e) => categoriesOf(e).includes(filter)) : allExpenses;
  const transfers = store.select('transfers', { groupId: g.id }).sort((a, b) => (b.date + b.createdAt).localeCompare(a.date + a.createdAt));
  const advById = Object.fromEntries(s.advances.map((a) => [a.id, a]));
  const contribs = store.select('contributions', { groupId: g.id }).sort((a, b) => (b.date + b.createdAt).localeCompare(a.date + a.createdAt));
  const cfg = getConfig();
  const logUrl = cfg.mode === 'github' && cfg.owner ? `https://github.com/${encodeURIComponent(cfg.owner)}/${encodeURIComponent(cfg.repo)}/commits/${encodeURIComponent(cfg.branch)}/${cfg.path}` : '';

  const usedCats = [...new Set(allExpenses.flatMap(categoriesOf))];
  const filterBar = usedCats.length > 1 ? `<div class="filter-bar" role="group" aria-label="Filter by category">
    <button class="tag ${filter ? '' : 'on'}" data-act="filter" data-group="${esc(g.id)}" data-cat="" aria-pressed="${!filter}">All</button>
    ${usedCats.map((c) => { const [n, i] = cat(c); return `<button class="tag ${filter === c ? 'on' : ''}" data-act="filter" data-group="${esc(g.id)}" data-cat="${esc(c)}" aria-pressed="${filter === c}">${i} ${esc(n)}</button>`; }).join('')}
  </div>` : '';

  const expenseList = filterBar + (expenses.length ? `<ul class="list">${expenses.map((e) => {
    const [, icon, bg] = cat(categoriesOf(e)[0]);
    const can = canEditExpense(e, g);
    const adv = advById[e.id];
    const parent = e.advanceOf ? store.get('expenses', e.advanceOf) : null;
    const advNote = adv
      ? `<span class="tag adv">Advance${adv.total ? ` · ${money(adv.paid, cur)} of ${money(adv.total, cur)} paid` : ''}${adv.due > 0 ? ` · <b>${money(adv.due, cur)} due</b>` : adv.total ? ' · fully paid ✓' : ''}</span>`
      : parent ? `<span class="tag adv">Balance payment for “${esc(parent.description)}”</span>` : '';
    return `<li>
      <span class="cat" style="background:${bg}" aria-hidden="true">${icon}</span>
      <div class="main"><div class="title">${esc(e.description)}</div>
        <div class="tags">${catChips(e)}${advNote}</div>
        <div class="meta">${fmtDate(e.date)} · paid by <b>${esc(nameOf(e.paidBy))}</b>${e.createdBy !== e.paidBy ? ` · added by ${esc(nameOf(e.createdBy))}` : ''}</div></div>
      <div class="amt">${money(e.amount, cur)}</div>
      ${can ? `<div class="actions"><button class="btn icon ghost" data-act="edit-expense" data-id="${esc(e.id)}" aria-label="Edit ${esc(e.description)}">${ICONS.edit}</button><button class="btn icon ghost" data-act="delete-expense" data-id="${esc(e.id)}" aria-label="Delete ${esc(e.description)}">${ICONS.trash}</button></div>` : ''}
    </li>`;
  }).join('')}</ul>` : `<div class="empty"><div class="art">🧾</div><p>${filter ? 'No expenses in this category.' : 'No expenses yet.'}</p></div>`);

  const transferList = transfers.length ? `<ul class="list">${transfers.map((t) => {
    const can = canEditTransfer(t, g);
    return `<li><span class="cat" style="background:var(--blue-soft)" aria-hidden="true">⇄</span>
      <div class="main"><div class="title">${esc(nameOf(t.from))} → ${esc(nameOf(t.to))}</div>
        <div class="tags"><span class="tag">${esc(PURPOSES[t.purpose] || PURPOSES.other)}</span></div>
        <div class="meta">${fmtDate(t.date)}${t.note ? ` · ${esc(t.note)}` : ''}${t.createdBy !== t.from ? ` · added by ${esc(nameOf(t.createdBy))}` : ''}</div></div>
      <div class="amt">${money(t.amount, cur)}</div>
      ${can ? `<div class="actions"><button class="btn icon ghost" data-act="edit-transfer" data-id="${esc(t.id)}" aria-label="Edit transfer">${ICONS.edit}</button><button class="btn icon ghost" data-act="delete-transfer" data-id="${esc(t.id)}" aria-label="Delete transfer">${ICONS.trash}</button></div>` : ''}
    </li>`;
  }).join('')}</ul>` : `<div class="empty"><div class="art">⇄</div><p>No transfers yet. Record money you sent to another member — to pay an expense, as an advance, or to settle up.</p></div>`;

  const dues = s.advances.filter((a) => a.due > 0 || !a.total);
  const duesCard = dues.length ? `<div class="card"><h2>Pending dues</h2><p class="small muted">Advances paid toward bigger bills. Only what's been paid so far is split.</p>
    ${dues.map((a) => `<div class="due">
      <div class="main"><b>${esc(a.description)}</b><div class="small muted">${a.total ? `${money(a.paid, cur)} of ${money(a.total, cur)} paid` : `${money(a.paid, cur)} paid · full bill not set`}</div>
        ${a.total ? `<div class="progress" aria-hidden="true"><i style="width:${Math.min(100, (a.paid / a.total) * 100).toFixed(1)}%"></i></div>` : ''}</div>
      <div class="amt">${a.total ? `<span class="neg">${money(a.due, cur)}</span><div class="small muted">due</div>` : ''}</div>
      ${open ? `<button class="btn small" data-act="pay-due" data-id="${esc(a.id)}">Pay ${a.total ? 'remaining' : 'more'}</button>` : ''}
    </div>`).join('')}</div>` : '';

  const maxCat = Math.max(1, ...s.byCategory.map((c) => c.amount));
  const catCard = s.byCategory.length ? `<div class="card"><h2>Spending by category</h2>
    ${s.byCategory.map((c) => { const [n, i] = cat(c.name); return `<div class="catbar"><span>${i} ${esc(n)}</span><div class="bar"><i style="width:${((c.amount / maxCat) * 100).toFixed(1)}%"></i></div><b>${money(c.amount, cur)}</b></div>`; }).join('')}
    <p class="small muted" style="margin:8px 0 0">An expense with several categories is split evenly between them.</p></div>` : '';

  const contribList = contribs.length ? `<ul class="list">${contribs.map((c) => {
    const can = canEditContribution(c, g);
    return `<li>${avatar(userById(c.userId))}
      <div class="main"><div class="title">${esc(nameOf(c.userId))}</div>
        <div class="meta">${fmtDate(c.date)}${c.note ? ` · ${esc(c.note)}` : ''}${c.createdBy !== c.userId ? ` · added by ${esc(nameOf(c.createdBy))}` : ''}</div></div>
      <div class="amt pos">+${money(c.amount, cur)}</div>
      ${can ? `<div class="actions"><button class="btn icon ghost" data-act="edit-contribution" data-id="${esc(c.id)}" aria-label="Edit contribution">${ICONS.edit}</button><button class="btn icon ghost" data-act="delete-contribution" data-id="${esc(c.id)}" aria-label="Delete contribution">${ICONS.trash}</button></div>` : ''}
    </li>`;
  }).join('')}</ul>` : `<div class="empty"><div class="art">💰</div><p>No money pooled yet. Add a contribution to build the shared capital.</p></div>`;

  const memberList = `<ul class="list">${g.members.map((mid) => {
    const mu = userById(mid);
    return `<li>${avatar(mu)}<div class="main"><div class="title">${esc(mu?.name || 'Removed user')} ${mid === g.ownerId ? '<span class="chip role">owner</span>' : ''}</div><div class="meta">@${esc(mu?.username || '?')}</div></div>
      ${manage && mid !== g.ownerId && open ? `<button class="btn small danger" data-act="remove-member" data-id="${esc(mid)}">Remove</button>` : ''}</li>`;
  }).join('')}</ul>
  ${manage && open ? `<button class="btn small" data-act="add-member">${ICONS.plus} Add member by username</button>` : ''}`;

  const balances = `<ul class="list">${s.rows.map((r) => `<li>${avatar(userById(r.userId))}
      <div class="main"><div class="title">${esc(nameOf(r.userId))}${r.userId === u.id ? ' <span class="small muted">(you)</span>' : ''}</div>
        <div class="meta">pooled ${money(r.contributed, cur)} · paid ${money(r.paid, cur)}${r.sent ? ` · sent ${money(r.sent, cur)}` : ''}${r.received ? ` · received ${money(r.received, cur)}` : ''} · share ${money(r.share, cur)}</div></div>
      <div class="amt ${r.balance > 0.004 ? 'pos' : r.balance < -0.004 ? 'neg' : ''}">${balanceText(r.balance, cur)}</div></li>`).join('')}</ul>`;

  const settlements = s.settlements.length ? s.settlements.map((t) => {
    const from = t.from === 'pool' ? '<b>Pool cash</b> refunds' : `<b>${esc(nameOf(t.from))}</b> pays`;
    const to = t.to === 'pool' ? '<b>the pool</b>' : `<b>${esc(nameOf(t.to))}</b>`;
    const mark = canRecord(t.from, t.to, g) ? `<button class="btn small" data-act="mark-paid" data-from="${esc(t.from)}" data-to="${esc(t.to)}" data-amount="${t.amount}">Mark paid</button>` : '';
    return `<div class="settle"><span>${from}</span><span class="arrow" aria-hidden="true">→</span><span>${to}</span><span class="amt">${money(t.amount, cur)}</span>${mark}</div>`;
  }).join('') : `<p class="muted" style="margin:0">${s.spent || s.capital ? 'Everyone is even. 🎉' : 'Nothing to settle yet.'}</p>`;

  return `<div class="stack">
    <a class="btn ghost small" href="#/home">${ICONS.back} All groups</a>
    <div class="spread">
      <div>
        <h1>${esc(g.name)}</h1>
        <div class="row small">
          <button class="chip id" data-act="copy-id" data-id="${esc(g.id)}" title="Copy Expense ID — share it so friends can join">Expense ID: ${esc(g.id)} ⧉</button>
          ${open ? '<span class="chip ok">Open</span>' : '<span class="chip warn">Settled · locked</span>'}
          <span class="muted">${g.members.length} member${g.members.length === 1 ? '' : 's'} · ${esc(cur)}</span>
        </div>
        ${g.description ? `<p class="muted" style="margin:8px 0 0">${esc(g.description)}</p>` : ''}
      </div>
      ${open ? `<div class="row">
        <button class="btn secondary" data-act="add-contribution">${ICONS.plus} Add money to pool</button>
        <button class="btn" data-act="add-transfer">⇄ Record transfer</button>
        <button class="btn primary" data-act="add-expense">${ICONS.plus} Add expense</button>
      </div>` : ''}
    </div>

    <div class="grid stats">
      <div class="stat cream"><div class="label">Capital pooled</div><div class="value">${money(s.capital, cur)}</div><div class="sub">${s.contributionCount} contribution${s.contributionCount === 1 ? '' : 's'}</div></div>
      <div class="stat teal"><div class="label">Total spent</div><div class="value">${money(s.spent, cur)}</div><div class="sub">${s.expenseCount} expense${s.expenseCount === 1 ? '' : 's'}${s.due > 0 ? ` · ${money(s.due, cur)} still due` : ''}</div></div>
      ${s.poolCash >= 0
        ? `<div class="stat blue"><div class="label">Cash left in pool</div><div class="value">${money(s.poolCash, cur)}</div><div class="sub">${money(s.poolSpent, cur)} spent from pool</div></div>`
        : `<div class="stat orange"><div class="label">Pool overspent by</div><div class="value neg">${money(-s.poolCash, cur)}</div><div class="sub">paid from pool beyond what was put in</div></div>`}
      <div class="stat orange"><div class="label">Equal share</div><div class="value">${money(s.perHead, cur)}</div><div class="sub">per person</div></div>
    </div>

    <div class="two-col">
      <div class="card">
        <div class="tabs" role="tablist">
          ${[['expenses', `Expenses (${allExpenses.length})`], ['transfers', `Transfers (${transfers.length})`], ['contributions', `Pool money (${contribs.length})`], ['members', `Members (${g.members.length})`]]
            .map(([k, l]) => `<button role="tab" aria-selected="${tab === k}" data-act="tab" data-tab="${k}" data-group="${esc(g.id)}">${l}</button>`).join('')}
        </div>
        ${({ expenses: expenseList, transfers: transferList, contributions: contribList, members: memberList })[tab] || expenseList}
      </div>
      <div class="stack" style="margin:0">
        <div class="card"><h2>Who pays whom</h2><p class="small muted">Fewest transfers so everyone ends up paying exactly the equal share.</p>${settlements}</div>
        ${duesCard}
        <div class="card"><h2>Balances</h2>${balances}</div>
        ${catCard}
        ${manage ? `<div class="card"><h2>Manage group</h2><div class="row">
          <button class="btn small" data-act="edit-group">${ICONS.edit} Edit details</button>
          <button class="btn small" data-act="toggle-settled">${open ? '✔ Mark settled & lock' : '↺ Reopen group'}</button>
          <button class="btn small danger" data-act="delete-group">${ICONS.trash} Delete group</button>
        </div></div>` : ''}
        ${logUrl ? `<p class="small muted">Every change is a git commit. <a href="${esc(logUrl)}" target="_blank" rel="noopener">View the query log on GitHub ↗</a></p>` : ''}
      </div>
    </div>
  </div>`;
}

// ---------------------------------------------------------------------------
// views: admin
// ---------------------------------------------------------------------------
function viewAdmin() {
  const u = me();
  const db = store.db;
  const users = [...db.users].sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  return `<div class="stack">
    <div><h1>Superadmin</h1><p class="muted" style="margin:0">Manage every account and group.</p></div>
    <div class="grid stats">
      <div class="stat cream"><div class="label">Users</div><div class="value">${db.users.length}</div></div>
      <div class="stat teal"><div class="label">Groups</div><div class="value">${db.groups.length}</div></div>
      <div class="stat blue"><div class="label">Expenses</div><div class="value">${db.expenses.length}</div></div>
      <div class="stat orange"><div class="label">Contributions</div><div class="value">${db.contributions.length}</div></div>
    </div>
    <div class="card"><h2>Users</h2><div class="table-wrap"><table>
      <thead><tr><th>User</th><th>Role</th><th class="num">Groups</th><th>Joined</th><th></th></tr></thead>
      <tbody>${users.map((x) => `<tr>
        <td><div class="row" style="flex-wrap:nowrap">${avatar(x)}<div><b>${esc(x.name)}</b>${x.id === u.id ? ' <span class="small muted">(you)</span>' : ''}<div class="small muted">@${esc(x.username)}</div></div></div></td>
        <td><span class="chip ${x.role === 'superadmin' ? 'role' : ''}">${esc(x.role)}</span>${x.disabled ? ' <span class="chip warn">disabled</span>' : ''}</td>
        <td class="num">${db.groups.filter((g) => g.members.includes(x.id)).length}</td>
        <td class="small">${fmtDate(x.createdAt?.slice(0, 10))}</td>
        <td><div class="row" style="justify-content:flex-end;gap:4px">
          <button class="btn small" data-act="toggle-role" data-id="${esc(x.id)}">${x.role === 'superadmin' ? 'Make user' : 'Make superadmin'}</button>
          <button class="btn small" data-act="reset-password" data-id="${esc(x.id)}">Reset password</button>
          ${x.id !== u.id ? `<button class="btn small" data-act="toggle-disabled" data-id="${esc(x.id)}">${x.disabled ? 'Enable' : 'Disable'}</button>
          <button class="btn small danger" data-act="delete-user" data-id="${esc(x.id)}">Delete</button>` : ''}
        </div></td></tr>`).join('')}</tbody></table></div></div>
    <div class="card"><h2>All groups</h2>${db.groups.length ? `<div class="table-wrap"><table>
      <thead><tr><th>Group</th><th>Owner</th><th class="num">Members</th><th class="num">Spent</th><th>Status</th></tr></thead>
      <tbody>${db.groups.map((g) => { const s = summarize(g, db); return `<tr>
        <td><a href="#/group/${encodeURIComponent(g.id)}"><b>${esc(g.name)}</b></a><div class="small muted mono">${esc(g.id)}</div></td>
        <td>${esc(nameOf(g.ownerId))}</td><td class="num">${g.members.length}</td><td class="num">${money(s.spent, g.currency)}</td>
        <td>${g.status === 'settled' ? '<span class="chip ok">settled</span>' : '<span class="chip">open</span>'}</td></tr>`; }).join('')}</tbody></table></div>` : '<p class="muted">No groups yet.</p>'}</div>
    ${accessCard()}
    <div class="card"><h2>Database</h2>
      <p class="small muted">The full database is <code class="inline">${esc(getConfig().path)}</code> in the repository. Source: ${esc(store.source)}.</p>
      <button class="btn small" data-act="download-db">Download db.json (passwords stripped)</button>
    </div>
  </div>`;
}

function accessCard() {
  if (!access.supported()) return '';
  const setUp = access.isSetUp();
  const on = access.isOn();
  const status = !setUp ? '<span class="chip">Not set up</span>' : on ? '<span class="chip ok">On</span>' : '<span class="chip warn">Off — saving disabled</span>';
  const updated = access.keyring.data?.updatedAt ? ` · last changed ${fmtDate(access.keyring.data.updatedAt.slice(0, 10))}` : '';
  return `<div class="card"><div class="spread"><h2 style="margin:0">Automatic access</h2>${status}</div>
    <p class="small muted" style="margin:10px 0 12px">Members get the GitHub write key automatically: new people sign up with an <b>invite code</b>, and everyone else gets it when they log in. The key is stored <b>encrypted</b> in <code class="inline">data/keyring.json</code>. Only the invite code or a member's password can unlock it.${updated}</p>
    ${setUp ? `<p class="small" style="margin:0 0 12px">${access.entryCount()} member${access.entryCount() === 1 ? '' : 's'} have automatic access.</p>` : ''}
    <div class="row">
      ${!setUp ? '<button class="btn primary small" data-act="setup-access">Set up automatic access</button>' : ''}
      ${setUp && on ? '<button class="btn small danger" data-act="switch-off">⏸ Turn off access</button>' : ''}
      ${setUp ? `<button class="btn small ${on ? '' : 'primary'}" data-act="replace-token">${on ? 'Replace the key' : '▶ Turn on with a key'}</button>` : ''}
      ${setUp ? '<button class="btn small" data-act="change-invite">Change invite code</button>' : ''}
      ${setUp ? '<button class="btn small danger" data-act="setup-access" data-reset="1">Reset access</button>' : ''}
    </div>
    <details style="margin-top:12px"><summary class="small">What each button does</summary><ul class="small" style="padding-left:18px;margin:8px 0 0">
      <li><b>Turn off access</b> removes the key. Nobody can sign up or save, and every browser drops the key on its next visit.</li>
      <li><b>Turn on / Replace the key</b> stores a new key. Everyone picks it up automatically; no need to share it.</li>
      <li><b>Change invite code</b> stops the old code working for new sign-ups. Existing members are not affected.</li>
      <li><b>Reset access</b> starts over with a new key and code. Every other member must enter the new invite code once.</li>
      <li>For a hard stop, also delete the token on GitHub (Settings → Developer settings → Fine-grained tokens). Anyone who copied the key out of their browser could otherwise still use it.</li>
    </ul></details>
  </div>`;
}

const tokenField = { name: 'token', label: 'GitHub write key (fine-grained token)', type: 'password', required: true, autocomplete: 'off', placeholder: 'github_pat_…', hint: 'Only this repo, permission <b>Contents: Read and write</b>. It is encrypted before it is saved.' };
const passwordField = { name: 'password', label: 'Your password', type: 'password', required: true, autocomplete: 'current-password', hint: 'Confirms it is you and unlocks your copy of the access key.' };
const inviteField = { name: 'invite', label: 'Invite code', required: true, autocomplete: 'off', hint: 'At least 8 characters. Share this with people who should be able to sign up.' };

async function checkAdminPassword(pw) {
  if (!(await verifyPassword(pw, me()))) throw new Error('Your password is wrong.');
}
function checkInvite(code) {
  if (code.trim().length < 8) throw new Error('Use an invite code of at least 8 characters.');
}
/** Make sure a pasted key really can write to the repo before it is handed to everyone. */
async function checkTokenWorks(token) {
  const c = getConfig();
  const res = await fetch(`https://api.github.com/repos/${encodeURIComponent(c.owner)}/${encodeURIComponent(c.repo)}`, { headers: { Authorization: `Bearer ${token.trim()}`, Accept: 'application/vnd.github+json' }, cache: 'no-store' });
  if (res.status === 401) throw new Error('GitHub does not accept that key (401). Check you copied all of it.');
  if (!res.ok) throw new Error(`That key cannot see ${c.owner}/${c.repo} (${res.status}).`);
  const body = await res.json();
  if (body.permissions && !body.permissions.push) throw new Error('That key can read the repo but not write to it. Give it “Contents: Read and write”.');
}

// ---------------------------------------------------------------------------
// views: settings
// ---------------------------------------------------------------------------
function viewSettings() {
  const u = me();
  const cfg = getConfig();
  const tokenSet = !!getToken();
  return `<div class="stack">
    <div><h1>Settings</h1></div>
    <div class="two-col">
      <div class="card">
        <h2>Database connection</h2>
        <p class="small muted">Data lives in <code class="inline">${esc(cfg.path)}</code> inside the GitHub repo. Every save is a commit whose message is the SQL-like statement that was run.</p>
        <form id="conn-form" novalidate>
          ${fieldHtml({ name: 'mode', label: 'Storage', type: 'select', value: cfg.mode, options: [['github', 'GitHub repository (shared)'], ['local', 'This browser only (try-out)']] })}
          <div class="grid" style="grid-template-columns:1fr 1fr;gap:0 12px">
            ${fieldHtml({ name: 'owner', label: 'GitHub owner', value: cfg.owner, placeholder: 'your-username' })}
            ${fieldHtml({ name: 'repo', label: 'Repository', value: cfg.repo, placeholder: 'tracker' })}
            ${fieldHtml({ name: 'branch', label: 'Branch', value: cfg.branch })}
            ${fieldHtml({ name: 'path', label: 'DB file path', value: cfg.path })}
          </div>
          ${fieldHtml({ name: 'token', label: `Write key (GitHub token)${tokenSet ? ' — saved ✓' : ''}`, type: 'password', autocomplete: 'off', placeholder: tokenSet ? 'Leave blank to keep the saved key' : 'github_pat_…', hint: 'Stored only in this browser. Use a fine-grained token limited to this one repo with <b>Contents: Read and write</b>.' })}
          <p class="form-error" hidden></p>
          <div class="row"><button class="btn primary" type="submit">Save & reconnect</button>${tokenSet ? '<button class="btn danger" type="button" data-act="forget-token">Forget key</button>' : ''}</div>
        </form>
        <details style="margin-top:16px"><summary>How do I get a write key?</summary>
          <ol class="steps small" style="margin-top:8px">
            <li>The superadmin opens GitHub → Settings → Developer settings → <b>Fine-grained tokens</b> → Generate.</li>
            <li>Repository access: <b>Only select repositories</b> → this repo.</li>
            <li>Permissions → Repository → <b>Contents: Read and write</b>. Nothing else.</li>
            <li>The superadmin pastes it once in <b>Admin → Automatic access</b>. Members then get it automatically (new people with the invite code), so nobody has to share it by hand.</li>
          </ol>
        </details>
        ${cfg.mode === 'local' ? '<p style="margin-top:12px"><button class="btn small danger" data-act="reset-local">Erase local try-out data</button></p>' : ''}
      </div>
      <div class="stack" style="margin:0">
        ${u ? `<div class="card"><h2>Profile</h2>
          <div class="row" style="margin-bottom:12px">${avatar(u)}<div><b>${esc(u.name)}</b><div class="small muted">@${esc(u.username)} · ${esc(u.role)}</div></div></div>
          <div class="row"><button class="btn small" data-act="edit-profile">${ICONS.edit} Change name</button><button class="btn small" data-act="change-password">Change password</button></div>
        </div>` : ''}
        <div class="card"><h2>About your data</h2>
          <ul class="small" style="padding-left:18px;margin:0">
            <li>This is a <b>public</b> site: the database file can be read by anyone who finds the repo. Don't store sensitive notes.</li>
            <li>Passwords are never stored — only a salted PBKDF2 hash.</li>
            <li>Connected to: <b>${esc(store.source)}</b></li>
          </ul>
        </div>
      </div>
    </div>
  </div>`;
}

// ---------------------------------------------------------------------------
// actions
// ---------------------------------------------------------------------------
const currentGroup = () => store.get('groups', route().arg);

function expenseFields(g, e = {}) {
  const u = me();
  const payers = canManageGroup(g) ? g.members : [u.id, ...(e.paidBy && e.paidBy !== 'pool' && e.paidBy !== u.id ? [e.paidBy] : [])];
  return [
    { name: 'description', label: 'What was it for?', required: true, value: e.description, placeholder: 'e.g. Dinner at the beach shack', maxlength: 80 },
    { name: 'amount', label: `Amount (${g.currency})`, type: 'number', required: true, value: e.amount },
    { name: 'paidBy', label: 'Paid by', type: 'select', value: e.paidBy || 'pool', options: [['pool', '💰 Pool cash (shared capital)'], ...payers.map((id) => [id, id === u.id ? `${nameOf(id)} (me, from my pocket)` : nameOf(id)])], hint: 'Pick “Pool cash” if it was paid from the money everyone put in.' },
    { name: 'categories', label: 'Categories — pick all that apply', type: 'checks', value: e.id || e.categories ? categoriesOf(e) : [], options: CATEGORIES.map(([c, i]) => [c, `${i} ${c}`]) },
    ...(e.advanceOf ? [] : [
      { name: 'isAdvance', label: 'This is an advance', type: 'checkbox', value: !!e.isAdvance, hint: 'Paid upfront toward a bigger bill (e.g. hotel booking). The rest is tracked as due.' },
      { name: 'totalCost', label: `Full bill amount (${g.currency}) — optional`, type: 'number', value: e.totalCost ?? '', showIf: 'isAdvance', hint: 'Enter the total so the app shows what is still due.' },
    ]),
    { name: 'date', label: 'Date', type: 'date', required: true, value: e.date || today() },
  ];
}

/** Validates and normalises the expense form into a DB patch. */
function expensePatch(v, g) {
  const amount = amountOk(v.amount);
  if (!v.categories?.length) throw new Error('Pick at least one category.');
  if (v.paidBy !== 'pool' && !g.members.includes(v.paidBy)) throw new Error('Payer must be a member.');
  const patch = { description: v.description, amount, paidBy: v.paidBy, categories: v.categories, category: undefined, date: v.date };
  if ('isAdvance' in v) {
    patch.isAdvance = !!v.isAdvance;
    patch.totalCost = v.isAdvance && v.totalCost ? amountOk(v.totalCost) : null;
    if (patch.totalCost && patch.totalCost < amount) throw new Error('The full bill cannot be less than the advance paid.');
  }
  return patch;
}

function transferFields(g, t = {}) {
  const u = me();
  const parties = [...g.members.map((id) => [id, id === u.id ? `${nameOf(id)} (me)` : nameOf(id)]), ['pool', '💰 Pool cash']];
  return [
    { name: 'from', label: 'Sent by', type: 'select', value: t.from || u.id, options: parties },
    { name: 'to', label: 'Received by', type: 'select', value: t.to || g.members.find((m) => m !== u.id) || 'pool', options: parties },
    { name: 'amount', label: `Amount (${g.currency})`, type: 'number', required: true, value: t.amount },
    { name: 'purpose', label: 'What was it for?', type: 'select', value: t.purpose || 'expense', options: Object.entries(PURPOSES) },
    { name: 'note', label: 'Note (optional)', value: t.note, placeholder: 'e.g. GPay for the hotel booking', maxlength: 80 },
    { name: 'date', label: 'Date', type: 'date', required: true, value: t.date || today() },
  ];
}

function transferPatch(v, g) {
  if (v.from === v.to) throw new Error('Sender and receiver must be different.');
  for (const p of [v.from, v.to]) if (p !== 'pool' && !g.members.includes(p)) throw new Error('Both sides must be group members (or the pool).');
  if (!canRecord(v.from, v.to, g)) throw new Error('You can only record transfers you sent or received.');
  return { from: v.from, to: v.to, amount: amountOk(v.amount), purpose: v.purpose, note: v.note, date: v.date };
}

function contributionFields(g, c = {}) {
  const u = me();
  const who = canManageGroup(g) ? g.members : [u.id];
  return [
    { name: 'amount', label: `Amount added to the pool (${g.currency})`, type: 'number', required: true, value: c.amount },
    { name: 'userId', label: 'Contributed by', type: 'select', value: c.userId || u.id, options: who.map((id) => [id, id === u.id ? `${nameOf(id)} (me)` : nameOf(id)]) },
    { name: 'note', label: 'Note (optional)', value: c.note, placeholder: 'e.g. UPI transfer to Asha', maxlength: 80 },
    { name: 'date', label: 'Date', type: 'date', required: true, value: c.date || today() },
  ];
}

const assertOpen = (g) => { if (!g || g.status === 'settled') throw new Error('This group is settled and locked. Reopen it to make changes.'); };

const actions = {
  async refresh() {
    try { await loadAll(); render(); toast('Loaded the latest data.'); } catch (e) { toast(esc(e.message), 'error'); }
  },
  logout() {
    localStorage.removeItem(SESSION);
    if (access.managedHere()) access.forgetHere(); // access comes back automatically at the next login
    toast('Logged out.');
    go('#/login');
  },
  'enter-invite'() { askInvite(me()); },
  'connect-dialog'() {
    const cfg = getConfig();
    openForm({
      title: 'Add write key', intro: 'Paste the GitHub token your superadmin gave you. It stays in this browser only.',
      fields: [
        { name: 'owner', label: 'GitHub owner', value: cfg.owner, required: true },
        { name: 'repo', label: 'Repository', value: cfg.repo, required: true },
        { name: 'token', label: 'Write key', type: 'password', required: true, autocomplete: 'off' },
      ],
      submit: 'Connect',
      onSubmit: async (v) => {
        saveConfig({ ...cfg, mode: 'github', owner: v.owner, repo: v.repo });
        setToken(v.token);
        await store.load();
        toast('Connected — you can now register.');
      },
    });
  },
  tab(d) { ui.tab[d.group] = d.tab; render(); },
  async 'copy-id'(d) {
    try { await navigator.clipboard.writeText(d.id); toast(`Copied <b>${esc(d.id)}</b> — share it so friends can join.`); }
    catch { toast(`Expense ID: <b>${esc(d.id)}</b>`); }
  },

  'new-group'() {
    openForm({
      title: 'New expense group', intro: 'A group has one shared pool. You get an Expense ID to share with friends.',
      fields: [
        { name: 'name', label: 'Group name', required: true, placeholder: 'e.g. Goa trip 2026', maxlength: 50 },
        { name: 'description', label: 'Description (optional)', type: 'textarea', maxlength: 200 },
        { name: 'currency', label: 'Currency', type: 'select', value: 'INR', options: CURRENCIES.map((c) => [c, c]) },
      ],
      submit: 'Create group',
      onSubmit: async (v) => {
        const u = me();
        const row = { id: rid('EXP', 6), name: v.name, description: v.description, currency: v.currency, ownerId: u.id, members: [u.id], status: 'open', createdAt: nowIso() };
        await store.insert('groups', row);
        committed('Group created', `“${esc(row.name)}” · ID ${esc(row.id)}`);
        location.hash = `#/group/${row.id}`;
      },
    });
  },

  'join-group'(d) {
    openForm({
      title: 'Join a group', intro: 'Enter the Expense ID someone shared with you (looks like <span class="mono">EXP-7K2Q9M</span>).',
      fields: [{ name: 'id', label: 'Expense ID', required: true, value: d.id || '', placeholder: 'EXP-XXXXXX' }],
      submit: 'Join',
      onSubmit: async (v) => {
        const id = v.id.toUpperCase().replace(/\s/g, '');
        const u = me();
        await store.mutate(`UPDATE groups SET members=members+'${u.id}' WHERE id='${id}'`, (db) => {
          const g = db.groups.find((x) => x.id === id);
          if (!g) throw new Error('No group with that Expense ID.');
          if (g.status === 'settled') throw new Error('That group is settled and closed.');
          if (!g.members.includes(u.id)) g.members.push(u.id);
        });
        committed('Joined the group');
        location.hash = `#/group/${id}`;
      },
    });
  },

  'add-member'() {
    const g = currentGroup();
    openForm({
      title: 'Add member', intro: 'They need an account first. Ask for their username.',
      fields: [{ name: 'username', label: 'Username', required: true }],
      submit: 'Add',
      onSubmit: async (v) => {
        const user = store.db.users.find((x) => x.username === v.username.toLowerCase());
        if (!user) throw new Error('No user with that username.');
        if (g.members.includes(user.id)) throw new Error('Already a member.');
        await store.mutate(`UPDATE groups SET members=members+'${user.id}' WHERE id='${g.id}'`, (db) => {
          const x = db.groups.find((y) => y.id === g.id);
          assertOpen(x);
          if (!x.members.includes(user.id)) x.members.push(user.id);
        });
        committed('Member added', esc(user.name));
      },
    });
  },

  'remove-member'(d) {
    const g = currentGroup();
    const has = store.db.expenses.some((e) => e.groupId === g.id && (e.paidBy === d.id || e.createdBy === d.id)) || store.db.contributions.some((c) => c.groupId === g.id && c.userId === d.id)
      || store.db.transfers.some((t) => t.groupId === g.id && (t.from === d.id || t.to === d.id));
    if (has) return toast(`${esc(nameOf(d.id))} has records in this group. Delete or reassign them first so the split stays correct.`, 'error');
    confirmBox('Remove member?', `${esc(nameOf(d.id))} will no longer share this group's expenses.`, 'Remove', async () => {
      await store.mutate(`UPDATE groups SET members=members-'${d.id}' WHERE id='${g.id}'`, (db) => {
        const x = db.groups.find((y) => y.id === g.id);
        assertOpen(x);
        x.members = x.members.filter((m) => m !== d.id);
      });
      committed('Member removed', esc(nameOf(d.id)));
    });
  },

  'edit-group'() {
    const g = currentGroup();
    const hasData = ['expenses', 'contributions', 'transfers'].some((t) => store.db[t].some((r) => r.groupId === g.id));
    openForm({
      title: 'Edit group',
      fields: [
        { name: 'name', label: 'Group name', required: true, value: g.name, maxlength: 50 },
        { name: 'description', label: 'Description', type: 'textarea', value: g.description, maxlength: 200 },
        ...(hasData ? [] : [{ name: 'currency', label: 'Currency', type: 'select', value: g.currency, options: CURRENCIES.map((c) => [c, c]) }]),
      ],
      onSubmit: async (v) => { await store.update('groups', { id: g.id }, v); committed('Group updated', changeLines(g, v, g.currency)); },
    });
  },

  'toggle-settled'() {
    const g = currentGroup();
    const settle = g.status !== 'settled';
    confirmBox(settle ? 'Mark as settled?' : 'Reopen group?', settle ? 'Use this once everyone has paid according to “Who pays whom”. The group gets locked so nothing changes by accident.' : 'Members will be able to add and edit records again.', settle ? 'Mark settled' : 'Reopen', async () => {
      await store.update('groups', { id: g.id }, { status: settle ? 'settled' : 'open' });
      committed(settle ? 'Group settled and locked' : 'Group reopened');
    });
  },

  'delete-group'() {
    const g = currentGroup();
    openForm({
      title: 'Delete group?', danger: true, submit: 'Delete forever',
      intro: `This removes <b>${esc(g.name)}</b> with all its expenses, contributions and transfers. It is still recoverable from git history, but not from the app.`,
      fields: [{ name: 'confirm', label: `Type ${g.id} to confirm`, required: true }],
      onSubmit: async (v) => {
        if (v.confirm.toUpperCase() !== g.id) throw new Error('The ID does not match.');
        await store.transaction([`DELETE FROM expenses WHERE groupId='${g.id}'`, `DELETE FROM contributions WHERE groupId='${g.id}'`, `DELETE FROM transfers WHERE groupId='${g.id}'`, `DELETE FROM groups WHERE id='${g.id}'`], (db) => {
          db.expenses = db.expenses.filter((e) => e.groupId !== g.id);
          db.transfers = db.transfers.filter((t) => t.groupId !== g.id);
          db.contributions = db.contributions.filter((c) => c.groupId !== g.id);
          db.groups = db.groups.filter((x) => x.id !== g.id);
        });
        committed('Group deleted');
        location.hash = '#/home';
      },
    });
  },

  'add-expense'() {
    const g = currentGroup();
    openForm({
      title: 'Add expense', fields: expenseFields(g), submit: 'Add expense',
      onSubmit: async (v) => {
        assertOpen(g);
        const { category, ...patch } = expensePatch(v, g);
        const row = { id: rid('E'), groupId: g.id, ...patch, createdBy: me().id, createdAt: nowIso() };
        await store.insert('expenses', row);
        committed(row.isAdvance ? 'Advance added' : 'Expense added', `“${esc(row.description)}” · ${money(row.amount, g.currency)} · paid by ${esc(nameOf(row.paidBy))}`);
      },
    });
  },
  'edit-expense'(d) {
    const g = currentGroup();
    const e = store.get('expenses', d.id);
    openForm({
      title: 'Edit expense', fields: expenseFields(g, e),
      onSubmit: async (v) => {
        assertOpen(g);
        const patch = expensePatch(v, g);
        await store.update('expenses', { id: e.id }, { ...patch, updatedBy: me().id });
        committed(`Updated “${e.description}”`, changeLines(e, patch, g.currency));
      },
    });
  },
  'delete-expense'(d) {
    const e = store.get('expenses', d.id);
    const linked = store.db.expenses.filter((x) => x.advanceOf === e.id).length;
    confirmBox('Delete expense?', `“${esc(e.description)}” — ${money(e.amount, currentGroup().currency)}${linked ? `<br>Its ${linked} balance payment${linked === 1 ? '' : 's'} will stay as normal expenses.` : ''}`, 'Delete', async () => {
      assertOpen(currentGroup());
      await store.remove('expenses', { id: e.id });
      committed('Expense deleted', `“${esc(e.description)}” · ${money(e.amount, currentGroup().currency)}`);
    });
  },

  'add-contribution'() {
    const g = currentGroup();
    openForm({
      title: 'Add money to the pool', intro: 'Record cash someone put into the shared capital.', fields: contributionFields(g), submit: 'Add',
      onSubmit: async (v) => {
        assertOpen(g);
        const row = { id: rid('C'), groupId: g.id, userId: v.userId, amount: amountOk(v.amount), note: v.note, date: v.date, createdBy: me().id, createdAt: nowIso() };
        if (!g.members.includes(row.userId)) throw new Error('Contributor must be a member.');
        await store.insert('contributions', row);
        committed('Added to pool', `${esc(nameOf(row.userId))} · ${money(row.amount, g.currency)}`);
      },
    });
  },
  'edit-contribution'(d) {
    const g = currentGroup();
    const c = store.get('contributions', d.id);
    openForm({
      title: 'Edit contribution', fields: contributionFields(g, c),
      onSubmit: async (v) => {
        assertOpen(g);
        const patch = { userId: v.userId, amount: amountOk(v.amount), note: v.note, date: v.date };
        await store.update('contributions', { id: c.id }, { ...patch, updatedBy: me().id });
        committed('Contribution updated', changeLines(c, patch, g.currency));
      },
    });
  },
  'delete-contribution'(d) {
    const c = store.get('contributions', d.id);
    confirmBox('Delete contribution?', `${esc(nameOf(c.userId))} — ${money(c.amount, currentGroup().currency)}`, 'Delete', async () => {
      assertOpen(currentGroup());
      await store.remove('contributions', { id: c.id });
      committed('Contribution deleted', `${esc(nameOf(c.userId))} · ${money(c.amount, currentGroup().currency)}`);
    });
  },

  filter(d) { ui.filter[d.group] = d.cat; render(); },

  'pay-due'(d) {
    const g = currentGroup();
    const adv = store.get('expenses', d.id);
    const st = summarize(g, store.db).advances.find((a) => a.id === d.id);
    openForm({
      title: 'Pay the remaining bill',
      intro: `For “${esc(adv.description)}”${st?.total ? ` — ${money(st.paid, g.currency)} of ${money(st.total, g.currency)} paid so far.` : '.'}`,
      fields: expenseFields(g, { description: `Balance: ${adv.description}`.slice(0, 80), amount: st?.due || '', paidBy: adv.paidBy, categories: categoriesOf(adv), advanceOf: adv.id }),
      submit: 'Add payment',
      onSubmit: async (v) => {
        assertOpen(g);
        const { category, ...patch } = expensePatch(v, g);
        await store.insert('expenses', { id: rid('E'), groupId: g.id, ...patch, advanceOf: adv.id, createdBy: me().id, createdAt: nowIso() });
        const left = summarize(g, store.db).advances.find((a) => a.id === adv.id);
        committed('Payment added', [`${money(patch.amount, g.currency)} toward “${esc(adv.description)}”`, left?.total ? (left.due > 0 ? `${money(left.due, g.currency)} still due` : 'Fully paid ✓') : '']);
      },
    });
  },

  'add-transfer'() {
    const g = currentGroup();
    openForm({
      title: 'Record a transfer', intro: 'Money handed from one member to another — e.g. you sent someone money to pay the hotel, or paid back what you owed. The sender gets credit; the receiver is charged.',
      fields: transferFields(g), submit: 'Record transfer',
      onSubmit: async (v) => {
        assertOpen(g);
        const patch = transferPatch(v, g);
        await store.insert('transfers', { id: rid('T'), groupId: g.id, ...patch, createdBy: me().id, createdAt: nowIso() });
        ui.tab[g.id] = 'transfers';
        committed('Transfer recorded', `${esc(nameOf(patch.from))} → ${esc(nameOf(patch.to))} · ${money(patch.amount, g.currency)}`);
      },
    });
  },
  'edit-transfer'(d) {
    const g = currentGroup();
    const t = store.get('transfers', d.id);
    openForm({
      title: 'Edit transfer', fields: transferFields(g, t),
      onSubmit: async (v) => {
        assertOpen(g);
        const patch = transferPatch(v, g);
        await store.update('transfers', { id: t.id }, { ...patch, updatedBy: me().id });
        committed('Transfer updated', changeLines(t, patch, g.currency));
      },
    });
  },
  'delete-transfer'(d) {
    const t = store.get('transfers', d.id);
    confirmBox('Delete transfer?', `${esc(nameOf(t.from))} → ${esc(nameOf(t.to))} — ${money(t.amount, currentGroup().currency)}`, 'Delete', async () => {
      assertOpen(currentGroup());
      await store.remove('transfers', { id: t.id });
      committed('Transfer deleted', `${esc(nameOf(t.from))} → ${esc(nameOf(t.to))} · ${money(t.amount, currentGroup().currency)}`);
    });
  },
  'mark-paid'(d) {
    const g = currentGroup();
    openForm({
      title: 'Mark as paid', intro: `${esc(nameOf(d.from))} → ${d.to === 'pool' ? 'the pool' : esc(nameOf(d.to))}. Change the amount if only part was paid.`,
      fields: [
        { name: 'amount', label: `Amount paid (${g.currency})`, type: 'number', required: true, value: d.amount },
        { name: 'note', label: 'Note (optional)', placeholder: 'e.g. paid by UPI', maxlength: 80 },
        { name: 'date', label: 'Date', type: 'date', required: true, value: today() },
      ],
      submit: 'Record payment',
      onSubmit: async (v) => {
        assertOpen(g);
        const patch = transferPatch({ ...v, from: d.from, to: d.to, purpose: 'settle' }, g);
        await store.insert('transfers', { id: rid('T'), groupId: g.id, ...patch, createdBy: me().id, createdAt: nowIso() });
        committed('Payment recorded', `${esc(nameOf(d.from))} → ${d.to === 'pool' ? 'the pool' : esc(nameOf(d.to))} · ${money(patch.amount, g.currency)}`);
      },
    });
  },

  // ---- automatic access (superadmin) ----
  'setup-access'(d) {
    const reset = !!d.reset;
    openForm({
      title: reset ? 'Reset access' : 'Set up automatic access',
      intro: reset
        ? 'Creates a new access key and invite code. <b>Every other member will need to enter the new invite code once</b> at their next login.'
        : 'Paste your GitHub write key once. From now on new people sign up with the invite code, and members get the key automatically when they log in.',
      fields: [tokenField, inviteField, passwordField],
      submit: reset ? 'Reset access' : 'Turn on',
      danger: reset,
      onSubmit: async (v) => {
        checkInvite(v.invite);
        await checkAdminPassword(v.password);
        await checkTokenWorks(v.token);
        await access.setupAccess(me(), v.password, v.token, v.invite);
        await store.load();
        committed(reset ? 'Access reset' : 'Automatic access is on', 'Share the invite code with people who should sign up');
      },
    });
  },
  'replace-token'() {
    const on = access.isOn();
    openForm({
      title: on ? 'Replace the key' : 'Turn access back on',
      intro: 'Everyone gets the new key automatically on their next visit.',
      fields: [tokenField, passwordField],
      submit: on ? 'Replace key' : 'Turn on',
      onSubmit: async (v) => {
        await checkAdminPassword(v.password);
        await checkTokenWorks(v.token);
        await access.replaceToken(me(), v.password, v.token);
        await store.load();
        committed(on ? 'Key replaced' : 'Access turned on', 'Members pick it up automatically');
      },
    });
  },
  'change-invite'() {
    openForm({
      title: 'Change invite code', intro: 'The old code stops working for new sign-ups. Existing members keep their access.',
      fields: [inviteField, passwordField],
      onSubmit: async (v) => {
        checkInvite(v.invite);
        await checkAdminPassword(v.password);
        await access.changeInvite(me(), v.password, v.invite);
        committed('Invite code changed', 'Share the new code with people who should sign up');
      },
    });
  },
  'switch-off'() {
    confirmBox('Turn off access?', 'The key is removed from the keyring. <b>Nobody can sign up or save</b> (you included) until you turn it on again with a key. Every browser drops the key on its next visit.<br><br>For a hard stop, also delete the token on GitHub.', 'Turn off', async () => {
      await access.switchOff();
      committed('Access turned off', 'Turn it on again from this page with a key');
    });
  },

  // ---- admin ----
  'toggle-role'(d) {
    const x = userById(d.id);
    const toUser = x.role === 'superadmin';
    if (toUser && store.db.users.filter((y) => y.role === 'superadmin').length <= 1) return toast('There must always be at least one superadmin.', 'error');
    confirmBox(toUser ? 'Remove superadmin?' : 'Make superadmin?', `${esc(x.name)} will ${toUser ? 'lose' : 'get'} full control over all users and groups.`, 'Confirm', async () => {
      await store.update('users', { id: x.id }, { role: toUser ? 'user' : 'superadmin' });
      committed('Role updated', `${esc(x.name)} → ${toUser ? 'user' : 'superadmin'}`);
    });
  },
  'toggle-disabled'(d) {
    const x = userById(d.id);
    store.update('users', { id: x.id }, { disabled: !x.disabled }).then(() => { committed(x.disabled ? 'User enabled' : 'User disabled'); render(); }, (e) => toast(esc(e.message), 'error'));
  },
  'reset-password'(d) {
    const x = userById(d.id);
    openForm({
      title: `Reset password for @${x.username}`, intro: 'Tell them the new password privately.',
      fields: [{ name: 'password', label: 'New password', type: 'password', required: true, autocomplete: 'new-password', hint: 'At least 8 characters' }],
      onSubmit: async (v) => {
        const bad = validatePassword(v.password); if (bad) throw new Error(bad);
        await store.update('users', { id: x.id }, await hashPassword(v.password));
        if (access.managedHere()) await access.saveEntry(x.id, v.password); // keeps their automatic access working
        committed('Password reset');
      },
    });
  },
  'delete-user'(d) {
    const x = userById(d.id);
    const db = store.db;
    const has = db.expenses.some((e) => e.paidBy === x.id || e.createdBy === x.id) || db.contributions.some((c) => c.userId === x.id || c.createdBy === x.id)
      || db.transfers.some((t) => t.from === x.id || t.to === x.id || t.createdBy === x.id) || db.groups.some((g) => g.ownerId === x.id);
    if (has) return toast(`${esc(x.name)} owns groups or has records. Disable the account instead, so past splits stay correct.`, 'error');
    confirmBox('Delete user?', `@${esc(x.username)} will be removed from all groups.`, 'Delete', async () => {
      await store.transaction([`UPDATE groups SET members=members-'${x.id}'`, `DELETE FROM users WHERE id='${x.id}'`], (db2) => {
        db2.groups.forEach((g) => { g.members = g.members.filter((m) => m !== x.id); });
        db2.users = db2.users.filter((y) => y.id !== x.id);
      });
      await access.removeEntry(x.id).catch(() => {});
      committed('User deleted');
    });
  },
  'download-db'() {
    const clean = { ...store.db, users: store.db.users.map(({ salt, hash, ...rest }) => rest) };
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([JSON.stringify(clean, null, 2)], { type: 'application/json' }));
    a.download = `splitpool-${today()}.json`;
    a.click();
    URL.revokeObjectURL(a.href);
  },

  // ---- settings ----
  'forget-token'() { setToken(''); toast('Write key removed from this browser.'); store.load().finally(render); },
  'reset-local'() {
    confirmBox('Erase local data?', 'All try-out data in this browser will be deleted.', 'Erase', async () => {
      store.resetLocal(); localStorage.removeItem(SESSION); await store.load(); go('#/login');
    });
  },
  'edit-profile'() {
    const u = me();
    openForm({
      title: 'Change name', fields: [{ name: 'name', label: 'Your name', required: true, value: u.name, maxlength: 40 }],
      onSubmit: async (v) => { await store.update('users', { id: u.id }, { name: v.name }); committed('Name updated', changeLines(u, { name: v.name })); },
    });
  },
  'change-password'() {
    const u = me();
    openForm({
      title: 'Change password',
      fields: [
        { name: 'current', label: 'Current password', type: 'password', required: true, autocomplete: 'current-password' },
        { name: 'password', label: 'New password', type: 'password', required: true, autocomplete: 'new-password', hint: 'At least 8 characters' },
      ],
      onSubmit: async (v) => {
        if (!(await verifyPassword(v.current, u))) throw new Error('Current password is wrong.');
        const bad = validatePassword(v.password); if (bad) throw new Error(bad);
        await store.update('users', { id: u.id }, await hashPassword(v.password));
        if (access.hasEntry(u.id) || access.managedHere()) await access.saveEntry(u.id, v.password);
        committed('Password changed');
      },
    });
  },
};

// event delegation
document.addEventListener('click', (e) => {
  const el = e.target.closest('[data-act]');
  if (!el || !actions[el.dataset.act]) return;
  e.preventDefault();
  try {
    const r = actions[el.dataset.act](el.dataset);
    if (r?.catch) r.catch((err) => toast(esc(err.message), 'error'));
  } catch (err) { toast(esc(err.message), 'error'); }
});

async function handleInlineForm(form, fn) {
  const err = $('.form-error', form);
  const btn = $('button[type=submit]', form);
  err.hidden = true; btn.disabled = true;
  try { await fn(form); } catch (ex) { err.textContent = ex.message; err.hidden = false; } finally { btn.disabled = false; }
}

document.addEventListener('submit', (e) => {
  const f = e.target;
  if (f.id === 'login-form') { e.preventDefault(); handleInlineForm(f, doLogin); }
  if (f.id === 'register-form') { e.preventDefault(); handleInlineForm(f, doRegister); }
  if (f.id === 'conn-form') {
    e.preventDefault();
    handleInlineForm(f, async () => {
      const v = Object.fromEntries(new FormData(f));
      saveConfig({ mode: v.mode, owner: v.owner.trim(), repo: v.repo.trim(), branch: v.branch.trim() || 'main', path: v.path.trim() || 'data/db.json' });
      if (v.token.trim()) setToken(v.token);
      await store.load();
      if (!me()) localStorage.removeItem(SESSION);
      toast(store.canWrite() ? `Connected to ${esc(store.source)} — saving enabled.` : `Connected read-only to ${esc(store.source)}.`);
      render();
    });
  }
});

window.addEventListener('hashchange', () => { render(); $('#main').focus({ preventScroll: true }); window.scrollTo(0, 0); });

// boot
/** Keyring first (it may hand this browser a new token, or take it away), then the data. */
async function loadAll() {
  await access.loadKeyring();
  await access.syncToken();
  await store.load();
}

(async function boot() {
  try {
    await loadAll();
  } catch (e) {
    toast(`Could not load data: ${esc(e.message)}`, 'error');
  }
  render();
})();
