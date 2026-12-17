import { randomBytes } from 'node:crypto';
import makeWASocket, {
  Browsers,
  DisconnectReason,
  fetchLatestWaWebVersion,
  jidDecode,
  jidNormalizedUser,
} from 'baileys';
import { config, DEFAULT_SETTINGS } from './config.js';
import { db } from './db.js';
import { log, waLogger } from './logger.js';
import { AuthStore } from './auth-store.js';
import { generatePassword, hashPassword } from './security.js';
import { attachBot, sendConnectMessage } from './bot/handler.js';
import { TTLCache } from './utils.js';

const PAIR_TIMEOUT_MS = 3 * 60_000;
const DONE_KEEP_MS = 2 * 60_000;
const LIVE_STATUSES = ['connected', 'connecting', 'restart_requested', 'logout_requested'];

let waVersion;
async function refreshVersion() {
  try {
    const r = await fetchLatestWaWebVersion();
    if (Array.isArray(r?.version)) waVersion = r.version;
  } catch {}
}

export function mergeSettings(s) {
  return { ...DEFAULT_SETTINGS, ...(s && typeof s === 'object' ? s : {}) };
}

/** One WhatsApp socket: either linking (pairing) or a live bot. */
class Session {
  constructor(manager, store, { pairing = null, number = null, settings = null } = {}) {
    this.manager = manager;
    this.store = store;
    this.pairing = pairing; // { id, mode, number, password, status, code, qr, error }
    this.number = number;
    this.settings = mergeSettings(settings);
    this.sock = null;
    this.stopped = false;
    this.opened = false;
    this.retries = 0;
    this.startedAt = Date.now();
    this.connectedAt = null;
    this.msgStore = new TTLCache({ max: 600, ttlMs: 6 * 3600_000 });
    this.groupCache = new TTLCache({ max: 200, ttlMs: 10 * 60_000 });
    this.retryCache = new TTLCache({ max: 2000, ttlMs: 10 * 60_000 });
    this.sentIds = new TTLCache({ max: 500, ttlMs: 10 * 60_000 });
    this.store.onOwnershipLost = () => {
      log.warn({ number: this.number }, 'session moved to another server, stopping here');
      this.manager.drop(this, { logout: false, flush: false });
    };
  }

  get jid() {
    return this.sock?.user?.id ? jidNormalizedUser(this.sock.user.id) : null;
  }

  connect() {
    if (this.stopped) return;
    const sock = makeWASocket({
      version: waVersion,
      auth: this.store.state,
      logger: waLogger,
      browser: Browsers.macOS('Chrome'),
      markOnlineOnConnect: false,
      syncFullHistory: false,
      shouldSyncHistoryMessage: () => false,
      generateHighQualityLinkPreview: false,
      connectTimeoutMs: 60_000,
      keepAliveIntervalMs: 25_000,
      defaultQueryTimeoutMs: 60_000,
      msgRetryCounterCache: this.retryCache,
      getMessage: async (key) => this.msgStore.get(key.id)?.message || undefined,
      cachedGroupMetadata: async (jid) => this.groupCache.get(jid),
    });
    this.sock = sock;

    sock.ev.on('creds.update', () => this.store.markCredsDirty());
    sock.ev.on('connection.update', (u) => this.onConnectionUpdate(sock, u).catch((err) => {
      log.error({ err: err.message, number: this.number }, 'connection.update handler failed');
    }));
    if (!this.pairing) attachBot(this, sock);
  }

  async onConnectionUpdate(sock, { connection, lastDisconnect, qr }) {
    if (sock !== this.sock || this.stopped) return;
    const p = this.pairing;

    if (qr && p) {
      if (p.mode === 'qr') {
        p.qr = qr;
        p.status = 'qr';
      } else if (!p.codeRequested) {
        p.codeRequested = true;
        try {
          const code = await sock.requestPairingCode(p.number);
          p.code = code?.match(/.{1,4}/g)?.join('-') || code;
          p.status = 'code';
          p.resolveCode?.(p.code);
        } catch (err) {
          p.status = 'failed';
          p.error = 'Could not get a pairing code. Check the number and try again.';
          p.rejectCode?.(new Error(p.error));
          this.manager.drop(this, { logout: false, flush: false });
        }
      }
    }

    if (connection === 'open') {
      this.retries = 0;
      this.opened = true;
      this.connectedAt = Date.now();
      const number = jidDecode(sock.user.id)?.user;
      if (p) await this.manager.finishPairing(this, number);
      else await this.manager.markConnected(this);
      return;
    }

    if (connection === 'close') {
      const code = lastDisconnect?.error?.output?.statusCode;
      if (p && !this.opened) {
        if (code === DisconnectReason.restartRequired) return this.reconnect(0); // normal after a successful link
        p.status = p.status === 'qr' && code === DisconnectReason.timedOut ? 'expired' : 'failed';
        p.error ??= code === DisconnectReason.timedOut ? 'QR expired. Generate a new one.' : 'Linking failed. Please try again.';
        p.rejectCode?.(new Error(p.error));
        return this.manager.drop(this, { logout: false, flush: false });
      }
      if (code === DisconnectReason.loggedOut || code === DisconnectReason.forbidden || code === DisconnectReason.multideviceMismatch) {
        return this.manager.handleLoggedOut(this, code);
      }
      if (code === DisconnectReason.connectionReplaced) {
        const doc = await db.users.findOne({ _id: this.number }, { projection: { owner: 1 } });
        if (doc?.owner !== config.serverId) return this.manager.drop(this, { logout: false, flush: false });
      }
      if (code === DisconnectReason.badSession && this.retries >= 3) {
        return this.manager.handleLoggedOut(this, code);
      }
      this.reconnect();
    }
  }

