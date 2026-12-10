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
