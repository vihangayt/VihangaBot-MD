# pinterest-scraper

Zero-dependency (Node 18+) Pinterest scraper that logs in with your cookies: search, home feed (FYP), single pins and downloads.

## Get your cookie
Log in at pinterest.com, then DevTools → Application → Cookies. Copy `_pinterest_sess` (and ideally `csrftoken`). Accepted formats: a full `Cookie:` header, just the `_pinterest_sess` value, a JSON export, or a `cookies.txt`.
Never commit it. Pass it via `PINTEREST_COOKIE`, `--cookie-file`, or `--cookie`.

## CLI
```
export PINTEREST_COOKIE='_pinterest_sess=...; csrftoken=...'
node cli.js whoami
node cli.js search "aesthetic wallpaper" -n 100 -d -o ./out
node cli.js feed -n 60 --format csv --save feed.csv
node cli.js pin 123456789 -d
```

## Module
```js
const { PinterestScraper } = require('./index');
const s = new PinterestScraper({ cookieFile: 'cookie.txt' });
const pins = await s.search('cats', 30);
const fyp = await s.feed(30);
await s.download(pins, './out');
```

Uses Pinterest's unofficial web endpoints, which can change. Respect Pinterest's terms and image copyright, and keep request rates low.
