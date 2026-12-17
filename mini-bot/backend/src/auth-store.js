import { gzipSync, gunzipSync } from 'node:zlib';
import { Binary } from 'mongodb';
import { BufferJSON, initAuthCreds, proto } from 'baileys';
import { config } from './config.js';
import { db } from './db.js';
import { log } from './logger.js';

/*
 * Auth state lives in memory (fast path) and is mirrored to MongoDB so a
 * session survives dyno restarts and can move between Heroku apps.
 *
 * Atlas free tier allows ~10 GB transfer/week and 100 ops/s, so writes are
 * batched per key type:
 *  - creds + keys needed to re-establish the device are flushed within seconds,
 *  - chatty, self-healing keys (signal sessions, sender keys...) are flushed
 *    every ~45 min and on graceful shutdown (Heroku sends SIGTERM),
 *  - message secrets are kept in memory only (bounded).
 */
const CREDS = '__creds';
const CRITICAL = new Set([CREDS, 'pre-key', 'app-state-sync-key', 'identity-key', 'lid-mapping']);
const VOLATILE = new Set(['message-secret']);
const VOLATILE_CAP = 4000;
const PART_BYTES = 8 * 1024 * 1024;

const encode = (obj) => gzipSync(Buffer.from(JSON.stringify(obj, BufferJSON.replacer)));
const decode = (buf) => JSON.parse(gunzipSync(buf).toString('utf8'), BufferJSON.reviver);

export class OwnershipLostError extends Error {}

export class AuthStore {
  constructor(sid, creds, data) {
    this.sid = sid; // phone number once known, null while pairing
    this.creds = creds;
    this.data = data; // Map<type, Map<id, value>>
    this.dirty = new Set();
    this.claimed = false;
    this.closed = false;
    this.onOwnershipLost = null;
    this.timers = { critical: null, bulk: null };
    this.flushing = Promise.resolve();

    const store = this;
    this.state = {
      creds,
      keys: {
        get(type, ids) {
          const map = store.data.get(type);
          const out = {};
          if (!map) return out;
          for (const id of ids) {
            let v = map.get(id);
            if (v === undefined || v === null) continue;
            if (type === 'app-state-sync-key' && !(v instanceof proto.Message.AppStateSyncKeyData)) {
              v = proto.Message.AppStateSyncKeyData.fromObject(v);
              map.set(id, v);
            }
            out[id] = v;
          }
          return out;
        },
        set(set) {
          for (const type of Object.keys(set)) {
            let map = store.data.get(type);
            if (!map) store.data.set(type, (map = new Map()));
            for (const [id, value] of Object.entries(set[type] || {})) {
              if (value === null || value === undefined) map.delete(id);
              else {
                if (VOLATILE.has(type)) map.delete(id); // refresh LRU order
                map.set(id, value);
              }
            }
            if (VOLATILE.has(type)) {
              while (map.size > VOLATILE_CAP) map.delete(map.keys().next().value);
            } else {
              store.markDirty(type);
            }
          }
        },
        clear() {
          store.data.clear();
        },
      },
    };
  }

  static fresh() {
    return new AuthStore(null, initAuthCreds(), new Map());
  }

  /** Loads a saved session; returns null when nothing usable is stored. */
  static async load(sid) {
    const parts = await db.auth.find({ sid }).toArray();
    const byType = new Map();
    for (const p of parts) {
      if (!byType.has(p.type)) byType.set(p.type, []);
      byType.get(p.type).push(p);
    }
    let creds = null;
    const data = new Map();
    for (const [type, list] of byType) {
      list.sort((a, b) => a.part - b.part);
      const total = list[0]?.total ?? 0;
      if (list.length !== total) {
        log.warn({ sid, type }, 'auth: incomplete parts, skipping type');
        continue;
      }
      try {
        const obj = decode(Buffer.concat(list.map((p) => Buffer.from(p.data.buffer))));
        if (type === CREDS) creds = obj;
        else data.set(type, new Map(Object.entries(obj)));
      } catch (err) {
        log.warn({ sid, type, err: err.message }, 'auth: failed to decode type');
      }
    }
    if (!creds?.me) return null;
    const store = new AuthStore(sid, creds, data);
    store.claimed = true;
    return store;
  }

  static async remove(sid) {
    await db.auth.deleteMany({ sid });
  }

  markCredsDirty() {
    this.markDirty(CREDS);
  }

  markDirty(type) {
    if (this.closed) return;
    this.dirty.add(type);
    if (!this.sid || !this.claimed) return; // not persisted until the device is linked
    if (CRITICAL.has(type)) {
      this.timers.critical ??= setTimeout(() => {
        this.timers.critical = null;
        this.flush({ onlyCritical: true }).catch(() => {});
      }, config.criticalFlushMs);
    } else {
      this.timers.bulk ??= setTimeout(() => {
        this.timers.bulk = null;
        this.flush().catch(() => {});
      }, config.bulkFlushMs + Math.random() * 60_000);
    }
  }

  /** First write after a fresh link: replace whatever was stored for this number. */
  async claim(sid) {
    this.sid = sid;
    await db.auth.deleteMany({ sid });
    this.claimed = true;
    this.dirty = new Set([CREDS, ...this.data.keys()].filter((t) => !VOLATILE.has(t)));
    await this.flush();
  }

  flush({ onlyCritical = false } = {}) {
    // Serialise flushes so parts of one type are never interleaved.
    this.flushing = this.flushing.then(() => this.#flush(onlyCritical)).catch((err) => {
      if (err instanceof OwnershipLostError) {
        this.onOwnershipLost?.();
      } else {
        log.warn({ sid: this.sid, err: err.message }, 'auth: flush failed, will retry');
        setTimeout(() => this.flush().catch(() => {}), 30_000).unref();
      }
    });
    return this.flushing;
  }

  async #flush(onlyCritical) {
    if (!this.sid || !this.claimed || !this.dirty.size) return;
    const types = [...this.dirty].filter((t) => !onlyCritical || CRITICAL.has(t));
    if (!types.length) return;
    for (const t of types) this.dirty.delete(t);

    const ops = [];
    const now = new Date();
    for (const type of types) {
      const obj = type === CREDS ? this.creds : Object.fromEntries(this.data.get(type) || []);
      const buf = encode(obj);
      const total = Math.max(1, Math.ceil(buf.length / PART_BYTES));
      for (let part = 0; part < total; part++) {
        const _id = `${this.sid}|${type}|${part}`;
        ops.push({
          replaceOne: {
            filter: { _id, owner: config.serverId },
            replacement: {
              sid: this.sid, type, part, total, owner: config.serverId, updatedAt: now,
              data: new Binary(buf.subarray(part * PART_BYTES, (part + 1) * PART_BYTES)),
            },
            upsert: true,
          },
        });
      }
      ops.push({ deleteMany: { filter: { sid: this.sid, type, part: { $gte: total }, owner: config.serverId } } });
    }
    try {
      await db.auth.bulkWrite(ops, { ordered: false });
    } catch (err) {
      for (const t of types) this.dirty.add(t);
      // Another server owns these documents now (re-link or adoption).
      if (err?.code === 11000 || err?.writeErrors?.some?.((e) => e.code === 11000)) {
        throw new OwnershipLostError('auth owned by another server');
      }
      throw err;
    }
  }

  async close({ flush = true } = {}) {
    clearTimeout(this.timers.critical);
    clearTimeout(this.timers.bulk);
    this.timers = { critical: null, bulk: null };
    if (flush) await this.flush();
    this.closed = true;
  }
}
