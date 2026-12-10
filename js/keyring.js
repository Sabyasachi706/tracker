// ---------------------------------------------------------------------------
// keyring.js — automatic write access.
//
// data/keyring.json (public, like everything in the repo) holds only
// ENCRYPTED values:
//
//   token   the GitHub write token, encrypted with a random group key
//           → null when the superadmin switches access OFF
//   invite  the group key, encrypted with the invite code (for new sign-ups)
//   users   { userId: group key encrypted with that user's password }
//
// Logging in unlocks your copy of the group key with your password, then the
// token. The group key is remembered in this browser, so when the superadmin
// replaces the token everyone picks up the new one on their next visit, and
// when access is switched off everyone's browser drops the token.
// ---------------------------------------------------------------------------
import { store, getConfig, setToken } from './store.js';
import { newGroupKey, sealWithSecret, openWithSecret, sealWithKey, openWithKey } from './auth.js';

const PATH = 'data/keyring.json';
const LS_KEY = 'splitpool.groupkey';

const empty = () => ({ schema: 1, token: null, invite: null, users: {}, updatedAt: null });
export const keyring = { data: null, loaded: false };

const getGroupKey = () => localStorage.getItem(LS_KEY) || '';
const setGroupKey = (k) => (k ? localStorage.setItem(LS_KEY, k) : localStorage.removeItem(LS_KEY));

export const supported = () => getConfig().mode === 'github';
export const isOn = () => !!keyring.data?.token;
export const inviteOpen = () => isOn() && !!keyring.data?.invite;
export const hasEntry = (userId) => !!keyring.data?.users?.[userId];
export const entryCount = () => Object.keys(keyring.data?.users || {}).length;

/** Read the keyring without the token (works for visitors; falls back to the published copy). */
export async function loadKeyring() {
  keyring.loaded = false;
  if (!supported()) { keyring.data = null; return; }
  try {
    const r = await store.readFile(PATH, { auth: false });
    keyring.data = { ...empty(), ...(r.json || {}) };
  } catch {
    try {
      const res = await fetch(`${PATH}?t=${Date.now()}`, { cache: 'no-store' });
      keyring.data = res.ok ? { ...empty(), ...(await res.json()) } : empty();
    } catch { keyring.data = null; return; }
  }
  keyring.loaded = true;
}

/**
 * On every visit: follow the superadmin's switch.
 *   access OFF      → drop the token from this browser
 *   token replaced  → pick up the new one
 */
export async function syncToken() {
  if (!keyring.loaded) return;            // couldn't read it: change nothing
  const k = getGroupKey();
  if (!k) return;                         // this browser never joined automatic access
  if (!keyring.data.token) { setToken(''); return; }
  try { setToken(await openWithKey(k, keyring.data.token)); }
  catch { setGroupKey(''); setToken(''); } // group key was reset → user must use the invite code again
}

async function useGroupKey(k) {
  const token = await openWithKey(k, keyring.data.token);
  setGroupKey(k);
  setToken(token);
}

async function saveKeyring(statement, fn) {
  const out = await store.writeFile(PATH, statement, (d) => {
    const full = { ...empty(), ...d };
    fn(full);
    full.updatedAt = new Date().toISOString();
    Object.assign(d, full);
  }, empty);
  keyring.data = { ...empty(), ...out.draft };
  keyring.loaded = true;
  return out;
}

/** Store (or refresh) this user's own copy of the group key, locked with their password. */
export async function saveEntry(userId, password, k = getGroupKey()) {
  if (!k) return;
  const blob = await sealWithSecret(password, k);
  await saveKeyring(`UPDATE keyring SET users.${userId}='***'`, (d) => { d.users[userId] = blob; });
}

export async function removeEntry(userId) {
  if (!hasEntry(userId)) return;
  await saveKeyring(`DELETE FROM keyring.users WHERE id='${userId}'`, (d) => { delete d.users[userId]; });
}

/**
 * After a successful login. Returns:
 *   'ok'           token unlocked with the password
 *   'need-invite'  access is on but this user has no copy yet (or it was reset)
 *   'off'          access is switched off / not set up
 */
export async function unlockAtLogin(user, password) {
  if (!supported() || !keyring.loaded) return 'off';
  if (!isOn()) { if (getGroupKey()) setToken(''); return 'off'; }
  const entry = keyring.data.users[user.id];
  if (!entry) return 'need-invite';
  try { await useGroupKey(await openWithSecret(password, entry)); return 'ok'; }
  catch { return 'need-invite'; }
}

/** Unlock with the invite code (new sign-up, or an existing user without a copy). */
export async function unlockWithInvite(code) {
  if (!inviteOpen()) throw new Error('Sign-ups are closed right now. Ask the superadmin.');
  let k;
  try { k = await openWithSecret(code.trim(), keyring.data.invite); }
  catch { throw new Error('That invite code is not right.'); }
  await useGroupKey(k);
  return k;
}

// ---- superadmin controls ---------------------------------------------------

/** The superadmin's group key, from this browser or unlocked with their password. */
async function adminKey(admin, password) {
  const entry = keyring.data?.users?.[admin.id];
  if (entry) return openWithSecret(password, entry);
  const k = getGroupKey();
  if (k) return k;
  throw new Error('Your copy of the access key is missing. Use “Reset access” to start fresh.');
}

/** First-time setup, or a full reset: new group key, token, invite code. Everyone else re-enters the invite code once. */
export async function setupAccess(admin, password, token, inviteCode) {
  const k = newGroupKey();
  setToken(token.trim());                    // needed to write the keyring itself
  const [tokenBlob, inviteBlob, adminBlob] = await Promise.all([
    sealWithKey(k, token.trim()), sealWithSecret(inviteCode.trim(), k), sealWithSecret(password, k),
  ]);
  await saveKeyring("UPDATE keyring SET token='***', invite='***', users={}", (d) => {
    d.token = tokenBlob; d.invite = inviteBlob; d.users = { [admin.id]: adminBlob };
  });
  setGroupKey(k);
}

/** Put a (new) token in — also how access is switched back ON. Everyone gets it automatically. */
export async function replaceToken(admin, password, token) {
  const k = await adminKey(admin, password);
  setToken(token.trim());
  const blob = await sealWithKey(k, token.trim());
  await saveKeyring("UPDATE keyring SET token='***'", (d) => { d.token = blob; });
  setGroupKey(k);
}

export async function changeInvite(admin, password, inviteCode) {
  const k = await adminKey(admin, password);
  const blob = await sealWithSecret(inviteCode.trim(), k);
  await saveKeyring("UPDATE keyring SET invite='***'", (d) => { d.invite = blob; });
}

/** The kill switch: removes the token. Sign-ups stop and every browser drops the token on its next visit. */
export async function switchOff() {
  await saveKeyring('UPDATE keyring SET token=NULL', (d) => { d.token = null; });
  setToken('');
}

/** True once the superadmin has set up automatic access (even if it is switched off now). */
export const isSetUp = () => !!(keyring.data?.invite || entryCount());
/** Set up, but the token has been removed (the kill switch is on). */
export const loadedOff = () => keyring.loaded && isSetUp() && !isOn();
/** This browser got its token through the keyring (so logging out should forget it). */
export const managedHere = () => !!getGroupKey();
export function forgetHere() { setGroupKey(''); setToken(''); }
