'use strict';
const fs = require('fs');
const path = require('path');
const { Readable } = require('stream');
const { pipeline } = require('stream/promises');

const BASE = 'https://www.pinterest.com';
const UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const rand = (a, b) => a + Math.random() * (b - a);

/** Parse a cookie header, a bare _pinterest_sess value, a JSON export or a Netscape cookies.txt. */
function parseCookies(input) {
  const jar = new Map();
  let s = String(input || '').trim();
  if (!s) return jar;
  if (s[0] === '[' || s[0] === '{') {
    const j = JSON.parse(s);
    for (const c of Array.isArray(j) ? j : j.cookies || []) if (c.name) jar.set(c.name, c.value);
    return jar;
  }
  if (s.includes('\t')) {
    for (const line of s.split(/\r?\n/)) {
      const f = line.replace(/^#HttpOnly_/, '').split('\t');
      if (f.length >= 7 && !line.startsWith('#')) jar.set(f[5], f[6].trim());
    }
    if (jar.size) return jar;
  }
  s = s.replace(/^cookie:\s*/i, '').replace(/^["']|["']$/g, '');
  if (!/^[\w.-]+=/.test(s) || !s.includes('=')) {
    jar.set('_pinterest_sess', s);
    return jar;
  }
  for (const part of s.split(';')) {
    const i = part.indexOf('=');
    if (i > 0) jar.set(part.slice(0, i).trim(), part.slice(i + 1).trim());
  }
  return jar;
}

function parsePin(p, size = 'orig') {
  const imgs = p && p.images;
  if (!p || !p.id || !imgs || typeof imgs !== 'object') return null;
  const pick =
    imgs[size] ||
    imgs.orig ||
    imgs['736x'] ||
    Object.values(imgs).sort((a, b) => (b.width || 0) - (a.width || 0))[0];
  if (!pick || !pick.url) return null;
  const video =
    p.videos && p.videos.video_list
      ? Object.values(p.videos.video_list).sort((a, b) => (b.width || 0) - (a.width || 0))[0]
      : null;
  return {
    id: String(p.id),
    title: p.title || p.grid_title || '',
    description: p.description || '',
    pinUrl: `${BASE}/pin/${p.id}/`,
    link: p.link || null,
    image: pick.url,
    width: pick.width || null,
    height: pick.height || null,
    sizes: Object.fromEntries(Object.entries(imgs).map(([k, v]) => [k, v.url])),
    video: video ? video.url : null,
    color: p.dominant_color || null,
    pinner: p.pinner ? p.pinner.username : null,
    promoted: !!p.is_promoted,
  };
}

class PinterestScraper {
  /**
   * @param {object} o
   * @param {string} [o.cookie] cookie header / _pinterest_sess / JSON / cookies.txt content
   * @param {string} [o.cookieFile] path to a file with any of the above
   * @param {[number,number]} [o.delay] ms range between pages
   * @param {string} [o.proxy] needs the optional `undici` package
   */
  constructor({ cookie, cookieFile, delay = [800, 1800], timeout = 30000, minWidth = 0, proxy, verbose = false, skipAds = true, baseUrl = BASE } = {}) {
    this.base = baseUrl;
    this.skipAds = skipAds;
    this.delay = delay;
    this.timeout = timeout;
    this.minWidth = minWidth;
    this.verbose = verbose;
    this.cookies = parseCookies(
      cookie || (cookieFile && fs.readFileSync(cookieFile, 'utf8')) || process.env.PINTEREST_COOKIE
    );
    this.dispatcher = undefined;
    if (proxy) {
      try {
        this.dispatcher = new (require('undici').ProxyAgent)(proxy);
      } catch {
        throw new Error('proxy needs the "undici" package: npm i undici');
      }
    }
  }

  log(...a) {
    if (this.verbose) console.error(...a);
  }
  get loggedIn() {
    return this.cookies.has('_pinterest_sess');
  }
  _cookieHeader() {
    return [...this.cookies].map(([k, v]) => `${k}=${v}`).join('; ');
  }

  _store(res) {
    const list = typeof res.headers.getSetCookie === 'function' ? res.headers.getSetCookie() : [];
    for (const c of list) {
      const pair = c.split(';')[0];
      const i = pair.indexOf('=');
      if (i <= 0) continue;
      const name = pair.slice(0, i).trim();
      const value = pair.slice(i + 1).trim();
      if (!value || /max-age=0/i.test(c)) {
        if (name === '_pinterest_sess') this.log('warning: session cookie rejected (expired?)');
        this.cookies.delete(name);
      } else this.cookies.set(name, value);
    }
  }

  async _fetch(url, headers = {}, retries = 4) {
    for (let a = 0; a < retries; a++) {
      try {
        const h = { 'User-Agent': UA, 'Accept-Language': 'en-US,en;q=0.9', ...headers };
        const ck = this._cookieHeader();
        if (ck && url.startsWith(this.base)) h.Cookie = ck;
        const opts = { headers: h, signal: AbortSignal.timeout(this.timeout) };
        if (this.dispatcher) opts.dispatcher = this.dispatcher;
        const res = await fetch(url, opts);
        this._store(res);
        if (res.status === 429 || res.status >= 500) {
          this.log(`HTTP ${res.status}, retrying`);
          await sleep(2 ** a * 1000 + Math.random() * 1000);
          continue;
        }
        return res;
      } catch (e) {
        this.log(`network error: ${e.message}`);
        await sleep(2 ** a * 1000);
      }
    }
    throw new Error(`request failed: ${url}`);
  }

  async _resource(name, options, sourceUrl) {
    const params = new URLSearchParams({
      source_url: sourceUrl,
      data: JSON.stringify({ options, context: {} }),
      _: String(Date.now()),
    });
    const headers = {
      Accept: 'application/json, text/javascript, */*, q=0.01',
      'X-Requested-With': 'XMLHttpRequest',
      'X-Pinterest-AppState': 'active',
      'X-Pinterest-PWS-Handler': 'www/search/[scope].js',
      Referer: this.base + sourceUrl,
    };
    const csrf = this.cookies.get('csrftoken');
    if (csrf) headers['X-CSRFToken'] = csrf;
    const res = await this._fetch(`${this.base}/resource/${name}/get/?${params}`, headers);
    if (res.status === 401 || res.status === 403)
      throw new Error(`Pinterest refused the request (${res.status}); cookie invalid or blocked`);
    if (res.status !== 200) throw new Error(`${name} failed (${res.status})`);
    return (await res.json()).resource_response || {};
  }

  async _paginate(name, buildOptions, sourceUrl, limit, size) {
    // Warm up once to pick up csrftoken / session cookies.
    await this._fetch(this.base + sourceUrl, { Accept: 'text/html' });
    const out = [];
    const seen = new Set();
    let bookmark = null;
    let stalls = 0;
    while (out.length < limit) {
      const resp = await this._resource(name, buildOptions(bookmark), sourceUrl);
      const raws = resp.data && Array.isArray(resp.data.results) ? resp.data.results : Array.isArray(resp.data) ? resp.data : [];
      const before = seen.size;
      for (const raw of raws) {
        const rec = parsePin(raw, size);
        if (rec && this.skipAds && rec.promoted) continue;
        if (rec && !seen.has(rec.id)) {
          seen.add(rec.id);
          if (!this.minWidth || !rec.width || rec.width >= this.minWidth) out.push(rec);
        }
      }
      this.log(`collected ${Math.min(out.length, limit)}/${limit}`);
      bookmark = resp.bookmark;
      if (!bookmark || bookmark === '-end-') break;
      stalls = seen.size === before ? stalls + 1 : 0;
      if (stalls >= 3) break;
      await sleep(rand(...this.delay));
    }
    return out.slice(0, limit);
  }

  /** Search pins. */
  search(query, limit = 50, size = 'orig') {
    const src = `/search/pins/?q=${encodeURIComponent(query)}&rs=typed`;
    return this._paginate(
      'BaseSearchResource',
      (b) => ({
        query,
        scope: 'pins',
        rs: 'typed',
        page_size: 25,
        bookmarks: b ? [b] : [],
        no_fetch_context_on_resource: false,
      }),
      src,
      limit,
      size
    );
  }

  /** Scrape the logged-in home feed ("For You"). Requires a valid cookie. */
  feed(limit = 50, size = 'orig') {
    if (!this.loggedIn) return Promise.reject(new Error('feed() needs a logged-in cookie (_pinterest_sess)'));
    return this._paginate(
      'UserHomefeedResource',
      (b) => ({
        field_set_key: 'hf_grid',
        in_nux: false,
        prependPartner: false,
        prependUserNews: false,
        static_feed: false,
        bookmarks: b ? [b] : [],
      }),
      '/',
      limit,
      size
    );
  }

  /** Fetch one pin by id. */
  async pin(id, size = 'orig') {
    try {
      const resp = await this._resource('PinResource', { id: String(id), field_set_key: 'detailed' }, `/pin/${id}/`);
      return parsePin(resp.data, size);
    } catch (e) {
      if (/\(404\)/.test(e.message))
        throw new Error('pin not found (anonymous sessions get opaque ids that cannot be looked up; use a logged-in cookie)');
      throw e;
    }
  }

  /** Returns the logged-in user, or null if the cookie is not valid. */
  async whoami() {
    if (!this.loggedIn) return null;
    const res = await this._fetch(this.base + '/', { Accept: 'text/html' });
    const html = await res.text();
    const m = html.match(/"username":"([^"]+)"/);
    return m && m[1] !== 'unknown' && this.cookies.get('_auth') !== '0' ? { username: m[1] } : null;
  }

  /** Download records into `dir` (images, or videos with {video:true}). Returns saved paths. */
  async download(records, dir = 'downloads', { concurrency = 4, video = false } = {}) {
    fs.mkdirSync(dir, { recursive: true });
    const saved = [];
    let i = 0;
    const worker = async () => {
      while (i < records.length) {
        const r = records[i++];
        const url = video && r.video ? r.video : r.image;
        const ext = (path.extname(new URL(url).pathname) || '.jpg').slice(0, 6);
        const file = path.join(dir, `${r.id}${ext}`);
        try {
          if (fs.existsSync(file)) {
            saved.push(file);
            continue;
          }
          const res = await this._fetch(url, { Referer: this.base + '/' }, 3);
          if (!res.ok) throw new Error(`HTTP ${res.status}`);
          await pipeline(Readable.fromWeb(res.body), fs.createWriteStream(file));
          saved.push(file);
          this.log(`saved ${file}`);
        } catch (e) {
          this.log(`download failed ${r.id}: ${e.message}`);
        }
      }
    };
    await Promise.all(Array.from({ length: Math.max(1, concurrency) }, worker));
    return saved;
  }
}

module.exports = { PinterestScraper, parseCookies, parsePin };
