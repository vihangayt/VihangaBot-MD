# megadl-scrape

Look up metadata and stream downloads for individual public MEGA file links. MEGA encrypts shared-file metadata, so this package uses the MEGA client API rather than scraping HTML.

## Install

```sh
npm install megadl-scrape
```

## Usage

```js
const { getMegaInfo, getMegaFile, downloadMegaFile } = require('megadl-scrape')

async function main() {
  const url = 'https://mega.nz/file/FILE_ID#FILE_KEY'
  const info = await getMegaInfo(url)
  console.log(JSON.stringify(info, null, 2))

  // Returns Base64 data; bounded to 25 MiB by default to avoid excess memory use.
  const file = await getMegaFile(url)
  console.log(file.name, file.sizeFormatted, file.dataEncoding)

  const result = await downloadMegaFile(url, './downloads', {
    onProgress: ({ bytesLoaded, bytesTotal }) => {
      console.log(`${bytesLoaded}/${bytesTotal}`)
    }
  })
  console.log(result.path)
}

main().catch(console.error)
```

`getMegaInfo(url)` returns JSON metadata: `{ name, size, sizeFormatted, extension }` (where `size` is bytes). `getMegaFile(url, options)` adds `data` (Base64) and `dataEncoding: "base64"`; it buffers at most 25 MiB by default. Raise the limit explicitly with `{ maxBytes: 100 * 1024 * 1024 }` only when the file fits available memory. For larger files, use `downloadMegaFile(url, directory, options)`, which streams to disk and returns `{ name, size, sizeFormatted, extension, path }`. Existing files are never overwritten. Only individual public file links are supported; folder and account-only links are not. The original share URL is intentionally not returned because its fragment contains the decryption key.

## Donations and contact

WhatsApp: [+94 76 289 8541](https://wa.me/94762898541)  
Website: [vihangayt.com](https://vihangayt.com)
