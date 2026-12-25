// The devices paired with this Mac (ADR-012), in control.json. A token is given out once; only its hash is kept.
import { randomBytes, randomUUID, timingSafeEqual } from 'node:crypto'
import { readFileSync, renameSync } from 'node:fs'
import { join } from 'node:path'
import { isTokenScope, TOKEN_SCOPES, type TokenScope } from '../../shared/control-api'
import { warn } from '../../shared/warn'
import { isRecord } from '../assistant/records'
import { writePrivate } from '../private-file'
import { LIMITS } from './limits'
import { sha256 } from './secret'

export interface PairedDevice {
  id: string
  name: string
  /** Such as "iPad Air", when the device said. */
  model?: string
  scopes: TokenScope[]
  pairedAt: number
  lastSeen: number
}
interface Kept extends PairedDevice {
  /** SHA-256 of the token, in hex. */
  tokenHash: string
}

/** What a new device may do unless the operator chose otherwise. `edit` is only ever turned on by them. */
export const DEFAULT_SCOPES: readonly TokenScope[] = ['read', 'live']

const VERSION = 1
/** `lastSeen` is written at most this often: a device asks for something many times a second. */
const SEEN_EVERY = 60_000

const isKept = (value: unknown): value is Kept =>
  isRecord(value) && typeof value['id'] === 'string' && typeof value['name'] === 'string' &&
  (value['model'] === undefined || typeof value['model'] === 'string') &&
  Array.isArray(value['scopes']) && value['scopes'].every(isTokenScope) &&
  typeof value['pairedAt'] === 'number' && typeof value['lastSeen'] === 'number' &&
  typeof value['tokenHash'] === 'string' && /^[0-9a-f]{64}$/.test(value['tokenHash'])

function load(path: string): Kept[] {
  try {
    const data: unknown = JSON.parse(readFileSync(path, 'utf8'))
    if (isRecord(data) && data['version'] === VERSION && Array.isArray(data['clients']) && data['clients'].every(isKept)) return data['clients']
    warn('control-clients-read', Object.assign(new Error(), { code: 'BAD_FILE' }))
  } catch (error) {
    // Before the first device pairs there is no file.
    if (isRecord(error) && error['code'] === 'ENOENT') return []
    warn('control-clients-read', error)
  }
  // Kept beside it, as the library is (saved.ts): the next pairing would write over devices a newer version may still read.
  try {
    renameSync(path, `${path}.bad`)
  } catch (error) {
    warn('control-clients-set-aside', error)
  }
  return []
}

/** `scopes` in their usual order, each once, always with `read`. */
const tidy = (scopes: readonly TokenScope[]): TokenScope[] => TOKEN_SCOPES.filter((scope) => scope === 'read' || scopes.includes(scope))

function shown(kept: Kept): PairedDevice {
  const { tokenHash: _, ...device } = kept
  return device
}

export type Clients = ReturnType<typeof pairedClients>

/**
 * Changes throw when the file could not be written. What a device lost is gone at once all the same, until a restart.
 * What it would have gained, it does not get.
 */
export function pairedClients(folder: string, now: () => number = Date.now) {
  const path = join(folder, 'control.json')
  let clients = load(path)
  let written = now()

  const save = (next: Kept[]): void => {
    writePrivate(path, JSON.stringify({ version: VERSION, clients: next }, null, 2))
    written = now()
  }

  return {
    list: (): PairedDevice[] => clients.map(shown),

    /** Pairs a device. The token is in the answer and nowhere else. Null when there are too many devices. */
    add({ name, model, scopes = DEFAULT_SCOPES }: { name: string; model?: string; scopes?: readonly TokenScope[] }): { device: PairedDevice; token: string } | null {
      if (clients.length >= LIMITS.devices) return null
      const token = randomBytes(32).toString('base64url')
      const kept: Kept = {
        id: randomUUID(), name: name.trim(), ...(model !== undefined && { model }), scopes: tidy(scopes),
        pairedAt: now(), lastSeen: now(), tokenHash: sha256(token).toString('hex'),
      }
      const next = [...clients, kept]
      save(next)
      clients = next
      return { device: shown(kept), token }
    },

    /** The device this token belongs to, with what it may do now, or null. */
    authenticate(token: string): PairedDevice | null {
      const hash = sha256(token)
      // Every device is compared, so the time taken says nothing about which one matched.
      const [found] = clients.filter((client) => timingSafeEqual(Buffer.from(client.tokenHash, 'hex'), hash))
      if (!found) return null
      const seen = { ...found, lastSeen: now() }
      clients = clients.map((client) => (client === found ? seen : client))
      if (now() - written >= SEEN_EVERY) {
        written = now()
        try {
          save(clients)
        } catch (error) {
          // The device may still carry on: only the date in the file is old.
          warn('control-clients-seen', error)
        }
      }
      return shown(seen)
    },

    /** False when there is no such device. */
    setScopes(id: string, scopes: readonly TokenScope[]): boolean {
      if (!clients.some((client) => client.id === id)) return false
      const given = (allowed: readonly TokenScope[]) => clients.map((client) => (client.id === id ? { ...client, scopes: tidy(allowed) } : client))
      const next = given(scopes)
      clients = given(scopes.filter((scope) => clients.some((client) => client.id === id && client.scopes.includes(scope))))
      save(next)
      clients = next
      return true
    },

    /** False when there is no such device. */
    revoke(id: string): boolean {
      if (!clients.some((client) => client.id === id)) return false
      clients = clients.filter((client) => client.id !== id)
      save(clients)
      return true
    },

    revokeAll(): void {
      clients = []
      save(clients)
    },
  }
}
