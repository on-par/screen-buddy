import { createHash, randomUUID } from 'node:crypto'
import { mkdir, open, rename, rm, stat, type FileHandle } from 'node:fs/promises'
import { extname, join } from 'node:path'
import { warn } from '../shared/warn'
import { isFile } from './media/media-show'
import { mediaExtensions } from './media/media-scheme'
import { parseSaved, savedText } from './saved'
import type { ShowState } from './show'

// One UTF-8 manifest followed by raw assets in manifest order and a SHA-256 checksum.
// Only generated names are ever written to disk. File data moves in bounded chunks.
export const portableMagic = Buffer.from('ScreenBuddy/1\n')
const maxHeader = 16 * 1024 * 1024
const digestSize = 32
const invalid = () => new Error('Invalid presentation')
const record = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

async function write(file: FileHandle, data: Buffer) {
  for (let offset = 0; offset < data.length;) {
    const { bytesWritten } = await file.write(data, offset, data.length - offset)
    if (!bytesWritten) throw new Error('Short write')
    offset += bytesWritten
  }
}

async function read(file: FileHandle, size: number) {
  const data = Buffer.alloc(size)
  for (let offset = 0; offset < size;) {
    const { bytesRead } = await file.read(data, offset, size - offset)
    if (!bytesRead) throw invalid()
    offset += bytesRead
  }
  return data
}

async function transfer(source: FileHandle, target: FileHandle, size: number, checksum: ReturnType<typeof createHash>, assetHash?: ReturnType<typeof createHash>) {
  while (size > 0) {
    const chunk = await read(source, Math.min(size, 1024 * 1024))
    checksum.update(chunk)
    assetHash?.update(chunk)
    await write(target, chunk)
    size -= chunk.length
  }
}

async function cleanup(path: string) {
  await rm(path, { force: true }).catch((error: unknown) => warn('presentation-cleanup', error))
}

export async function savePresentation(path: string, state: ShowState) {
  const paths = new Map<string, number>()
  const saved: unknown = JSON.parse(savedText(state))
  const document = JSON.stringify(saved, (key, value: unknown) => {
    if (key === 'libraryId') return undefined
    if (!isFile(value)) return value
    const index = paths.get(value.path) ?? paths.size
    paths.set(value.path, index)
    return { ...value, path: '/' + index }
  })
  const assets = []
  for (const source of paths.keys()) {
    const info = await stat(source)
    if (!info.isFile() || !info.size) throw invalid()
    assets.push({ size: info.size, extension: extensionOf(source) })
  }
  const header = Buffer.from(JSON.stringify({ document, assets }))
  if (header.length > maxHeader) throw invalid()
  const length = Buffer.alloc(4)
  length.writeUInt32BE(header.length)
  const temporary = path + '.' + randomUUID() + '.tmp'
  const checksum = createHash('sha256').update(header)
  try {
    const output = await open(temporary, 'wx', 0o600)
    try {
      await write(output, Buffer.concat([portableMagic, length, header]))
      for (const [source, index] of paths) {
        const asset = assets[index]
        if (!asset) throw invalid()
        const input = await open(source, 'r')
        try {
          await transfer(input, output, asset.size, checksum)
        } finally { await input.close() }
      }
      await write(output, checksum.digest())
      await output.sync()
    } finally { await output.close() }
    await rename(temporary, path)
  } finally { await cleanup(temporary) }
}

function extensionOf(path: string) {
  const ext = extname(path).toLowerCase()
  if (!mediaExtensions.includes(ext.slice(1))) throw invalid()
  return ext
}

function parseHeader(header: Buffer) {
  const data: unknown = JSON.parse(header.toString('utf8'))
  if (!record(data) || typeof data.document !== 'string' || !Array.isArray(data.assets)) throw invalid()
  const assets = data.assets.map((asset: unknown) => {
    if (!record(asset) || typeof asset.size !== 'number' || !Number.isSafeInteger(asset.size) || asset.size < 1 ||
        typeof asset.extension !== 'string' || extensionOf('asset' + asset.extension) !== asset.extension) throw invalid()
    return { size: asset.size, extension: asset.extension }
  })
  const document = data.document
  // Never honor a machine-local library ID or an absolute path from a portable file.
  const refs = new Map<string, string>()
  const restore = () => {
    const mapped: unknown = JSON.parse(document, (key, value: unknown) => {
      if (key === 'libraryId') return undefined
      if (!isFile(value)) return value
      const path = refs.get(value.path)
      if (!path) throw invalid()
      return { ...value, path }
    })
    const result = parseSaved(JSON.stringify(mapped))
    if (typeof result === 'string') throw invalid()
    const { service, appStyle } = result
    if (Object.keys(appStyle).length) service.style = { ...appStyle, ...service.style }
    return service
  }
  return { assets, refs, restore }
}

export async function openPresentation(path: string, cache: string) {
  const input = await open(path, 'r')
  const pending = new Map<string, string>()
  try {
    const info = await input.stat()
    if (!info.isFile() || !(await read(input, portableMagic.length)).equals(portableMagic)) throw invalid()
    const length = (await read(input, 4)).readUInt32BE()
    if (length > maxHeader) throw invalid()
    const header = await read(input, length)
    const { assets, refs, restore } = parseHeader(header)
    const total = assets.reduce((sum, asset) => sum + asset.size, 0)
    if (portableMagic.length + 4 + length + total + digestSize !== info.size) throw invalid()
    const checksum = createHash('sha256').update(header)
    if (assets.length) await mkdir(cache, { recursive: true })
    for (const [index, asset] of assets.entries()) {
      const temporary = join(cache, randomUUID() + '.tmp')
      const output = await open(temporary, 'wx', 0o600)
      pending.set(temporary, '')
      try {
        const hash = createHash('sha256')
        await transfer(input, output, asset.size, checksum, hash)
        const target = join(cache, hash.digest('hex') + asset.extension)
        pending.set(temporary, target)
        refs.set('/' + index, target)
      } finally { await output.close() }
    }
    if (!(await read(input, digestSize)).equals(checksum.digest())) throw invalid()
    const service = restore()
    for (const [source, destination] of pending) {
      await rename(source, destination)
      pending.delete(source)
    }
    return service
  } finally {
    await input.close()
    for (const source of pending.keys()) await cleanup(source)
  }
}
