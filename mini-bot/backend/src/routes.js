import express from 'express';
import { config } from './config.js';
import { db } from './db.js';
import { manager, mergeSettings } from './sessions.js';
import { updateSettings, validateSettings } from './settings.js';
import { hashPassword, issueToken, normalizeNumber, rateLimiter, readToken, validatePassword, verifyPassword } from './security.js';

const LOCK_AFTER = 5;
const LOCK_MS = 15 * 60_000;

const pairLimit = rateLimiter({ windowMs: 60_000, max: 6 });
const loginLimit = rateLimiter({ windowMs: 60_000, max: 12 });
const forgotLimit = rateLimiter({ windowMs: 10 * 60_000, max: 3 });

const ip = (req) => (req.headers['x-forwarded-for'] || '').split(',')[0].trim() || req.socket.remoteAddress || 'x';
const fail = (res, status, error) => res.status(status).json({ ok: false, error });
const wrap = (fn) => (req, res) => fn(req, res).catch((err) => {
  console.error(err);
  if (!res.headersSent) fail(res, 500, 'Server error. Please try again.');
});

function publicUser(doc) {
  return {
    number: doc._id,
    name: doc.name || null,
    status: doc.status,
    server: doc.owner,
    settings: mergeSettings(doc.settings),
    connectedAt: doc.connectedAt || null,
    createdAt: doc.createdAt || null,
  };
}

async function auth(req, res, next) {
  const token = (req.headers.authorization || '').replace(/^Bearer\s+/i, '');
  const p = readToken(token);
  if (!p) return fail(res, 401, 'Session expired. Please log in again.');
  const user = await db.users.findOne({ _id: p.n });
  if (!user || (user.pv || 0) !== p.pv) return fail(res, 401, 'Session expired. Please log in again.');
  req.user = user;
  next();
}

const needAuth = (req, res, next) => auth(req, res, next).catch(() => fail(res, 500, 'Server error. Please try again.'));

