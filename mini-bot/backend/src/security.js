import { createHmac, randomBytes, randomInt, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import { config } from './config.js';

const scryptAsync = promisify(scrypt);

export async function hashPassword(password) {
  const salt = randomBytes(16);
  const key = await scryptAsync(String(password), salt, 32);
  return `scrypt$${salt.toString('base64')}$${key.toString('base64')}`;
}

export async function verifyPassword(password, stored) {
  if (typeof stored !== 'string' || !stored.startsWith('scrypt$')) return false;
  const [, saltB64, keyB64] = stored.split('$');
  const expected = Buffer.from(keyB64, 'base64');
  const key = await scryptAsync(String(password), Buffer.from(saltB64, 'base64'), expected.length);
  return timingSafeEqual(key, expected);
}

export function generatePassword(length = 10) {
  const chars = 'ABCDEFGHJKMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789';
  let out = '';
  for (let i = 0; i < length; i++) out += chars[randomInt(chars.length)];
  return out;
}

export function validatePassword(p) {
  if (typeof p !== 'string') return 'Password is required';
  if (p.length < 6) return 'Password must be at least 6 characters';
  if (p.length > 64) return 'Password must be 64 characters or less';
  return null;
}

export function normalizeNumber(input) {
  const n = String(input ?? '').replace(/\D/g, '').replace(/^00/, '');
  return n.length >= 8 && n.length <= 15 ? n : null;
}

const b64u = (b) => Buffer.from(b).toString('base64url');
const sign = (data) => createHmac('sha256', config.jwtSecret).update(data).digest('base64url');

/** Compact HMAC token. `pv` (password version) invalidates old tokens after a password change. */
export function issueToken(number, pv, ttlSec = 7 * 24 * 3600) {
  const body = b64u(JSON.stringify({ n: number, pv, exp: Math.floor(Date.now() / 1000) + ttlSec }));
  return `${body}.${sign(body)}`;
}

export function readToken(token) {
  if (typeof token !== 'string' || !token.includes('.')) return null;
  const [body, sig] = token.split('.');
  const good = sign(body);
  if (sig.length !== good.length || !timingSafeEqual(Buffer.from(sig), Buffer.from(good))) return null;
  try {
    const p = JSON.parse(Buffer.from(body, 'base64url').toString());
    if (!p.n || p.exp < Date.now() / 1000) return null;
    return p;
  } catch {
    return null;
  }
}

/** Fixed-window in-memory rate limiter (per server). */
export function rateLimiter({ windowMs, max }) {
  const hits = new Map();
  setInterval(() => {
    const now = Date.now();
    for (const [k, v] of hits) if (v.reset < now) hits.delete(k);
  }, windowMs).unref();
  return (key) => {
    const now = Date.now();
    let e = hits.get(key);
    if (!e || e.reset < now) hits.set(key, (e = { count: 0, reset: now + windowMs }));
    e.count++;
    return e.count <= max;
  };
}