  reconnect(delayMs) {
    if (this.stopped) return;
    this.retries++;
    const wait = delayMs ?? Math.min(60_000, 2_000 * 2 ** Math.min(this.retries - 1, 5));
    try { this.sock?.ev.removeAllListeners(); this.sock?.end(undefined); } catch {}
    this.sock = null;
    setTimeout(() => this.connect(), wait).unref();
  }

  async close({ logout = false, flush = true } = {}) {
    if (this.stopped) return;
    this.stopped = true;
    const sock = this.sock;
    this.sock = null;
    if (sock) {
      if (logout) {
        try { await Promise.race([sock.logout(), new Promise((r) => setTimeout(r, 8000))]); } catch {}
      }
      try { sock.ev.removeAllListeners(); sock.end(undefined); } catch {}
    }
    await this.store.close({ flush: flush && !logout }).catch(() => {});
  }

  async send(jid, content, opts = {}) {
    if (!this.sock) throw new Error('not connected');
    const m = await this.sock.sendMessage(jid, content, opts);
    if (m?.key?.id) this.sentIds.set(m.key.id, true);
    return m;
  }

  info() {
    return {
      number: this.number,
      status: this.opened && this.sock ? 'connected' : 'connecting',
      uptime: this.connectedAt ? Date.now() - this.connectedAt : 0,
    };
  }
}

export class SessionManager {
  constructor() {
    this.active = new Map(); // number -> Session
    this.pending = new Map(); // pairId -> Session
    this.done = new Map(); // pairId -> finished pairing snapshot
    this.lastSync = new Date();
    this.timers = [];
  }

  get load() {
    return this.active.size + this.pending.size;
  }

  health() {
    const connected = [...this.active.values()].filter((s) => s.opened && s.sock).length;
    return {
      ok: true,
      serverId: config.serverId,
      bot: config.bot.name,
      version: config.bot.version,
      active: this.active.size,
      connected,
      pending: this.pending.size,
      capacity: config.maxSessions,
      available: Math.max(0, config.maxSessions - this.load),
      uptime: Math.round(process.uptime()),
    };
  }

  async start() {
    await refreshVersion();
    this.timers.push(setInterval(refreshVersion, 6 * 3600_000));
    this.timers.push(setInterval(() => this.sync().catch((e) => log.warn({ err: e.message }, 'sync failed')), config.settingsPollMs));
    this.timers.push(setInterval(() => this.heartbeat().catch(() => {}), config.heartbeatMs));
    this.timers.push(setInterval(() => this.adoptOrphans().catch((e) => log.warn({ err: e.message }, 'adopt failed')), 5 * 60_000));
    for (const t of this.timers) t.unref();
    await this.heartbeat();
    await this.restoreOwned();
  }

  async restoreOwned() {
    const users = await db.users
      .find({ owner: config.serverId, status: { $in: LIVE_STATUSES } }, { projection: { settings: 1 } })
      .toArray();
    log.info(`Restoring ${users.length} session(s)`);
    for (const u of users) {
      await this.restore(u._id, u.settings);
      await new Promise((r) => setTimeout(r, 1500)); // stagger logins
    }
  }

  async restore(number, settings) {
    if (this.active.has(number)) return;
    const store = await AuthStore.load(number);
    if (!store) {
      await db.users.updateOne({ _id: number }, { $set: { status: 'logged_out', updatedAt: new Date() } });
      return;
    }
    const s = new Session(this, store, { number, settings });
    this.active.set(number, s);
    s.connect();
  }

  newPairId() {
    return randomBytes(9).toString('base64url');
  }

