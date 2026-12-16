# megadl-scrape

Look up metadata and stream downloads for individual public MEGA file links. MEGA encrypts shared-file metadata, so this package uses the MEGA client API rather than scraping HTML.

## Install

```sh
npm install megadl-scrape
```

## Usage

```js
const { getMegaInfo, downloadMegaFile } = require('megadl-scrape')

async function main() {
  const url = 'https://mega.nz/file/FILE_ID#FILE_KEY'
  const info = await getMegaInfo(url)
  console.log(info.name, info.size) // size is in bytes

  const result = await downloadMegaFile(url, './downloads', {
    onProgress: ({ bytesLoaded, bytesTotal }) => {
      console.log(`${bytesLoaded}/${bytesTotal}`)
    }
  })
  console.log(result.path)
}

main().catch(console.error)
```

`getMegaInfo(url)` returns `{ name, size }`. `downloadMegaFile(url, directory, options)` streams the file to disk and returns `{ name, size, path }`. Existing files are never overwritten. Only individual public file links are supported; folder and account-only links are not.

## Donations and contact

WhatsApp: [+94 76 289 8541](https://wa.me/94762898541)  
Website: [vihangayt.com](https://vihangayt.com)
