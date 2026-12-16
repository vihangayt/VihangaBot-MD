# pinterest-cookie-scraper

Zero-dependency Pinterest scraper for Node.js 18+. Log in with your browser cookies, then **search pins**, scrape your **home feed (FYP)**, look up pins and **download** images or videos. Use it from the command line or as a module.

## Install

```bash
npm install pinterest-cookie-scraper      # as a library
npx pinterest-cookie-scraper --help       # or run the CLI directly
```

## Get your cookie

1. Log in at [pinterest.com](https://www.pinterest.com).
2. Open DevTools → Application → Cookies → `https://www.pinterest.com`.
3. Copy the `_pinterest_sess` value (and `csrftoken` if you can).

Accepted formats: a full `Cookie:` header, a bare `_pinterest_sess` value, a JSON cookie export, or a Netscape `cookies.txt`.

Provide it with `PINTEREST_COOKIE`, `--cookie-file <file>` or `--cookie <value>`. Never commit it.

## CLI

```bash
export PINTEREST_COOKIE='_pinterest_sess=...; csrftoken=...'

pinterest-scraper whoami
pinterest-scraper search "aesthetic wallpaper" -n 100 -d -o ./out
pinterest-scraper feed -n 60 --format csv --save feed.csv
pinterest-scraper pin <pin-id> -d
```

| Option | Description |
| --- | --- |
| `-n, --limit <n>` | Max pins (default 50) |
| `-s, --size <size>` | `orig`, `736x`, `564x`, `474x`, `236x` (default `orig`) |
| `-c, --cookie <str>` | Cookie string |
| `--cookie-file <file>` | Cookie file |
| `-d, --download` | Download images (`--video` prefers video) |
| `-o, --out <dir>` | Download folder (default `./downloads`) |
| `--format <json\|csv>` | Output format (default `json`) |
| `--save <file>` | Write output to a file |
| `--min-width <px>` | Skip smaller images |
| `--proxy <url>` | HTTP proxy (requires `npm i undici`) |
| `-q, --quiet` | No progress logs |

## Module

**CommonJS** (`.js` files, default):

```js
const { PinterestScraper } = require('pinterest-cookie-scraper');

(async () => {
  // Pass the cookie directly (bare _pinterest_sess value or a full cookie string)...
  const s = new PinterestScraper({ cookie: '_pinterest_sess=...; csrftoken=...' });
  // ...or load it from a file: new PinterestScraper({ cookieFile: 'cookie.txt' })
  // ...or set the PINTEREST_COOKIE environment variable and pass nothing.

  const pins = await s.search('cats', 30);   // search
  const fyp  = await s.feed(30);             // home feed, needs login
  await s.download(pins, './out');           // save images
  console.log(await s.whoami());             // { username, name } or null
})();
```

**ES modules** (`.mjs` files, or `"type": "module"` in your package.json; top-level `await` works here):

```js
import { PinterestScraper } from 'pinterest-cookie-scraper';

const s = new PinterestScraper({ cookie: '_pinterest_sess=...' });
console.log(await s.search('cats', 10));
```

Each pin record: `id`, `title`, `description`, `pinUrl`, `link`, `image`, `width`, `height`, `sizes`, `video`, `color`, `pinner`.

## Notes

- Search works without a cookie, but `feed` needs a logged-in cookie. Without one, pin IDs are opaque and `pin <id>` lookups won't resolve.
- Uses Pinterest's unofficial web endpoints, which can change without notice. The search flow was verified live; feed and pin lookups follow the same request format but need a real session to confirm.
- Requests are throttled with retries and backoff. Keep volumes low, respect Pinterest's terms and image copyright.

## Contact & support

- WhatsApp (donations / anything else): [+94 76 289 8541](https://wa.me/94762898541)
- Website: [vihangayt.com](https://vihangayt.com)
- GitHub: [vihangafr](https://github.com/vihangafr)

## License

MIT
