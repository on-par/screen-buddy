import { chmodSync, existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { keyVault, type Crypt } from './vault'

const KEY = 'sk-test-0123456789-a91f'
const flip = (bytes: Buffer): Buffer => Buffer.from(bytes.map(byte => byte ^ 0x5a))
const crypt = (over: Partial<Crypt> = {}): Crypt => ({
  available: async () => true,
  encrypt: async text => flip(Buffer.from(text)),
  decrypt: async bytes => flip(bytes).toString(),
  ...over,
})

let folder: string
let warned: string[]
const file = () => join(folder, 'secrets.json')
const lines = () => warned.join('\n')

beforeEach(() => {
  folder = mkdtempSync(join(tmpdir(), 'vault-'))
  warned = []
  vi.spyOn(console, 'warn').mockImplementation((line: string) => { warned.push(line) })
})
afterEach(() => {
  vi.restoreAllMocks()
  chmodSync(folder, 0o700)
  rmSync(folder, { recursive: true })
})

describe('a saved key', () => {
  it('comes back after a relaunch, with only its ending on show', async () => {
    expect(await keyVault(folder, crypt()).save('claude', KEY)).toBe(true)
    const next = keyVault(folder, crypt())
    expect(next.ending('claude')).toBe('a91f')
    expect(await next.read('claude')).toBe(KEY)
    expect(next.ending('grok')).toBeNull()
    expect(await next.read('grok')).toBeNull()
  })

  it('is on disk only as ciphertext, readable by this user only', async () => {
    writeFileSync(`${file()}.tmp`, 'left by a crash', { mode: 0o644 })
    await keyVault(folder, crypt()).save('claude', KEY)
    expect(statSync(file()).mode & 0o777).toBe(0o600)
    expect(readFileSync(file(), 'utf8')).not.toContain(KEY.slice(0, -4))
    expect(JSON.parse(readFileSync(file(), 'utf8'))).toEqual({
      version: 1,
      keys: { claude: { bytes: flip(Buffer.from(KEY)).toString('base64'), ending: 'a91f' } },
    })
    expect(readdirSync(folder)).toEqual(['secrets.json'])
  })

  it.each([['12345678901', null], ['123456789012', '9012']])('shows an ending only when the key is long enough: %s', async (key, ending) => {
    const vault = keyVault(folder, crypt())
    await vault.save('grok', key)
    expect(vault.ending('grok')).toBe(ending)
    expect(await vault.read('grok')).toBe(key)
  })

  it('does not disturb the other providers', async () => {
    const vault = keyVault(folder, crypt())
    await vault.save('claude', KEY)
    await vault.save('grok', 'xai-000000000000-bbbb')
    vault.forget('grok')
    expect(await keyVault(folder, crypt()).read('claude')).toBe(KEY)
  })
})

describe('when a key cannot be stored safely', () => {
  const broken: [string, Partial<Crypt>][] = [
    ['encryption is unavailable', { available: async () => false }],
    ['the availability check fails', { available: async () => { throw new Error(KEY) } }],
    ['encrypting fails', { encrypt: async () => { throw new Error(KEY) } }],
    ['encrypting leaves the key readable', { encrypt: async text => Buffer.from(`v10${text}`) }],
  ]
  it.each(broken)('%s: nothing is written', async (_why, over) => {
    const vault = keyVault(folder, crypt(over))
    expect(await vault.save('claude', KEY)).toBe(false)
    expect(existsSync(file())).toBe(false)
    expect(await vault.read('claude')).toBeNull()
    expect(lines()).not.toContain(KEY)
  })

  it.each(broken)('%s: the key saved before is kept', async (_why, over) => {
    await keyVault(folder, crypt()).save('claude', KEY)
    const vault = keyVault(folder, crypt(over))
    expect(await vault.save('claude', 'sk-another-key-ffff')).toBe(false)
    expect(vault.ending('claude')).toBe('a91f')
    expect(await vault.read('claude')).toBe(KEY)
    expect(await keyVault(folder, crypt()).read('claude')).toBe(KEY)
  })

  it('a failed write keeps the old key and leaves no temp file', async () => {
    const vault = keyVault(folder, crypt())
    await vault.save('claude', KEY)
    chmodSync(folder, 0o500)
    expect(await vault.save('claude', 'sk-another-key-ffff')).toBe(false)
    chmodSync(folder, 0o700)
    expect(await vault.read('claude')).toBe(KEY)
    expect(readdirSync(folder)).toEqual(['secrets.json'])
  })
})

describe('forget', () => {
  it('removes the key from memory and disk', async () => {
    const vault = keyVault(folder, crypt())
    await vault.save('claude', KEY)
    vault.forget('claude')
    expect(vault.ending('claude')).toBeNull()
    expect(await vault.read('claude')).toBeNull()
    expect(await keyVault(folder, crypt()).read('claude')).toBeNull()
  })

  it('says when the file could not be changed, but has already forgotten the key', async () => {
    const vault = keyVault(folder, crypt())
    await vault.save('claude', KEY)
    chmodSync(folder, 0o500)
    expect(() => vault.forget('claude')).toThrow()
    expect(vault.ending('claude')).toBeNull()
    expect(await vault.read('claude')).toBeNull()
    chmodSync(folder, 0o700)
    vault.forget('claude')
    expect(await keyVault(folder, crypt()).read('claude')).toBeNull()
  })

  it('beats a save that is still encrypting', async () => {
    const gate = Promise.withResolvers<Buffer>()
    const vault = keyVault(folder, crypt({ encrypt: () => gate.promise }))
    const saving = vault.save('claude', KEY)
    vault.forget('claude')
    gate.resolve(flip(Buffer.from(KEY)))
    expect(await saving).toBe(false)
    expect(vault.ending('claude')).toBeNull()
    expect(await keyVault(folder, crypt()).read('claude')).toBeNull()
  })

  it('beats a read that is still decrypting', async () => {
    const gate = Promise.withResolvers<string>()
    const vault = keyVault(folder, crypt({ decrypt: () => gate.promise }))
    await vault.save('claude', KEY)
    const reading = vault.read('claude')
    vault.forget('claude')
    gate.resolve(KEY)
    expect(await reading).toBeNull()
  })
})

describe('a file that is not right', () => {
  it.each([
    ['not JSON', '{'],
    ['another version', '{"version":2,"keys":{}}'],
    ['no keys', '{"version":1}'],
    ['a damaged entry', '{"version":1,"keys":{"claude":{"bytes":5,"ending":"a91f"}}}'],
    ['an ending that says too much', '{"version":1,"keys":{"claude":{"bytes":"AAAA","ending":"9-a91f"}}}'],
    ['an unknown provider', '{"version":1,"keys":{"other":{"bytes":"AAAA","ending":"a91f"}}}'],
  ])('%s: starts empty with one warning, and can be saved to again', async (_why, text) => {
    writeFileSync(file(), text)
    const vault = keyVault(folder, crypt())
    expect(vault.ending('claude')).toBeNull()
    expect(warned).toHaveLength(1)
    expect(lines()).toContain('failed code=')
    expect(await vault.save('claude', KEY)).toBe(true)
    expect(await keyVault(folder, crypt()).read('claude')).toBe(KEY)
  })

  it('is quiet when there is no file yet', () => {
    keyVault(folder, crypt())
    expect(lines()).toBe('')
  })

  it('a key this Mac cannot decrypt reads as none, with one warning', async () => {
    const vault = keyVault(folder, crypt({ decrypt: async () => { throw new Error(KEY) } }))
    await vault.save('claude', KEY)
    expect(await vault.read('claude')).toBeNull()
    expect(warned).toHaveLength(1)
    expect(lines()).not.toContain(KEY)
  })
})
