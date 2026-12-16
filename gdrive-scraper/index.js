'use strict'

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
  stream.on('end', () => resolve(Buffer.concat(chunks)))
  stream.on('error', reject)
})

const request = (params) => axios.get(DOWNLOAD_URL, {
  params,
  headers,
  responseType: 'stream',
  maxContentLength: Infinity,
  validateStatus: () => true
})

const isHtml = (res) => /text\/html/i.test(res.headers['content-type'] || '') && !res.headers['content-disposition']

const pageError = ($, status) => new Error(
  $('p.uc-error-subcaption').text().trim() || $('title').text().trim() || `Google Drive error ${status}`
)

// Files Google can't virus scan answer with a html warning page first,
// its hidden form holds the params of the real download.
const gdriveStream = async (url) => {
  const id = getFileId(url)
  let params = { id, export: 'download' }
  let res = await request(params)
  let pageName = null
  if (isHtml(res)) {
    const finalUrl = (res.request && res.request.res && res.request.res.responseUrl) || ''
    const $ = cheerio.load((await readBody(res.data)).toString())
    const form = $('form#download-form')
    if (!form.length) {
      if (res.status === 404) throw new Error('File not found')
      if (/accounts\.google\.com/.test(finalUrl)) throw new Error('File is private, share it as "Anyone with the link"')
      throw pageError($, res.status)
    }
    params = {}
    form.find('input[type="hidden"]').each((i, el) => {
      params[$(el).attr('name')] = $(el).attr('value')
    })
    pageName = $('span.uc-name-size a').text().trim() || null
    res = await request(params)
    if (isHtml(res)) throw pageError(cheerio.load((await readBody(res.data)).toString()), res.status)
  }
  if (res.status !== 200) {
    res.data.destroy()
    throw new Error(`Google Drive error ${res.status}`)
  }
  const size = parseInt(res.headers['content-length']) || null
  return {
    id,
    fileName: parseFileName(res.headers['content-disposition']) || pageName || id,
    mimetype: res.headers['content-type'] || null,
    size,
    sizeText: formatSize(size),
    downloadUrl: `${DOWNLOAD_URL}?${new URLSearchParams(params)}`,
    viewUrl: `https://drive.google.com/file/d/${id}/view`,
    stream: res.data
  }
}

const gdriveInfo = async (url) => {
  const { stream, ...info } = await gdriveStream(url)
  stream.destroy()
  return info
}

const gdrive = async (url, options = {}) => {
  const { stream, ...info } = await gdriveStream(url)
  const { maxSize } = options
  if (maxSize && info.size > maxSize) {
    stream.destroy()
    throw new Error(`File is too large (${info.sizeText}), limit is ${formatSize(maxSize)}`)
  }
  const data = await readBody(stream)
  return { ...info, size: data.length, sizeText: formatSize(data.length), data }
}

const gdriveDl = async (url, dest = '.') => {
  const { stream, ...info } = await gdriveStream(url)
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

module.exports = gdrive
// assigned one by one so ESM `import { gdriveInfo }` can detect the names
module.exports.default = gdrive
module.exports.gdrive = gdrive
module.exports.gdriveInfo = gdriveInfo
module.exports.gdriveDl = gdriveDl
module.exports.gdriveStream = gdriveStream
module.exports.getFileId = getFileId
module.exports.formatSize = formatSize