export function buildRouter() {
  const r = express.Router();

  r.get('/health', (req, res) => res.json(manager.health()));

  // ---------- Linking ----------
  r.post('/pair', wrap(async (req, res) => {
    if (!pairLimit(ip(req))) return fail(res, 429, 'Too many attempts. Wait a minute.');
    const number = normalizeNumber(req.body?.number);
    if (!number) return fail(res, 400, 'Enter your WhatsApp number with country code, e.g. 94771234567');
    const password = req.body?.password || null;
    if (password) {
      const e = validatePassword(password);
      if (e) return fail(res, 400, e);
    }
    if (manager.load >= config.maxSessions) return fail(res, 503, 'This server is full. Try again to use another server.');
    try {
      const { id, code } = await manager.startPair({ number, password });
      res.json({ ok: true, id, code, server: config.serverId });
    } catch (err) {
      fail(res, 502, err.message || 'Could not get a pairing code.');
    }
  }));

  r.post('/qr', wrap(async (req, res) => {
    if (!pairLimit(ip(req))) return fail(res, 429, 'Too many attempts. Wait a minute.');
    const password = req.body?.password || null;
    if (password) {
      const e = validatePassword(password);
      if (e) return fail(res, 400, e);
    }
    if (manager.load >= config.maxSessions) return fail(res, 503, 'This server is full. Try again to use another server.');
    const { id } = manager.startQr({ password });
    res.json({ ok: true, id, server: config.serverId });
  }));

  r.get('/pair/:id', (req, res) => {
    const st = manager.pairStatus(req.params.id);
    if (!st) return fail(res, 404, 'Link request not found or expired.');
    res.json({ ok: true, ...st });
  });

  r.delete('/pair/:id', (req, res) => {
    manager.cancelPair(req.params.id);
    res.json({ ok: true });
  });

  // ---------- Account ----------
  r.post('/login', wrap(async (req, res) => {
    if (!loginLimit(ip(req))) return fail(res, 429, 'Too many attempts. Wait a minute.');
    const number = normalizeNumber(req.body?.number);
    const password = String(req.body?.password || '');
    if (!number || !password) return fail(res, 400, 'Enter your number and password.');
    const user = await db.users.findOne({ _id: number });
    if (!user?.passwordHash) return fail(res, 401, 'Wrong number or password.');
    if (user.lockUntil && user.lockUntil > new Date()) {
      const mins = Math.ceil((user.lockUntil - Date.now()) / 60_000);
      return fail(res, 429, `Too many wrong attempts. Try again in ${mins} min.`);
    }
    let pv = user.pv || 0;
    const $set = { failedLogins: 0, lastLoginAt: new Date() };
    if (!(await verifyPassword(password, user.passwordHash))) {
      const resetOk = user.resetHash && user.resetExpires > new Date() && (await verifyPassword(password, user.resetHash));
      if (!resetOk) {
        const failed = (user.failedLogins || 0) + 1;
        const upd = { failedLogins: failed >= LOCK_AFTER ? 0 : failed };
        if (failed >= LOCK_AFTER) upd.lockUntil = new Date(Date.now() + LOCK_MS);
        await db.users.updateOne({ _id: number }, { $set: upd });
        return fail(res, 401, 'Wrong number or password.');
      }
      // Temporary password from "forgot password" becomes the real one.
      pv += 1;
      Object.assign($set, { passwordHash: user.resetHash, pv });
    }
    await db.users.updateOne({ _id: number }, { $set, $unset: { lockUntil: '', resetHash: '', resetExpires: '' } });
    res.json({ ok: true, token: issueToken(number, pv), user: publicUser(user) });
  }));

  r.post('/forgot', wrap(async (req, res) => {
    const number = normalizeNumber(req.body?.number);
    if (!number) return fail(res, 400, 'Enter your WhatsApp number with country code.');
    if (!forgotLimit(`${ip(req)}|${number}`)) return fail(res, 429, 'Please wait a few minutes before trying again.');
    const user = await db.users.findOne({ _id: number }, { projection: { status: 1 } });
    if (user?.status === 'connected') {
      await db.users.updateOne({ _id: number }, { $set: { pendingReset: true, updatedAt: new Date() } });
    }
    // Same answer either way so numbers cannot be probed.
    res.json({ ok: true, message: 'If your bot is online, a new password was sent to your WhatsApp. If not, reconnect your bot and set a new password.' });
  }));

  r.get('/me', needAuth, wrap(async (req, res) => {
    const online = req.user.status === 'connected' && (await isServerAlive(req.user.owner));
    res.json({ ok: true, user: publicUser(req.user), online, hostedHere: manager.active.has(req.user._id) });
  }));

  r.put('/settings', needAuth, wrap(async (req, res) => {
    const { clean, errors } = validateSettings(req.body?.settings);
    if (errors.length) return fail(res, 400, errors.join(', '));
    if (!Object.keys(clean).length) return fail(res, 400, 'Nothing to update.');
    const settings = await updateSettings(req.user._id, clean);
    res.json({ ok: true, settings });
  }));

  r.post('/password', needAuth, wrap(async (req, res) => {
    const { current, next } = req.body || {};
    if (!(await verifyPassword(String(current || ''), req.user.passwordHash))) return fail(res, 400, 'Current password is wrong.');
    const e = validatePassword(next);
    if (e) return fail(res, 400, e);
    const pv = (req.user.pv || 0) + 1;
    await db.users.updateOne({ _id: req.user._id }, { $set: { passwordHash: await hashPassword(next), pv } });
    res.json({ ok: true, token: issueToken(req.user._id, pv) });
  }));

  r.post('/bot/:action', needAuth, wrap(async (req, res) => {
    const number = req.user._id;
    const action = req.params.action;
    if (!['restart', 'logout'].includes(action)) return fail(res, 404, 'Unknown action.');
    // Handle locally if this server hosts the bot, otherwise flag it for the owning server.
    const local = action === 'logout' ? await manager.logoutNumber(number) : await manager.restartNumber(number);
    if (!local) {
      if (!['connected', 'restart_requested'].includes(req.user.status)) return fail(res, 409, 'Your bot is not connected.');
      await db.users.updateOne({ _id: number }, { $set: { status: `${action}_requested`, updatedAt: new Date() } });
    }
    res.json({ ok: true });
  }));

  // ---------- Admin (optional, needs ADMIN_KEY) ----------
  r.get('/admin/sessions', (req, res) => {
    if (!config.adminKey || req.headers['x-admin-key'] !== config.adminKey) return fail(res, 403, 'Forbidden');
    res.json({ ok: true, ...manager.health(), sessions: [...manager.active.values()].map((s) => s.info()) });
  });

  return r;
}

async function isServerAlive(id) {
  if (id === config.serverId) return true;
  const s = await db.servers.findOne({ _id: id }, { projection: { lastSeen: 1 } });
  return !!s && Date.now() - s.lastSeen.getTime() < 3 * config.heartbeatMs;
}

export function cors(req, res, next) {
  const origin = req.headers.origin;
  const allowAll = config.corsOrigins.includes('*');
  if (origin && (allowAll || config.corsOrigins.includes(origin))) {
    res.setHeader('Access-Control-Allow-Origin', allowAll ? '*' : origin);
    res.setHeader('Vary', 'Origin');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS');
    res.setHeader('Access-Control-Max-Age', '86400');
  }
  if (req.method === 'OPTIONS') return res.sendStatus(204);
  next();
}
