const fs = require('fs')
const path = require('path')
const { promisify } = require('util')
const { pipeline: streamPipeline } = require('stream')
const { File } = require('megajs')

const pipeline = promisify(streamPipeline)
const DEFAULT_MAX_BUFFER_BYTES = 25 * 1024 * 1024

function createMegaFile(url) {
  if (typeof url !== 'string') throw new TypeError('A MEGA file URL is required')

  let parsed
  try {
    parsed = new URL(url)
  } catch {
    throw new TypeError('Invalid MEGA file URL')
  }

  const validHost = ['mega.nz', 'mega.co.nz'].includes(parsed.hostname.toLowerCase())
  const currentLink = /^\/file\/[^/]+\/?$/.test(parsed.pathname) && parsed.hash.length > 1
  const legacyLink = parsed.pathname === '/' && /^#![^!]+![^!]+$/.test(parsed.hash)

  if (parsed.protocol !== 'https:' || !validHost || (!currentLink && !legacyLink)) {
    throw new TypeError('Expected a public MEGA file link')
  }

  return File.fromURL(parsed.href)
}

function safeFileName(name) {
  const cleaned = path.basename(name)
    .replace(/[<>:"/\\|?*\u0000-\u001f]/g, '_')
    .replace(/[. ]+$/g, '')
  return cleaned || 'mega-download'
}

async function getMegaInfo(url) {
  const file = createMegaFile(url)
  await file.loadAttributes()
  return describeFile(file)
}

function describeFile(file) {
  const extension = path.extname(file.name).slice(1).toLowerCase()
  return {
    name: file.name,
    size: file.size,
    sizeFormatted: formatBytes(file.size),
    extension
  }
}

function formatBytes(size) {
  if (!Number.isFinite(size) || size < 0) return null
  if (size === 0) return '0 B'
  const units = ['B', 'KB', 'MB', 'GB', 'TB']
  const unit = Math.min(Math.floor(Math.log(size) / Math.log(1024)), units.length - 1)
  const value = size / 1024 ** unit
  return `${Number(value.toFixed(2))} ${units[unit]}`
}

async function getMegaFile(url, options = {}) {
  const maxBytes = options.maxBytes === undefined ? DEFAULT_MAX_BUFFER_BYTES : options.maxBytes
  if (!Number.isSafeInteger(maxBytes) || maxBytes < 0) {
    throw new TypeError('maxBytes must be a non-negative safe integer')
  }

  const file = createMegaFile(url)
  await file.loadAttributes()
  if (file.size > maxBytes) {
    throw new RangeError(`File is ${formatBytes(file.size)}; maxBytes is ${formatBytes(maxBytes)}`)
  }

  const chunks = []
  let bytesLoaded = 0
  const stream = file.download()
  if (typeof options.onProgress === 'function') stream.on('progress', options.onProgress)

  for await (const chunk of stream) {
    bytesLoaded += chunk.length
    if (bytesLoaded > maxBytes) {
      stream.destroy()
      throw new RangeError(`Downloaded data exceeded maxBytes (${formatBytes(maxBytes)})`)
    }
    chunks.push(chunk)
  }

  return {
    ...describeFile(file),
    data: Buffer.concat(chunks, bytesLoaded).toString('base64'),
    dataEncoding: 'base64'
  }
}

async function downloadMegaFile(url, outputDirectory = process.cwd(), options = {}) {
  const file = createMegaFile(url)
  await file.loadAttributes()

  const name = safeFileName(file.name)
  await fs.promises.mkdir(outputDirectory, { recursive: true })
  const destination = path.join(outputDirectory, name)
  const stream = file.download()

  if (typeof options.onProgress === 'function') {
    stream.on('progress', options.onProgress)
  }

  const fileHandle = await fs.promises.open(destination, 'wx')
  try {
    await pipeline(stream, fs.createWriteStream(destination, {
      fd: fileHandle.fd,
      autoClose: false
    }))
  } catch (error) {
    await fileHandle.close().catch(() => {})
    await fs.promises.unlink(destination).catch(() => {})
    throw error
  }
  await fileHandle.close()

  return { name, size: file.size, path: destination }
}

module.exports = { getMegaInfo, getMegaFile, downloadMegaFile }
