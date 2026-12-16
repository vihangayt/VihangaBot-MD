const fs = require('fs')
const path = require('path')
const { promisify } = require('util')
const { pipeline: streamPipeline } = require('stream')
const { File } = require('megajs')

const pipeline = promisify(streamPipeline)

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
  return { name: file.name, size: file.size }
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

module.exports = { getMegaInfo, downloadMegaFile }
