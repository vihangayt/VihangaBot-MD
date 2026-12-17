/** Small LRU + TTL cache that also satisfies Baileys' CacheStore interface. */
export class TTLCache {
  constructor({ max = 1000, ttlMs = 60_000 } = {}) {
    this.max = max;
    this.ttlMs = ttlMs;
    this.map = new Map();
  }

  get(key) {
    const e = this.map.get(key);
    if (!e) return undefined;
    if (e.exp < Date.now()) {
      this.map.delete(key);
      return undefined;
    }
    return e.value;
  }

  set(key, value) {
    this.map.delete(key);
    this.map.set(key, { value, exp: Date.now() + this.ttlMs });
    while (this.map.size > this.max) this.map.delete(this.map.keys().next().value);
    return true;
  }

  del(key) {
    return this.map.delete(key);
  }

  flushAll() {
    this.map.clear();
  }
}

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export function formatUptime(ms) {
  const s = Math.floor(ms / 1000);
  const d = Math.floor(s / 86400);
  const h = Math.floor((s % 86400) / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  return [d && `${d}d`, (d || h) && `${h}h`, `${m}m`, `${sec}s`].filter(Boolean).join(' ');
}

export const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];
