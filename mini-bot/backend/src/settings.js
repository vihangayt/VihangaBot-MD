import { DEFAULT_SETTINGS } from './config.js';
import { db } from './db.js';
import { manager, mergeSettings } from './sessions.js';

const bool = (v) => (typeof v === 'boolean' ? v : undefined);
const oneOf = (...opts) => (v) => (opts.includes(v) ? v : undefined);
const emojis = (v) => {
  const arr = Array.isArray(v) ? v : typeof v === 'string' ? v.split(/[\s,]+/) : null;
  if (!arr) return undefined;
  const clean = arr.map((e) => String(e).trim()).filter((e) => e && e.length <= 16).slice(0, 30);
  return clean.length ? clean : undefined;
};

const RULES = {
  prefix: (v) => (typeof v === 'string' && v.length <= 3 && !/\s/.test(v) ? v : undefined),
  mode: oneOf('public', 'private', 'inbox', 'groups'),
  autoViewStatus: bool,
  autoLikeStatus: bool,
  statusEmojis: emojis,
  autoRead: bool,
  presence: oneOf('off', 'typing', 'recording'),
  alwaysOnline: bool,
  antiDelete: oneOf('off', 'inbox', 'chat'),
  antiViewOnce: oneOf('off', 'inbox', 'chat'),
  antiCall: bool,
  antiCallMessage: (v) => (typeof v === 'string' ? v.slice(0, 300) : undefined),
  autoReact: bool,
  reactEmojis: emojis,
  sudo: (v) => (Array.isArray(v) ? [...new Set(v.map((n) => String(n).replace(/\D/g, '')).filter((n) => n.length >= 8 && n.length <= 15))].slice(0, 10) : undefined),
};

/** Keeps only known keys with valid values; returns { clean, errors }. */
export function validateSettings(input) {
  const clean = {};
  const errors = [];
  if (!input || typeof input !== 'object') return { clean, errors: ['settings must be an object'] };
  for (const [k, v] of Object.entries(input)) {
    if (!(k in RULES)) continue;
    const out = RULES[k](v);
    if (out === undefined) errors.push(`invalid value for ${k}`);
    else clean[k] = out;
  }
  return { clean, errors };
}

export async function updateSettings(number, patch) {
  const $set = { updatedAt: new Date() };
  for (const [k, v] of Object.entries(patch)) $set[`settings.${k}`] = v;
  const doc = await db.users.findOneAndUpdate({ _id: number }, { $set }, { returnDocument: 'after', projection: { settings: 1 } });
  if (!doc) return null;
  const merged = mergeSettings(doc.settings);
  manager.applySettings(number, merged);
  return merged;
}

export function resetSettings(number) {
  return updateSettings(number, { ...DEFAULT_SETTINGS });
}
