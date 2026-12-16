'use strict'

const { test } = require('node:test')
const assert = require('node:assert')
const fs = require('fs')
const os = require('os')
const path = require('path')
const gdrive = require('..')
const { gdriveInfo, gdriveDl, gdriveStream, getFileId, formatSize } = gdrive

// small public file, network tests are skipped with GDRIVE_OFFLINE=1
const URL = 'https://drive.google.com/open?id=1hv24Ufiio9rBeSqgnNoM3dr5sVGwOmBy'
const skip = !!process.env.GDRIVE_OFFLINE

test('getFileId', () => {
  const id = '1hv24Ufiio9rBeSqgnNoM3dr5sVGwOmBy'
  assert.equal(getFileId(`https://drive.google.com/file/d/${id}/view?usp=sharing`), id)
  assert.equal(getFileId(`https://drive.google.com/open?id=${id}`), id)
  assert.equal(getFileId(`https://drive.google.com/uc?export=download&id=${id}`), id)
  assert.equal(getFileId(id), id)
  assert.throws(() => getFileId('https://example.com/x'), /Invalid/)
  assert.throws(() => getFileId('https://drive.google.com/drive/folders/1abcDEFghijkLMNop'), /folders/)
})

test('formatSize', () => {
  assert.equal(formatSize(512), '512 B')
  assert.equal(formatSize(16128), '15.75 KB')
  assert.equal(formatSize(null), null)
})

test('gdriveInfo', { skip }, async () => {
  const info = await gdriveInfo(URL)
  assert.equal(info.fileName, 'y_train.npy')
  assert.equal(info.size, 16128)
  assert.equal(info.data, undefined)
})

test('gdrive returns the file data', { skip }, async () => {
  const file = await gdrive(URL)
  assert.ok(Buffer.isBuffer(file.data))
  assert.equal(file.data.length, 16128)
  assert.equal(file.size, 16128)
  await assert.rejects(gdrive(URL, { maxSize: 100 }), /too large/)
})

test('gdriveStream', { skip }, async () => {
  const { stream } = await gdriveStream(URL)
  let length = 0
  for await (const chunk of stream) length += chunk.length
  assert.equal(length, 16128)
})

test('gdriveDl', { skip }, async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gdrive-'))
  const file = await gdriveDl(URL, dir)
  assert.equal(file.path, path.join(dir, 'y_train.npy'))
  assert.equal(fs.statSync(file.path).size, 16128)
  fs.rmSync(dir, { recursive: true })
})

test('missing file', { skip }, async () => {
  await assert.rejects(gdriveInfo('https://drive.google.com/uc?id=AAAAinvalid000'), /not found/)
})
