/* API client: talks to the pool of backend servers. */
(function () {
  const CFG = window.VMD_CONFIG || { servers: [] };
  const servers = (CFG.servers || []).map((s) => ({ ...s, url: s.url.replace(/\/+$/, '') }));
  const TOKEN_KEY = 'vmd_token';

  async function request(base, path, { method = 'GET', body, token, timeout = 20000 } = {}) {
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), timeout);
    try {
      const res = await fetch(base + '/api' + path, {
        method,
        headers: {
          ...(body ? { 'Content-Type': 'application/json' } : {}),
          ...(token ? { Authorization: 'Bearer ' + token } : {}),
        },
        body: body ? JSON.stringify(body) : undefined,
        signal: ctrl.signal,
      });
      let data = {};
      try { data = await res.json(); } catch {}
      if (!res.ok || data.ok === false) {
        const err = new Error(data.error || 'Request failed (' + res.status + ')');
        err.status = res.status;
        throw err;
      }
      return data;
    } catch (e) {
      if (e.name === 'AbortError') { const err = new Error('Server took too long to respond.'); err.status = 0; throw err; }
      if (e.status === undefined) { const err = new Error('Could not reach the server. Check your connection.'); err.status = 0; throw err; }
      throw e;
    } finally {
      clearTimeout(t);
    }
  }

  let healthCache = null;
  async function health(force) {
    if (!force && healthCache && Date.now() - healthCache.at < 15000) return healthCache.list;
    const list = await Promise.all(servers.map(async (s) => {
      try { return { ...s, ...(await request(s.url, '/health', { timeout: 6000 })), up: true }; }
      catch { return { ...s, up: false }; }
    }));
    healthCache = { at: Date.now(), list };
    return list;
  }

  /** Servers with free slots, least loaded first. */
  async function candidates() {
    const list = (await health(true)).filter((s) => s.up && s.available > 0);
    return list.sort((a, b) => b.available / b.capacity - a.available / a.capacity);
  }

  /** Any reachable server (they all share the same database). */
  async function anyServer(preferId) {
    const pref = servers.find((s) => s.id === preferId);
    const list = await health();
    const up = list.filter((s) => s.up);
    if (pref && up.some((s) => s.id === pref.id)) return pref.url;
    if (up.length) return up[Math.floor(Math.random() * up.length)].url;
    // Cached result may be stale; try once more.
    const fresh = (await health(true)).filter((s) => s.up);
    if (!fresh.length) throw new Error('All servers are offline right now. Please try again shortly.');
    return fresh[0].url;
  }

  async function withAny(fn, preferId) {
    const url = await anyServer(preferId);
    try { return await fn(url); }
    catch (e) {
      if (e.status !== 0) throw e;
      healthCache = null;
      return fn(await anyServer());
    }
  }

  const VMD = {
    servers,
    health,
    getToken: () => localStorage.getItem(TOKEN_KEY),
    setToken: (t) => (t ? localStorage.setItem(TOKEN_KEY, t) : localStorage.removeItem(TOKEN_KEY)),

    /** Start linking on the least-busy server; falls through to the next one if it is full. */
    async startLink(mode, payload) {
      const list = await candidates();
      if (!list.length) throw new Error('All servers are full or offline right now. Please try again later.');
      let lastErr;
      for (const s of list) {
        try {
          const data = await request(s.url, mode === 'qr' ? '/qr' : '/pair', { method: 'POST', body: payload, timeout: 40000 });
          return { ...data, base: s.url };
        } catch (e) {
          lastErr = e;
          if (e.status !== 503 && e.status !== 0) throw e; // real error (bad number etc.)
        }
      }
      throw lastErr;
    },
    linkStatus: (base, id) => request(base, '/pair/' + encodeURIComponent(id), { timeout: 10000 }),
    cancelLink: (base, id) => request(base, '/pair/' + encodeURIComponent(id), { method: 'DELETE', timeout: 5000 }).catch(() => {}),

    login: (number, password) => withAny((u) => request(u, '/login', { method: 'POST', body: { number, password } })),
    forgot: (number) => withAny((u) => request(u, '/forgot', { method: 'POST', body: { number } })),
    me: (serverId) => withAny((u) => request(u, '/me', { token: VMD.getToken() }), serverId),
    saveSettings: (settings, serverId) => withAny((u) => request(u, '/settings', { method: 'PUT', body: { settings }, token: VMD.getToken() }), serverId),
    changePassword: (current, next) => withAny((u) => request(u, '/password', { method: 'POST', body: { current, next }, token: VMD.getToken() })),
    botAction: (action, serverId) => withAny((u) => request(u, '/bot/' + action, { method: 'POST', token: VMD.getToken() }), serverId),
  };

  window.VMD = VMD;
})();
