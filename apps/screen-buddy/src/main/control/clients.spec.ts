import { chmodSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { pairedClients } from './clients'

let folder: string
let time: number
let warned: string[]
const now = () => time
const file = () => join(folder, 'control.json')
const onDisk = () => readFileSync(file(), 'utf8')
const open = () => pairedClients(folder, now)

/** Pairs a device that must fit. */
function pair(clients: ReturnType<typeof open>, name = 'Booth iPad', scopes?: ('read' | 'live' | 'edit')[]) {
  const added = clients.add({ name, ...(scopes && { scopes }) })
  if (!added) throw new Error('No room')
  return added
}

beforeEach(() => {
  folder = mkdtempSync(join(tmpdir(), 'clients-'))
  time = 5_000_000
  warned = []
  vi.spyOn(console, 'warn').mockImplementation((line: string) => { warned.push(line) })
})
afterEach(() => {
  vi.restoreAllMocks()
  chmodSync(folder, 0o700)
  rmSync(folder, { recursive: true })
})

describe('a paired device', () => {
  it('is known by its token, also after a restart', () => {
    const { device, token } = pair(open())
    expect(device).toEqual({ id: device.id, name: 'Booth iPad', scopes: ['read', 'live'], pairedAt: time, lastSeen: time })
    expect(Buffer.from(token, 'base64url')).toHaveLength(32)
    const next = open()
    expect(next.list()).toEqual([device])
    expect(next.authenticate(token)).toEqual(device)
    expect(warned).toEqual([])
  })

  it('keeps its model, and gets editing only when the operator gave it', () => {
    const clients = open()
    const added = clients.add({ name: ' iPad ', model: 'iPad Air', scopes: ['edit', 'edit'] })
    expect(added?.device).toMatchObject({ name: 'iPad', model: 'iPad Air', scopes: ['read', 'edit'] })
    expect(open().list()).toEqual(clients.list())
  })

  it('has its token nowhere on disk or in the list: only the hash, for this user only', () => {
    const clients = open()
    const { token } = pair(clients)
    expect(onDisk()).not.toContain(token)
    expect(onDisk()).toContain(createHash('sha256').update(token).digest('hex'))
    expect(JSON.stringify(clients.list())).not.toContain('tokenHash')
    expect(statSync(file()).mode & 0o777).toBe(0o600)
    expect(readdirSync(folder)).toEqual(['control.json'])
  })

  it('is not mistaken for another: a wrong, cut or empty token is nobody', () => {
    const clients = open()
    const [a, b] = [pair(clients, 'A'), pair(clients, 'B')]
    expect(a.token).not.toBe(b.token)
    expect(clients.authenticate(b.token)?.name).toBe('B')
    for (const wrong of ['', a.token.slice(1), `${a.token}x`, 'é', createHash('sha256').update(a.token).digest('hex')]) expect(clients.authenticate(wrong)).toBeNull()
  })

  it('says when it was last seen, written at most once a minute', () => {
    const clients = open()
    const { token } = pair(clients)
    const before = onDisk()
    time += 59_999
    expect(clients.authenticate(token)?.lastSeen).toBe(time)
    expect(clients.list()[0]?.lastSeen).toBe(time)
    expect(onDisk()).toBe(before)
    time += 1
    clients.authenticate(token)
    expect(open().list()[0]?.lastSeen).toBe(time)
  })

  it('carries on when that date can’t be written, with one warning a minute', () => {
    const clients = open()
    const { token } = pair(clients)
    chmodSync(folder, 0o500)
    time += 60_000
    expect(clients.authenticate(token)).not.toBeNull()
    expect(clients.authenticate(token)).not.toBeNull()
    expect(warned).toEqual(['[screen-buddy] control-clients-seen failed code=EACCES'])
  })
})

describe('the operator', () => {
  it('changes what a device may do from its next request on, and it always can read', () => {
    const clients = open()
    const { device, token } = pair(clients)
    const other = pair(clients, 'Other')
    expect(clients.setScopes(device.id, ['edit', 'live'])).toBe(true)
    expect(clients.authenticate(token)?.scopes).toEqual(['read', 'live', 'edit'])
    expect(clients.setScopes(device.id, [])).toBe(true)
    expect(clients.authenticate(token)?.scopes).toEqual(['read'])
    expect(open().list().map(({ scopes }) => scopes)).toEqual([['read'], other.device.scopes])
    expect(clients.setScopes('nobody', ['edit'])).toBe(false)
  })

  it('does not give access that could not be saved, but takes it away at once', () => {
    const clients = open()
    const { device, token } = pair(clients)
    const other = pair(clients, 'Other', ['read', 'edit'])
    chmodSync(folder, 0o500)
    expect(() => clients.setScopes(device.id, ['read', 'edit'])).toThrow('EACCES')
    expect(clients.authenticate(token)?.scopes).toEqual(['read'])
    expect(clients.authenticate(other.token)?.scopes).toEqual(['read', 'edit'])
  })

  it('removes one device, or all of them, for good', () => {
    const clients = open()
    const [a, b] = [pair(clients, 'A'), pair(clients, 'B')]
    expect(clients.revoke(a.device.id)).toBe(true)
    expect(clients.revoke(a.device.id)).toBe(false)
    expect(clients.authenticate(a.token)).toBeNull()
    expect(clients.authenticate(b.token)).not.toBeNull()
    expect(open().authenticate(a.token)).toBeNull()
    clients.revokeAll()
    expect(clients.authenticate(b.token)).toBeNull()
    expect(open().list()).toEqual([])
  })

  it('pairs at most 32 devices', () => {
    const clients = open()
    for (let i = 0; i < 32; i++) pair(clients)
    expect(clients.add({ name: 'One more' })).toBeNull()
    expect(clients.list()).toHaveLength(32)
  })

  it('hears when a change could not be saved: a new device is not paired, a removed one is out', () => {
    const clients = open()
    const { device, token } = pair(clients)
    chmodSync(folder, 0o500)
    expect(() => clients.add({ name: 'New' })).toThrow('EACCES')
    expect(clients.list()).toHaveLength(1)
    expect(() => clients.revoke(device.id)).toThrow('EACCES')
    expect(clients.authenticate(token)).toBeNull()
  })
})

describe('a file that does not check out', () => {
  it('is kept beside the new one, so the next pairing does not write over it', () => {
    pair(open())
    const newer = onDisk().replace('"live"', '"a later scope"')
    writeFileSync(file(), newer)
    pair(open(), 'New')
    expect(open().list().map(({ name }) => name)).toEqual(['New'])
    expect(readFileSync(`${file()}.bad`, 'utf8')).toBe(newer)
  })

  it('says so when it can’t be set aside', () => {
    writeFileSync(file(), '{')
    chmodSync(folder, 0o500)
    expect(open().list()).toEqual([])
    expect(warned).toEqual(['[screen-buddy] control-clients-read failed code=SyntaxError', '[screen-buddy] control-clients-set-aside failed code=EACCES'])
  })

  it('pairs nobody, and says so without its content', () => {
    const { device, token } = pair(open())
    const client = { ...device, tokenHash: createHash('sha256').update(token).digest('hex') }
    const good = { version: 1, clients: [client] }
    writeFileSync(file(), JSON.stringify(good))
    expect(open().authenticate(token)).toEqual(device)
    const bad = [
      { ...good, version: 2 }, { version: 1 }, null, { version: 1, clients: [null] },
      ...Object.entries({ id: 1, name: null, model: 3, scopes: ['admin'], pairedAt: 'x', lastSeen: null, tokenHash: 'abc' })
        .map(([field, value]) => ({ version: 1, clients: [{ ...client, [field]: value }] })),
      { version: 1, clients: [{ ...client, scopes: 'read' }] },
    ]
    for (const data of bad) {
      warned = []
      writeFileSync(file(), JSON.stringify(data))
      expect(open().authenticate(token), JSON.stringify(data)).toBeNull()
      expect(warned).toEqual(['[screen-buddy] control-clients-read failed code=BAD_FILE'])
    }
    warned = []
    writeFileSync(file(), '{')
    expect(open().list()).toEqual([])
    expect(warned).toEqual(['[screen-buddy] control-clients-read failed code=SyntaxError'])
  })
})