  /** Pairing-code flow. Resolves with the 8-char code. */
  async startPair({ number, password }) {
    const id = this.newPairId();
    const pairing = { id, mode: 'code', number, password, status: 'starting', createdAt: Date.now() };
    const codePromise = new Promise((resolve, reject) => {
      pairing.resolveCode = resolve;
      pairing.rejectCode = reject;
    });
    codePromise.catch(() => {});
    this.beginPairing(pairing);
    const code = await Promise.race([
      codePromise,
      new Promise((_, rej) => setTimeout(() => rej(new Error('WhatsApp did not respond in time. Try again.')), 24_000)),
    ]);
    return { id, code };
  }

  startQr({ password }) {
    const id = this.newPairId();
    this.beginPairing({ id, mode: 'qr', number: null, password, status: 'starting', createdAt: Date.now() });
    return { id };
  }

  beginPairing(pairing) {
    const s = new Session(this, AuthStore.fresh(), { pairing });
    this.pending.set(pairing.id, s);
    s.pairTimer = setTimeout(() => {
      if (this.pending.get(pairing.id) === s) {
        pairing.status = 'expired';
        pairing.error = 'Linking timed out. Please try again.';
        pairing.rejectCode?.(new Error(pairing.error));
        this.drop(s, { logout: false, flush: false });
      }
    }, PAIR_TIMEOUT_MS);
    s.pairTimer.unref();
    s.connect();
  }

  pairStatus(id) {
    const s = this.pending.get(id);
    const p = s?.pairing || this.done.get(id);
    if (!p) return null;
    return { id, mode: p.mode, status: p.status, code: p.code || null, qr: p.status === 'qr' ? p.qr : null, number: p.linkedNumber || p.number || null, error: p.error || null };
  }

  cancelPair(id) {
    const s = this.pending.get(id);
    if (s) this.drop(s, { logout: !!s.opened, flush: false });
  }

  async finishPairing(s, number) {
    const p = s.pairing;
    clearTimeout(s.pairTimer);
    this.pending.delete(p.id);
    s.pairing = null;
    s.number = number;

    // Same number already running here (re-link): the old device gets unlinked.
    const old = this.active.get(number);
    if (old && old !== s) await old.close({ logout: old.sock?.user?.id !== s.sock.user.id, flush: false });

    const now = new Date();
    const existing = await db.users.findOne({ _id: number }, { projection: { passwordHash: 1, pv: 1, settings: 1 } });
    let sendPassword = null;
    const $set = { owner: config.serverId, device: s.sock.user.id, status: 'connected', connectedAt: now, updatedAt: now, name: s.sock.user.name || null };
    if (p.password) {
      sendPassword = p.password;
      $set.passwordHash = await hashPassword(p.password);
      $set.pv = (existing?.pv || 0) + 1;
      $set.failedLogins = 0;
    } else if (!existing?.passwordHash) {
      sendPassword = generatePassword();
      $set.passwordHash = await hashPassword(sendPassword);
      $set.pv = 1;
    }
    p.password = null;
    await db.users.updateOne(
      { _id: number },
      { $set, $setOnInsert: { createdAt: now, settings: { ...DEFAULT_SETTINGS } } },
      { upsert: true },
    );
    s.settings = mergeSettings(existing?.settings);
    this.active.set(number, s);
    await s.store.claim(number);

    p.status = 'connected';
    p.linkedNumber = number;
    this.done.set(p.id, p);
    setTimeout(() => this.done.delete(p.id), DONE_KEEP_MS).unref();

    attachBot(s, s.sock);
    log.info({ number }, 'linked new device');
    setTimeout(() => sendConnectMessage(s, { password: sendPassword }).catch(() => {}), 3000).unref();
  }

  async markConnected(s) {
    const doc = await db.users.findOne({ _id: s.number }, { projection: { status: 1 } });
    // A logout asked for while this server was down.
    if (doc?.status === 'logout_requested') return this.logoutNumber(s.number);
    const now = new Date();
    await db.users.updateOne(
      { _id: s.number, owner: config.serverId },
      { $set: { status: 'connected', device: s.sock.user.id, connectedAt: now, updatedAt: now } },
    );
    log.info({ number: s.number }, 'session connected');
  }

  async handleLoggedOut(s, code) {
    log.info({ number: s.number, code }, 'session logged out');
    this.active.delete(s.number);
    await s.close({ logout: false, flush: false });
    await AuthStore.remove(s.number).catch(() => {});
    await db.users.updateOne(
      { _id: s.number, owner: config.serverId },
      { $set: { status: 'logged_out', loggedOutAt: new Date(), updatedAt: new Date() } },
    );
  }

  async drop(s, opts) {
    if (s.pairing) {
      clearTimeout(s.pairTimer);
      this.pending.delete(s.pairing.id);
      if (['failed', 'expired'].includes(s.pairing.status)) {
        this.done.set(s.pairing.id, s.pairing);
        setTimeout(() => this.done.delete(s.pairing.id), DONE_KEEP_MS).unref();
      }
    }
    if (s.number && this.active.get(s.number) === s) this.active.delete(s.number);
    await s.close(opts);
  }

