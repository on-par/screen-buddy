// API keys at rest (spec 11.3): encrypted by the system keychain into secrets.json, or not saved at all.
import { readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { isProvider, type ProviderId } from '../../shared/assistant'
import { warn } from '../../shared/warn'

/** Electron's safeStorage (async API), as a port. */
export interface Crypt {
  available(): Promise<boolean>
  encrypt(text: string): Promise<Buffer>
  decrypt(bytes: Buffer): Promise<string>
}

interface Entry {
  /** Ciphertext, base64. */
  bytes: string
  /** Last four characters of the key; null when the key is so short that four would say too much. */
  ending: string | null
}
type Entries = Partial<Record<ProviderId, Entry>>

const VERSION = 1
const SHORTEST_WITH_ENDING = 12

const problem = (code: string): Error => Object.assign(new Error(code), { code })
const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null
const isEntry = (value: unknown): value is Entry =>
  isRecord(value) && typeof value['bytes'] === 'string' &&
  (value['ending'] === null || (typeof value['ending'] === 'string' && value['ending'].length === 4))

function parse(text: string): Entries {
  const data: unknown = JSON.parse(text)
  if (!isRecord(data) || data['version'] !== VERSION || !isRecord(data['keys'])) throw problem('BAD_FILE')
  const entries: Entries = {}
  for (const [provider, entry] of Object.entries(data['keys'])) {
    if (!isProvider(provider) || !isEntry(entry)) throw problem('BAD_FILE')
    entries[provider] = { bytes: entry.bytes, ending: entry.ending }
  }
  return entries
}

function load(path: string): Entries {
  try {
    return parse(readFileSync(path, 'utf8'))
  } catch (error) {
    if (!(isRecord(error) && error['code'] === 'ENOENT')) warn('assistant-keys-read', error)
    return {}
  }
}

function store(path: string, keys: Entries): void {
  const temp = `${path}.tmp`
  // A temp file left by a crash may have looser permissions, and `mode` only counts for a new file.
  rmSync(temp, { force: true })
  try {
    writeFileSync(temp, JSON.stringify({ version: VERSION, keys }), { mode: 0o600, flag: 'wx' })
    renameSync(temp, path)
  } catch (error) {
    rmSync(temp, { force: true })
    throw error
  }
}

async function encrypted(crypt: Crypt, key: string): Promise<Entry> {
  if (!(await crypt.available())) throw problem('NO_ENCRYPTION')
  const bytes = await crypt.encrypt(key)
  if (bytes.includes(key)) throw problem('NOT_ENCRYPTED')
  return { bytes: bytes.toString('base64'), ending: key.length < SHORTEST_WITH_ENDING ? null : key.slice(-4) }
}

export function keyVault(folder: string, crypt: Crypt) {
  const path = join(folder, 'secrets.json')
  let entries = load(path)
  // The latest save or forget of each provider: an older save still encrypting must not win.
  const latest: Partial<Record<ProviderId, symbol>> = {}

  return {
    has: (provider: ProviderId): boolean => entries[provider] !== undefined,

    ending: (provider: ProviderId): string | null => entries[provider]?.ending ?? null,

    /** False: the key was not saved, and the one saved before (if any) still is. */
    async save(provider: ProviderId, key: string): Promise<boolean> {
      const turn = Symbol(provider)
      latest[provider] = turn
      try {
        const entry = await encrypted(crypt, key)
        if (latest[provider] !== turn) return false
        const next = { ...entries, [provider]: entry }
        store(path, next)
        entries = next
        return true
      } catch (error) {
        warn(`assistant-key-save-${provider}`, error)
        return false
      }
    },

    async read(provider: ProviderId): Promise<string | null> {
      const entry = entries[provider]
      if (!entry) return null
      try {
        const key = await crypt.decrypt(Buffer.from(entry.bytes, 'base64'))
        // Forgotten or replaced while decrypting.
        return entries[provider] === entry ? key : null
      } catch (error) {
        warn(`assistant-key-read-${provider}`, error)
        return null
      }
    },

    /** Forgets in memory first. Throws when the file could not be changed: the key may then still be on disk. */
    forget(provider: ProviderId): void {
      delete latest[provider]
      const { [provider]: _forgotten, ...rest } = entries
      entries = rest
      store(path, entries)
    },
  }
}
