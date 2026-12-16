const axios = require('axios')
const cheerio = require('cheerio')
const fs = require('fs')
const path = require('path')
const { pipeline } = require('stream')
const { promisify } = require('util')

const pipe = promisify(pipeline)
const DOWNLOAD_URL = 'https://drive.usercontent.google.com/download'
const headers = {
'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36'
}

const getFileId = (url) => {
url = String(url).trim()
if (/\/folders\//.test(url)) throw new Error('Google Drive folders are not supported, give a file link')
const match = url.match(/\/d\/([\w-]{10,})/) || url.match(/[?&]id=([\w-]{10,})/) || url.match(/^([\w-]{10,})$/)
if (!match) throw new Error('Invalid Google Drive url')
return match[1]
}

const formatSize = (bytes) => {
if (!bytes && bytes !== 0) return null
const units = ['B', 'KB', 'MB', 'GB', 'TB']
let i = 0
while (bytes >= 1024 && i < units.length - 1) {
bytes /= 1024
i++
}
return `${i ? bytes.toFixed(2) : bytes} ${units[i]}`
}

const parseFileName = (disposition = '') => {
const utf = disposition.match(/filename\*=UTF-8''([^;]+)/i)
if (utf) {
try {
return decodeURIComponent(utf[1])
} catch (e) {}
}
const plain = disposition.match(/filename="?([^";]+)"?/i)
return plain ? plain[1] : null
}

const readBody = (stream) => new Promise((resolve, reject) => {
const chunks = []
stream.on('data', (chunk) => chunks.push(chunk))
stream.on('end', () => resolve(Buffer.concat(chunks).toString()))
stream.on('error', reject)
})

const request = (params) => axios.get(DOWNLOAD_URL, { params, headers, responseType: 'stream', validateStatus: () => true })

const isHtml = (res) => /text\/html/i.test(res.headers['content-type'] || '') && !res.headers['content-disposition']

// Opens the file as a stream. Files Google can't virus scan answer with a
// html warning page first, its hidden form holds the params of the real download.
const openFile = async (id) => {
let params = { id, export: 'download' }
let res = await request(params)
let page = {}
if (isHtml(res)) {
const finalUrl = (res.request && res.request.res && res.request.res.responseUrl) || ''
const $ = cheerio.load(await readBody(res.data))
const form = $('form#download-form')
if (!form.length) {
if (res.status === 404) throw new Error('File not found')
if (/accounts\.google\.com/.test(finalUrl)) throw new Error('File is private, share it as "Anyone with the link"')
throw new Error($('p.uc-error-subcaption').text().trim() || $('title').text().trim() || `Google Drive error ${res.status}`)
}
params = {}
form.find('input[type="hidden"]').each((i, el) => {
params[$(el).attr('name')] = $(el).attr('value')
})
page.fileName = $('span.uc-name-size a').text().trim() || null
res = await request(params)
if (isHtml(res)) {
const $$ = cheerio.load(await readBody(res.data))
throw new Error($$('p.uc-error-subcaption').text().trim() || $$('title').text().trim() || `Google Drive error ${res.status}`)
}
}
if (res.status !== 200) {
res.data.destroy()
throw new Error(`Google Drive error ${res.status}`)
}
const size = parseInt(res.headers['content-length']) || null
const info = {
id,
fileName: parseFileName(res.headers['content-disposition']) || page.fileName || id,
mimetype: res.headers['content-type'] || null,
size,
sizeText: formatSize(size),
downloadUrl: `${DOWNLOAD_URL}?${new URLSearchParams(params)}`,
viewUrl: `https://drive.google.com/file/d/${id}/view`
}
return { info, stream: res.data }
}

/**
 * Get info of a public google drive file
 * @param {String} url google drive file url or file id
 * @returns {Promise<{id, fileName, mimetype, size, sizeText, downloadUrl, viewUrl}>}
 */
const gdriveInfo = async (url) => {
const { info, stream } = await openFile(getFileId(url))
stream.destroy()
return info
}

/**
 * Download a public google drive file
 * @param {String} url google drive file url or file id
 * @param {String} dest folder to save in, or a full file path
 * @returns {Promise<Object>} file info with the saved `path`
 */
const gdriveDl = async (url, dest = '.') => {
const { info, stream } = await openFile(getFileId(url))
const isDir = fs.existsSync(dest) ? fs.statSync(dest).isDirectory() : /[\\/]$/.test(dest)
// basename so a crafted file name can't escape the folder
const file = isDir ? path.join(dest, path.basename(info.fileName)) : dest
try {
fs.mkdirSync(path.dirname(file), { recursive: true })
await pipe(stream, fs.createWriteStream(file))
} catch (e) {
stream.destroy()
fs.unlink(file, () => {})
throw e
}
return { ...info, path: path.resolve(file) }
}

module.exports = { gdriveInfo, gdriveDl, getFileId }

// node lib/gdrive.js <url> [folder or file path]  -> without a path only the info is shown
if (require.main === module) {
const [url, dest] = process.argv.slice(2)
if (!url) {
console.log('Usage: node lib/gdrive.js <google drive url> [folder or file path]')
process.exit(1)
}
;(dest ? gdriveDl(url, dest) : gdriveInfo(url)).then(console.log).catch((e) => {
console.error(e.message)
process.exit(1)
})
}
