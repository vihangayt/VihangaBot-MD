import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

// Minimal .env loader so local runs work without an extra dependency.
try {
  const raw = readFileSync(path.join(root, '.env'), 'utf8');
  for (const line of raw.split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)\s*$/);
    if (!m || process.env[m[1]] !== undefined) continue;
    process.env[m[1]] = m[2].replace(/^(['"])(.*)\1$/, '$2');
  }
} catch {}

const env = (k, d = '') => (process.env[k] ?? d).toString().trim();
const list = (v) => v.split(',').map((s) => s.trim()).filter(Boolean);

export const config = {
  root,
  port: Number(env('PORT', '8000')),

  mongoUri: env('MONGODB_URI'),
  dbName: env('DB_NAME', 'vihangamd'),

  // Unique per Heroku app (vmd-1, vmd-2 ...). Must match the id in the frontend config.
  serverId: env('SERVER_ID', 'vmd-1'),
  serverUrl: env('SERVER_URL'),
  maxSessions: Math.max(1, Number(env('MAX_SESSIONS', '50')) || 50),

  // Same value on every backend so a login token works on all of them.
  jwtSecret: env('JWT_SECRET'),
  adminKey: env('ADMIN_KEY'),

  frontendUrl: env('FRONTEND_URL', 'https://vihanga-md.vercel.app').replace(/\/+$/, ''),
  corsOrigins: list(env('CORS_ORIGINS', '*')),

  bot: {
    name: env('BOT_NAME', 'VIHANGA MD'),
    version: '1.0.0',
    footer: env('BOT_FOOTER', '> ⚡ Powered by Vihanga MD'),
    ownerName: env('OWNER_NAME', 'Vihanga'),
    ownerNumber: env('OWNER_NUMBER', '94762898541').replace(/\D/g, ''),
    channelLink: env('CHANNEL_LINK'),
    groupLink: env('GROUP_LINK'),
    logoPath: path.join(root, 'assets', 'logo.jpg'),
  },

  // Persistence tuning (see auth-store.js).
  criticalFlushMs: 8_000,
  bulkFlushMs: 45 * 60_000,
  settingsPollMs: 20_000,
  heartbeatMs: 60_000,
  orphanAfterMs: 15 * 60_000,
};

export function assertConfig() {
  const missing = [];
  if (!config.mongoUri) missing.push('MONGODB_URI');
  if (!config.jwtSecret || config.jwtSecret.length < 16) missing.push('JWT_SECRET (min 16 chars)');
  if (missing.length) {
    console.error(`\n[config] Missing required environment variables: ${missing.join(', ')}\n`);
    process.exit(1);
  }
}

export const DEFAULT_SETTINGS = Object.freeze({
  prefix: '.',
  mode: 'public', // public | private | inbox | groups
  autoViewStatus: true,
  autoLikeStatus: true,
  statusEmojis: ['💙', '⚡', '🔥', '❤️', '✨', '😍', '💯'],
  autoRead: false,
  presence: 'off', // off | typing | recording
  alwaysOnline: false,
  antiDelete: 'inbox', // off | inbox | chat
  antiViewOnce: 'off', // off | inbox | chat
  antiCall: false,
  antiCallMessage: '📵 Sorry, I can’t take calls right now. Please send a message.',
  autoReact: false,
  reactEmojis: ['❤️', '👍', '🔥', '😂', '😮', '💙'],
  sudo: [],
});
