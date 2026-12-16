#!/usr/bin/env node
'use strict';
const fs = require('fs');
const { PinterestScraper } = require('./index');

const HELP = `pinterest-scraper <command> [options]

Commands:
  search <query>     Search pins
  feed               Scrape your home feed (FYP), needs cookie
  pin <id>           Fetch a single pin
  whoami             Verify the cookie

Options:
  -n, --limit <n>        Max pins (default 50)
  -s, --size <size>      orig | 736x | 564x | 474x | 236x (default orig)
  -c, --cookie <str>     Cookie header or _pinterest_sess (or env PINTEREST_COOKIE)
      --cookie-file <f>  File with cookie header, JSON export or cookies.txt
  -d, --download         Download images (videos with --video)
      --video            Prefer video when downloading
  -o, --out <dir>        Download dir (default ./downloads)
      --format <f>       json | csv (default json)
      --save <file>      Write results to a file instead of stdout
      --min-width <px>   Skip smaller images
      --proxy <url>      Needs the "undici" package
  -q, --quiet            No progress logs`;

const csv = (rows) => {
  const cols = ['id', 'title', 'image', 'width', 'height', 'pinUrl', 'link', 'pinner'];
  const esc = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  return [cols.join(','), ...rows.map((r) => cols.map((c) => esc(r[c])).join(','))].join('\n');
};

async function main() {
  const argv = process.argv.slice(2);
  const o = { limit: 50, size: 'orig', out: 'downloads', format: 'json' };
  const pos = [];
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const v = () => argv[++i];
    if (a === '-n' || a === '--limit') o.limit = parseInt(v(), 10);
    else if (a === '-s' || a === '--size') o.size = v();
    else if (a === '-c' || a === '--cookie') o.cookie = v();
    else if (a === '--cookie-file') o.cookieFile = v();
    else if (a === '-d' || a === '--download') o.download = true;
    else if (a === '--video') o.video = true;
    else if (a === '-o' || a === '--out') o.out = v();
    else if (a === '--format') o.format = v();
    else if (a === '--save') o.save = v();
    else if (a === '--min-width') o.minWidth = parseInt(v(), 10);
    else if (a === '--proxy') o.proxy = v();
    else if (a === '-q' || a === '--quiet') o.quiet = true;
    else if (a === '-h' || a === '--help') return console.log(HELP);
    else pos.push(a);
  }
  const [cmd, ...rest] = pos;
  if (!cmd) return console.log(HELP);

  const s = new PinterestScraper({ ...o, verbose: !o.quiet });
  let data;
  if (cmd === 'search') {
    if (!rest.length) throw new Error('search needs a query');
    data = await s.search(rest.join(' '), o.limit, o.size);
  } else if (cmd === 'feed') {
    data = await s.feed(o.limit, o.size);
  } else if (cmd === 'pin') {
    if (!rest[0]) throw new Error('pin needs an id');
    data = [await s.pin(rest[0], o.size)].filter(Boolean);
  } else if (cmd === 'whoami') {
    const me = await s.whoami();
    return console.log(me ? `Logged in as ${me.username}` : 'Not logged in (cookie invalid or missing)');
  } else throw new Error(`unknown command: ${cmd}`);

  if (o.download) {
    const files = await s.download(data, o.out, { video: o.video });
    console.error(`Downloaded ${files.length}/${data.length} to ${o.out}`);
  }
  const text = o.format === 'csv' ? csv(data) : JSON.stringify(data, null, 2);
  if (o.save) fs.writeFileSync(o.save, text);
  else console.log(text);
}

main().catch((e) => {
  console.error('Error:', e.message);
  process.exit(1);
});
