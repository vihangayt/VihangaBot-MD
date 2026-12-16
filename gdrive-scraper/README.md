# gdrive-scraper

Get the info and the content of **public Google Drive files** from a share url, and download them. Built on axios and cheerio, no API key or login needed.

- File name, mimetype, size and a direct download url
- File content as a `Buffer`, as a stream, or saved to disk
- Handles the "Google Drive can't scan this file for viruses" page of large files
- Clear errors for private files, missing files and exceeded download quota
- CommonJS, ESM and TypeScript friendly

## Install

```bash
npm install gdrive-scraper
```

Needs Node.js 20.18.1 or newer.

## Usage

Both examples are complete files you can copy and run with `node`.

### CommonJS (`require`)

`await` only works inside an `async` function here, so the calls are wrapped in one.

```js
const fs = require('fs')
const { gdrive, gdriveInfo, gdriveDl, gdriveStream } = require('gdrive-scraper')

const url = 'https://drive.google.com/file/d/FILE_ID/view?usp=sharing'

async function main() {
  // info + file data
  const file = await gdrive(url)
  console.log(file.fileName, file.mimetype, file.sizeText)
  console.log(file.data) // <Buffer ...>

  // info only, nothing is downloaded
  const info = await gdriveInfo(url)
  console.log(info)

  // save to a folder (keeps the original name) or to a full file path
  const saved = await gdriveDl(url, './downloads/')
  console.log(saved.path)

  // stream, best for big files
  const { stream, fileName } = await gdriveStream(url)
  stream.pipe(fs.createWriteStream(fileName))
}

main().catch((e) => console.error(e.message))
```

### ES modules (`import`)

Save the file as `.mjs`, or set `"type": "module"` in your `package.json`. Do not mix `require()` with top-level `await`, Node rejects that with `ERR_AMBIGUOUS_MODULE_SYNTAX`.

```js
import fs from 'fs'
import gdrive, { gdriveInfo, gdriveDl, gdriveStream } from 'gdrive-scraper'

const url = 'https://drive.google.com/file/d/FILE_ID/view?usp=sharing'

const file = await gdrive(url)
console.log(file.fileName, file.mimetype, file.sizeText, file.data)

const info = await gdriveInfo(url)

const saved = await gdriveDl(url, './downloads/')
console.log(saved.path)

const { stream, fileName } = await gdriveStream(url)
stream.pipe(fs.createWriteStream(fileName))
```

### Result

```js
{
  id: 'FILE_ID',
  fileName: 'y_train.npy',
  mimetype: 'application/octet-stream',
  size: 16128,              // bytes
  sizeText: '15.75 KB',
  downloadUrl: 'https://drive.usercontent.google.com/download?id=FILE_ID&export=download',
  viewUrl: 'https://drive.google.com/file/d/FILE_ID/view',
  data: <Buffer ...>        // gdrive() only
  // path: '/abs/path/y_train.npy'   gdriveDl() only
  // stream: Readable                gdriveStream() only
}
```

## API

| Function | Returns |
| --- | --- |
| `gdrive(url, { maxSize? })` | info + `data` (Buffer). `maxSize` (bytes) rejects bigger files before loading them into memory. |
| `gdriveInfo(url)` | info only |
| `gdriveDl(url, dest = '.')` | info + `path`. `dest` is a folder (existing, or ending with `/`) or a full file path. |
| `gdriveStream(url)` | info + `stream` (Readable). Consume or `destroy()` the stream. |
| `getFileId(url)` | the file id of a Drive url |

`url` can be any of these, or a bare file id:

```
https://drive.google.com/file/d/FILE_ID/view?usp=sharing
https://drive.google.com/open?id=FILE_ID
https://drive.google.com/uc?id=FILE_ID&export=download
```

All functions reject with an `Error` whose `message` says what went wrong, e.g. `File not found`, `File is private, share it as "Anyone with the link"`, or Google's own quota message.

## CLI

```bash
npx gdrive-scraper <url>               # print the info
npx gdrive-scraper <url> ./downloads/  # download
```

## Limits

- Only files shared as "Anyone with the link" work.
- Folders and Google Docs/Sheets/Slides are not supported.
- `gdrive()` keeps the whole file in memory, use `gdriveDl()` or `gdriveStream()` for big files.
- This scrapes Google Drive pages, so it can break if Google changes them.

## Contact and donations

- Website: [vihangayt.com](https://vihangayt.com)
- WhatsApp: [+94 76 289 8541](https://wa.me/94762898541) for donations, questions or anything else
- GitHub: [vihangafr](https://github.com/vihangafr)

## License

MIT © [vihangayt](https://vihangayt.com)