  /** Unlinks the device and deletes the stored session. */
  async logoutNumber(number) {
    const s = this.active.get(number);
    if (!s) return false;
    this.active.delete(number);
    await s.close({ logout: true, flush: false });
    await AuthStore.remove(number).catch(() => {});
    await db.users.updateOne({ _id: number }, { $set: { status: 'logged_out', loggedOutAt: new Date(), updatedAt: new Date() } });
    return true;
  }

  async restartNumber(number) {
    const s = this.active.get(number);
    if (!s) return false;
    await s.store.flush();
    s.reconnect(500);
    return true;
  }

  applySettings(number, settings) {
    const s = this.active.get(number);
    if (!s) return false;
    const before = s.settings.alwaysOnline;
    s.settings = mergeSettings(settings);
    if (s.sock && s.opened && before !== s.settings.alwaysOnline) {
      s.sock.sendPresenceUpdate(s.settings.alwaysOnline ? 'available' : 'unavailable').catch(() => {});
    }
    return true;
  }

  /** Picks up changes made through other servers (settings, takeovers, remote logout). */
  async sync() {
    if (!this.active.size) return;
    const since = new Date(this.lastSync.getTime() - 2000);
    this.lastSync = new Date();
    const docs = await db.users
      .find({ _id: { $in: [...this.active.keys()] }, updatedAt: { $gt: since } }, { projection: { owner: 1, device: 1, status: 1, settings: 1, pendingReset: 1 } })
      .toArray();
    for (const d of docs) {
      const s = this.active.get(d._id);
      if (!s) continue;
      if (d.owner !== config.serverId) {
        // Re-linked on another server -> this device is stale, unlink it. Adopted -> just let go.
        const stale = d.device && s.sock?.user?.id && d.device !== s.sock.user.id;
        log.info({ number: d._id, stale }, 'session owned by another server now');
        await this.drop(s, { logout: stale, flush: false });
      } else if (d.status === 'logout_requested') {
        await this.logoutNumber(d._id);
      } else if (d.status === 'restart_requested') {
        await db.users.updateOne({ _id: d._id }, { $set: { status: 'connected' } });
        await this.restartNumber(d._id);
      } else {
        this.applySettings(d._id, d.settings);
        if (d.pendingReset) await this.resetPassword(s);
      }
    }
  }

  /** Forgot-password flow: new password goes to the user's own WhatsApp chat. */
  async resetPassword(s) {
    const res = await db.users.updateOne({ _id: s.number, pendingReset: true }, { $unset: { pendingReset: '' } });
    if (!res.modifiedCount || !s.sock) return;
    const password = generatePassword();
    await db.users.updateOne({ _id: s.number }, { $set: { resetHash: await hashPassword(password), resetExpires: new Date(Date.now() + 30 * 60_000) } });
    await s.send(s.jid, {
      text: `*🔑 ${config.bot.name} PASSWORD RESET*\n\nTemporary password: \`${password}\`\n_Valid for 30 minutes. It becomes your new password once you log in with it._\n\nLog in at ${config.frontendUrl}/dashboard\nDidn't request this? Ignore it, your old password still works.\n\n${config.bot.footer}`,
    }).catch(() => {});
  }

  async heartbeat() {
    const h = this.health();
    await db.servers.updateOne(
      { _id: config.serverId },
      { $set: { url: config.serverUrl || null, active: h.active, capacity: h.capacity, lastSeen: new Date() } },
      { upsert: true },
    );
  }

  /** Takes over sessions whose server has been silent for a while (e.g. an app was deleted). */
  async adoptOrphans() {
    let free = config.maxSessions - this.load;
    if (free <= 0) return;
    const dead = await db.servers
      .find({ _id: { $ne: config.serverId }, lastSeen: { $lt: new Date(Date.now() - config.orphanAfterMs) } }, { projection: { _id: 1 } })
      .toArray();
    if (!dead.length) return;
    const deadIds = dead.map((d) => d._id);
    while (free-- > 0) {
      const u = await db.users.findOneAndUpdate(
        { owner: { $in: deadIds }, status: { $in: LIVE_STATUSES } },
        { $set: { owner: config.serverId, updatedAt: new Date() } },
        { projection: { settings: 1 }, returnDocument: 'after' },
      );
      if (!u) break;
      await db.auth.updateMany({ sid: u._id }, { $set: { owner: config.serverId } });
      log.info({ number: u._id }, 'adopted orphaned session');
      await this.restore(u._id, u.settings);
    }
  }

  async shutdown() {
    for (const t of this.timers) clearInterval(t);
    const all = [...this.active.values(), ...this.pending.values()];
    await Promise.allSettled(all.map((s) => s.close({ logout: false, flush: !s.pairing })));
  }
}

export const manager = new SessionManager();
