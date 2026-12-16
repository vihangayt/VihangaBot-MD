#!/usr/bin/env node
'use strict'

const { gdriveInfo, gdriveDl } = require('..')

const [url, dest] = process.argv.slice(2)
if (!url || url === '-h' || url === '--help') {
  console.log('Usage: gdrive-scraper <google drive url> [folder or file path]\n\nWithout a path only the file info is printed.')
  process.exit(url ? 0 : 1)
}

;(dest ? gdriveDl(url, dest) : gdriveInfo(url))
  .then((res) => console.log(JSON.stringify(res, null, 2)))
  .catch((e) => {
    console.error(e.message)
    process.exit(1)
  })
