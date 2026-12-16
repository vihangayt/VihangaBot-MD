'use strict';
const test = require('node:test');
const assert = require('node:assert');
const http = require('node:http');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { PinterestScraper, parseCookies } = require('..');

const pin = (id) => ({ id, title: `t${id}`, images: { orig: { url: `BASE/img/${id}.jpg`, width: 800, height: 600 } }, pinner: { username: 'u' } });

function server() {
  const seen = [];
  const srv = http.createServer((req, res) => {
    const u = new URL(req.url, 'http://x');
    seen.push({ path: u.pathname, cookie: req.headers.cookie, csrf: req.headers['x-csrftoken'] });
    const base = `http://127.0.0.1:${srv.address().port}`;
    if (u.pathname.startsWith('/img/')) return res.end('IMG');
    if (!u.pathname.startsWith('/resource/')) {
      res.setHeader('Set-Cookie', 'csrftoken=tok; Path=/');
      return res.end('<html></html>');
    }
    const opts = JSON.parse(u.searchParams.get('data')).options;
    const page = opts.bookmarks[0] ? 2 : 1;
    const ids = page === 1 ? ['1', '2', '2'] : ['3'];
    const results = ids.map(pin);
    res.setHeader('Content-Type', 'application/json');
    res.end(JSON.stringify({ resource_response: { data: { results }, bookmark: page === 1 ? 'bm' : '-end-' } }).replaceAll('BASE', base));
  });
  return new Promise((r) => srv.listen(0, '127.0.0.1', () => r({ srv, seen, base: `http://127.0.0.1:${srv.address().port}` })));
}

test('parseCookies handles all formats', () => {
  assert.equal(parseCookies('abc').get('_pinterest_sess'), 'abc');
  assert.equal(parseCookies('Cookie: a=1; b=2').get('b'), '2');
  assert.equal(parseCookies('[{"name":"x","value":"y"}]').get('x'), 'y');
  assert.equal(parseCookies('.pinterest.com\tTRUE\t/\tTRUE\t0\t_pinterest_sess\tv1').get('_pinterest_sess'), 'v1');
});

test('search paginates, dedupes and sends cookies', async () => {
  const { srv, seen, base } = await server();
  const s = new PinterestScraper({ baseUrl: base, cookie: '_pinterest_sess=abc', delay: [0, 0] });
  const r = await s.search('cats', 10);
  assert.deepEqual(r.map((p) => p.id), ['1', '2', '3']);
  assert.ok(seen.some((x) => x.cookie && x.cookie.includes('_pinterest_sess=abc')));
  assert.ok(seen.some((x) => x.csrf === 'tok'));
  srv.close();
});

test('feed needs a cookie and downloads work', async () => {
  const { srv, base } = await server();
  await assert.rejects(new PinterestScraper({ baseUrl: base, cookie: '' }).feed(5), /logged-in/);
  const s = new PinterestScraper({ baseUrl: base, cookie: 'abc', delay: [0, 0] });
  const r = await s.feed(2);
  assert.equal(r.length, 2);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pin-'));
  const files = await s.download(r, dir);
  assert.equal(files.length, 2);
  assert.equal(fs.readFileSync(files[0], 'utf8'), 'IMG');
  srv.close();
});
