// Who this Mac is to its paired devices (ADR-012): an id, and one private key they pin. The certificate is made from that
// key and kept too. A new address or a renewal changes the certificate, never the key, so pairings outlast both.
import { createHash, randomUUID, X509Certificate } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { warn } from '../../shared/warn'
import { isRecord } from '../assistant/records'
import type { Crypt } from '../assistant/vault'
import { certificateFor } from '../mcp-lan'
import { writePrivate } from '../private-file'
import type { Clients } from './clients'

export interface Identity {
  /** The host id in Bonjour, `hello` and the QR code. */
  id: string
  /** PEM. */
  cert: string
  key: string
  /** SHA-256 of the public key (SPKI, DER), as 64 hex digits: what a device pins. */
  fingerprint: string
}
interface Kept {
  id: string
  /** The private key, encrypted by the keychain, in base64. */
  key: string
  cert: string
}

const VERSION = 1
const DAYS = 397
const RENEW_BEFORE = 30 * 24 * 60 * 60 * 1000

const problem = (code: string): Error => Object.assign(new Error(code), { code })

function load(path: string): Kept | null {
  let text: string
  try {
    text = readFileSync(path, 'utf8')
  } catch (error) {
    // Only a missing file means there is no identity yet.
    if (isRecord(error) && error['code'] === 'ENOENT') return null
    throw error
  }
  const data: unknown = JSON.parse(text)
  if (!isRecord(data) || data['version'] !== VERSION || typeof data['id'] !== 'string' || typeof data['key'] !== 'string' || typeof data['cert'] !== 'string') {
    throw problem('BAD_FILE')
  }
  return { id: data['id'], key: data['key'], cert: data['cert'] }
}

const fingerprintOf = (cert: string): string =>
  createHash('sha256').update(new X509Certificate(cert).publicKey.export({ type: 'spki', format: 'der' })).digest('hex')

/** The first 24 digits in groups of four, for a person to compare on both screens. */
export const shortFingerprint = (fingerprint: string): string => (fingerprint.slice(0, 24).toUpperCase().match(/.{4}/g) ?? []).join(' ')

export function controlIdentity(folder: string, crypt: Crypt, now: () => number = Date.now) {
  const path = join(folder, 'control-identity.json')

  /** `before` runs when the new identity is ready, just before it replaces what is kept. */
  async function create(address: string, before?: () => void): Promise<Identity> {
    if (!(await crypt.available())) throw problem('NO_ENCRYPTION')
    const { cert, key } = await certificateFor(address, DAYS)
    const id = randomUUID()
    const encrypted = (await crypt.encrypt(key)).toString('base64')
    before?.()
    writePrivate(path, JSON.stringify({ version: VERSION, id, key: encrypted, cert }))
    return { id, cert, key, fingerprint: fingerprintOf(cert) }
  }

  async function open(address: string): Promise<Identity> {
    try {
      const kept = load(path)
      if (!kept) return await create(address)
      const key = await crypt.decrypt(Buffer.from(kept.key, 'base64'))
      const old = new X509Certificate(kept.cert)
      let { cert } = kept
      if (!old.checkIP(address) || Date.parse(old.validTo) - now() < RENEW_BEFORE) {
        cert = (await certificateFor(address, DAYS, key)).cert
        writePrivate(path, JSON.stringify({ version: VERSION, ...kept, cert }))
      }
      return { id: kept.id, cert, key, fingerprint: fingerprintOf(cert) }
    } catch (error) {
      warn('control-identity-open', error)
      throw error
    }
  }

  // One at a time: two first starts at once would make two keys, and a device would pin the one that lost.
  let last: Promise<unknown> = Promise.resolve()
  const inTurn = (work: () => Promise<Identity>): Promise<Identity> => {
    const turn = last.then(work, work)
    last = turn
    return turn
  }

  return {
    /**
     * This Mac's identity, with a certificate for `address`. The first call makes it. One that can't be read is an error,
     * never quietly replaced: every device would stop trusting this Mac. The operator resets it instead.
     */
    open: (address: string): Promise<Identity> => inTurn(() => open(address)),

    /**
     * "Reset identity": a new id, key and certificate. Devices trust the old key only, so every one is unpaired before
     * it is replaced. When no new one can be made, they stay paired.
     */
    reset: (address: string, clients: Pick<Clients, 'revokeAll'>): Promise<Identity> => inTurn(async () => {
      try {
        return await create(address, () => clients.revokeAll())
      } catch (error) {
        warn('control-identity-reset', error)
        throw error
      }
    }),
  }
}
