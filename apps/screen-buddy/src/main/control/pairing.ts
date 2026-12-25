// Pairing a device (ADR-012): six digits to type, or a key in a QR code. Either works once, for two minutes, and only
// while the operator has pairing open. The clock is read when someone asks, so nothing here has a timer.
import { randomBytes, randomInt } from 'node:crypto'
import { CONTROL_API_MAJOR, CONTROL_PORT, type ErrorCode, type TokenScope } from '../../shared/control-api'
import { DEFAULT_SCOPES } from './clients'
import { LIMITS, lockout } from './limits'
import { sameSecret } from './secret'

export const PAIRING_TTL = 120_000

interface Codes {
  pin: string
  /** The QR code's. */
  key: string
  expiresAt: number
}

export type Redeemed =
  /** What the operator allows the new device. */
  | { ok: true; scopes: readonly TokenScope[] }
  | { ok: false; code: Extract<ErrorCode, 'pairing_closed' | 'wrong_code'> }
  | { ok: false; code: Extract<ErrorCode, 'rate_limited'>; retryAfter: number }

export function pairing(now: () => number = Date.now) {
  let session: { scopes: readonly TokenScope[]; codes: Codes } | null = null
  // Outlasts the window, so closing and opening it gives no new guesses.
  const wrong = lockout(LIMITS.wrongCodes, now)

  const fresh = (): Codes => ({
    pin: String(randomInt(1_000_000)).padStart(6, '0'), key: randomBytes(32).toString('base64url'), expiresAt: now() + PAIRING_TTL,
  })
  const current = (): Codes | null => {
    if (session && now() >= session.codes.expiresAt) session.codes = fresh()
    return session && session.codes
  }

  return {
    /** Opens pairing with new codes. `scopes`: what the next devices may do. */
    open(scopes: readonly TokenScope[] = DEFAULT_SCOPES): void {
      session = { scopes, codes: fresh() }
    },
    close(): void {
      session = null
    },
    /** The codes to show now. Null while pairing is closed. */
    current,
    /** Uses up the PIN or the key. Both are replaced, so each code pairs one device. */
    redeem(given: string): Redeemed {
      const codes = current()
      if (!session || !codes) return { ok: false, code: 'pairing_closed' }
      const retryAfter = wrong.retryAfter()
      if (retryAfter) return { ok: false, code: 'rate_limited', retryAfter }
      const [isPin, isKey] = [sameSecret(given, codes.pin), sameSecret(given, codes.key)]
      if (!isPin && !isKey) {
        wrong.fail()
        return { ok: false, code: 'wrong_code' }
      }
      session.codes = fresh()
      return { ok: true, scopes: session.scopes }
    },
  }
}

/** What the QR code says. `fingerprint` is the identity's, so the device can check its first connection. */
export function pairingUri({ host, id, name, fingerprint, key }: { host: string; id: string; name: string; fingerprint: string; key: string }): string {
  const fields = { v: CONTROL_API_MAJOR, host, port: CONTROL_PORT, id, name, fp: fingerprint, key }
  // Not URLSearchParams: it writes a space as "+", which Swift's URLComponents reads as a plus.
  return `screenbuddy://pair?${Object.entries(fields).map(([field, value]) => `${field}=${encodeURIComponent(value)}`).join('&')}`
}
