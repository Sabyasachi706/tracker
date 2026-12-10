// Password hashing with PBKDF2-SHA256 (Web Crypto). Only salt + hash are
// stored in db.json — never the password. The CLI (scripts/gitdb.mjs) uses
// the exact same parameters so both can create/verify accounts.

export const ITERATIONS = 150000;

const toHex = (buf) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
const fromHex = (hex) => Uint8Array.from(hex.match(/.{2}/g), (h) => parseInt(h, 16));

export function randomHex(bytes = 16) {
  return toHex(crypto.getRandomValues(new Uint8Array(bytes)));
}

export async function hashPassword(password, salt = randomHex(16)) {
  if (!crypto?.subtle) throw new Error('Secure context required (open the site over https or localhost).');
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', salt: fromHex(salt), iterations: ITERATIONS, hash: 'SHA-256' }, key, 256);
  return { salt, hash: toHex(bits) };
}

export async function verifyPassword(password, user) {
  if (!user?.salt || !user?.hash) return false;
  const { hash } = await hashPassword(password, user.salt);
  // constant-time-ish compare
  let diff = hash.length ^ user.hash.length;
  for (let i = 0; i < hash.length; i++) diff |= hash.charCodeAt(i) ^ (user.hash.charCodeAt(i) || 0);
  return diff === 0;
}

export function validatePassword(pw) {
  if (!pw || pw.length < 8) return 'Password must be at least 8 characters.';
  return null;
}

export function validateUsername(u) {
  if (!/^[a-z0-9_.-]{3,24}$/.test(u)) return 'Username: 3–24 characters, lowercase letters, numbers, . _ -';
  return null;
}

// ---------------------------------------------------------------------------
// Encryption for the keyring (data/keyring.json).
//
// The GitHub write token is never stored in plain text. It is encrypted
// (AES-256-GCM) with a random "group key". The group key is then encrypted
// once per user with a key derived from that user's password, and once with
// the invite code, so:
//   • a user who logs in unlocks the group key → the token
//   • a new user with the invite code unlocks the group key → the token
//   • the superadmin can remove or replace the token in one place.
// ---------------------------------------------------------------------------

const toB64 = (buf) => {
  const bytes = new Uint8Array(buf);
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
};
const fromB64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

async function keyFromSecret(secret, saltHex) {
  const base = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey({ name: 'PBKDF2', salt: fromHex(saltHex), iterations: ITERATIONS, hash: 'SHA-256' }, base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}
const keyFromHex = (hex) => crypto.subtle.importKey('raw', fromHex(hex), 'AES-GCM', false, ['encrypt', 'decrypt']);

async function seal(key, text) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, new TextEncoder().encode(text));
  return { iv: toB64(iv), ct: toB64(ct) };
}
async function unseal(key, blob) {
  try {
    const pt = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: fromB64(blob.iv) }, key, fromB64(blob.ct));
    return new TextDecoder().decode(pt);
  } catch {
    throw new Error('Could not unlock — the password or code is wrong.');
  }
}

/** A new random 256-bit group key, as hex. */
export const newGroupKey = () => randomHex(32);

/** Encrypt text with a password / invite code (fresh salt each time). */
export async function sealWithSecret(secret, text) {
  const salt = randomHex(16);
  return { salt, ...(await seal(await keyFromSecret(secret, salt), text)) };
}
export async function openWithSecret(secret, blob) {
  return unseal(await keyFromSecret(secret, blob.salt), blob);
}

/** Encrypt text with the group key (hex). */
export async function sealWithKey(hex, text) { return seal(await keyFromHex(hex), text); }
export async function openWithKey(hex, blob) { return unseal(await keyFromHex(hex), blob); }
