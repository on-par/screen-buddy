import { createHash, createPrivateKey, createPublicKey, X509Certificate } from 'node:crypto'
import { mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { connect, createServer } from 'node:tls'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Crypt } from '../assistant/vault'
import { controlIdentity, shortFingerprint } from './identity'

const HERE = '127.0.0.1'
const DAY = 24 * 60 * 60 * 1000
const flip = (bytes: Buffer): Buffer => Buffer.from(bytes.map((byte) => byte ^ 0x5a))
const crypt = (over: Partial<Crypt> = {}): Crypt => ({
  available: async () => true, encrypt: async (text) => flip(Buffer.from(text)), decrypt: async (bytes) => flip(bytes).toString(), ...over,
})

let folder: string
let warned: string[]
const file = () => join(folder, 'control-identity.json')
const open = (address = HERE, now = Date.now) => controlIdentity(folder, crypt(), now).open(address)

beforeEach(() => {
  folder = mkdtempSync(join(tmpdir(), 'identity-'))
  warned = []
  vi.spyOn(console, 'warn').mockImplementation((line: string) => { warned.push(line) })
})
afterEach(() => {
  vi.restoreAllMocks()
  rmSync(folder, { recursive: true })
})

describe('this Mac’s identity', () => {
  it('is made once and is the same after a restart', async () => {
    const first = await open()
    expect(await open()).toEqual(first)
    expect(warned).toEqual([])
  })

  it('serves TLS with the key whose fingerprint devices pin', async () => {
    const { cert, key, fingerprint } = await open()
    const server = createServer({ cert, key })
    await new Promise<void>((resolve) => { server.listen(0, HERE, resolve) })
    const address = server.address()
    const port = typeof address === 'object' && address ? address.port : 0
    const served = await new Promise<Buffer>((resolve, reject) => {
      const socket = connect({ host: HERE, port, ca: cert }, () => {
        resolve(socket.getPeerCertificate().raw)
        socket.destroy()
      }).on('error', reject)
    })
    server.close()
    const spki = new X509Certificate(served).publicKey.export({ type: 'spki', format: 'der' })
    expect(fingerprint).toBe(createHash('sha256').update(spki).digest('hex'))
    expect(createPublicKey(createPrivateKey(key)).export({ type: 'spki', format: 'der' })).toEqual(spki)
  })

  it('keeps the private key encrypted, in a file only this user can read', async () => {
    const { key } = await open()
    const kept = readFileSync(file(), 'utf8')
    expect(kept).not.toContain('PRIVATE KEY')
    expect(kept).toContain(flip(Buffer.from(key)).toString('base64'))
    expect(statSync(file()).mode & 0o777).toBe(0o600)
    expect(readdirSync(folder)).toEqual(['control-identity.json'])
  })

  it('has a new certificate for a new address, and before the old one runs out, but the same key', async () => {
    const first = await open()
    const moved = await open('10.0.0.7')
    expect(new X509Certificate(moved.cert).checkIP('10.0.0.7')).toBe('10.0.0.7')
    expect(moved).toEqual({ ...first, cert: moved.cert })
    expect(await open('10.0.0.7')).toEqual(moved)

    const ends = Date.parse(new X509Certificate(moved.cert).validTo)
    expect((await open('10.0.0.7', () => ends - 30 * DAY)).cert).toBe(moved.cert)
    const renewed = await open('10.0.0.7', () => ends - 30 * DAY + 1)
    expect(renewed.cert).not.toBe(moved.cert)
    expect(renewed.fingerprint).toBe(first.fingerprint)
  })

  it('is one identity when two ask at the same time', async () => {
    const identity = controlIdentity(folder, crypt())
    const [a, b] = await Promise.all([identity.open(HERE), identity.open(HERE)])
    expect(a).toEqual(b)
  })

  it('is new after a reset, with every device unpaired', async () => {
    const identity = controlIdentity(folder, crypt())
    const first = await identity.open(HERE)
    let paired = 3
    const reset = await identity.reset(HERE, { revokeAll: () => { paired = 0 } })
    expect(paired).toBe(0)
    for (const field of ['id', 'key', 'cert', 'fingerprint'] as const) expect(reset[field], field).not.toBe(first[field])
    expect(statSync(file()).mode & 0o777).toBe(0o600)
    expect(await open()).toEqual(reset)
  })

  it('stays, with every device paired, when a reset can’t make a new one', async () => {
    const first = await open()
    const revokeAll = vi.fn()
    const failing = [crypt({ available: async () => false }), crypt({ encrypt: async () => { throw Object.assign(new Error('x'), { code: 'KEYCHAIN' }) } })]
    for (const bad of failing) await expect(controlIdentity(folder, bad).reset(HERE, { revokeAll })).rejects.toThrow()
    expect(revokeAll).not.toHaveBeenCalled()
    expect(warned).toEqual(['NO_ENCRYPTION', 'KEYCHAIN'].map((code) => `[screen-buddy] control-identity-reset failed code=${code}`))
    expect(await open()).toEqual(first)
  })

  it('stays when the devices could not be unpaired', async () => {
    const first = await open()
    await expect(controlIdentity(folder, crypt()).reset(HERE, { revokeAll: () => { throw new Error('full') } })).rejects.toThrow('full')
    expect(await open()).toEqual(first)
  })

  it('is never replaced by itself when it can’t be read; a reset does that', async () => {
    const first = await open()
    const kept = { version: 1, id: first.id, key: flip(Buffer.from(first.key)).toString('base64'), cert: first.cert }
    writeFileSync(file(), JSON.stringify(kept))
    expect(await open()).toEqual(first)
    const bad = Object.entries({ version: 2, id: 1, key: null, cert: 4 }).map(([field, value]) => JSON.stringify({ ...kept, [field]: value }))
    for (const text of ['{', 'null', ...bad]) {
      const code = text === '{' ? 'SyntaxError' : 'BAD_FILE'
      warned = []
      writeFileSync(file(), text)
      await expect(open()).rejects.toThrow()
      expect(warned).toEqual([`[screen-buddy] control-identity-open failed code=${code}`])
      expect(readFileSync(file(), 'utf8')).toBe(text)
    }
    const identity = controlIdentity(folder, crypt())
    await expect(identity.open(HERE)).rejects.toThrow()
    await identity.reset(HERE, { revokeAll: () => undefined })
    expect((await identity.open(HERE)).id).not.toBe(first.id)
  })

  it('is not made without a keychain to encrypt the key', async () => {
    await expect(controlIdentity(folder, crypt({ available: async () => false })).open(HERE)).rejects.toThrow('NO_ENCRYPTION')
    expect(readdirSync(folder)).toEqual([])
    expect(warned).toEqual(['[screen-buddy] control-identity-open failed code=NO_ENCRYPTION'])
  })
})

it('shows 24 digits in groups of four to compare by eye', () => {
  expect(shortFingerprint('0123456789abcdef'.repeat(4))).toBe('0123 4567 89AB CDEF 0123 4567')
})
