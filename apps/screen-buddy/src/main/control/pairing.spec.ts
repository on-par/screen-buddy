import { beforeEach, describe, expect, it } from 'vitest'
import { PAIRING_TTL, pairing, pairingUri } from './pairing'

let time: number
let pair: ReturnType<typeof pairing>
const codes = () => {
  const now = pair.current()
  if (!now) throw new Error('Pairing is closed')
  return now
}
/** Six digits that are not the PIN. */
const wrongPin = () => (codes().pin === '000000' ? '000001' : '000000')

beforeEach(() => {
  time = 1_000_000
  pair = pairing(() => time)
})

describe('pairing', () => {
  it('has no codes and takes none until the operator opens it, or after they close it', () => {
    expect(pair.current()).toBeNull()
    expect(pair.redeem('')).toEqual({ ok: false, code: 'pairing_closed' })
    pair.open()
    const { pin, key } = codes()
    pair.close()
    expect(pair.current()).toBeNull()
    for (const code of [pin, key]) expect(pair.redeem(code)).toEqual({ ok: false, code: 'pairing_closed' })
    pair.open()
    expect(codes().key).not.toBe(key)
  })

  it('shows six digits and a long key', () => {
    for (let i = 0; i < 50; i++) {
      pair.open()
      expect(codes().pin).toMatch(/^\d{6}$/)
      expect(Buffer.from(codes().key, 'base64url')).toHaveLength(32)
    }
  })

  it.each(['pin', 'key'] as const)('takes the %s once, and then has new codes', (which) => {
    pair.open()
    const before = codes()
    expect(pair.redeem(before[which])).toEqual({ ok: true, scopes: ['read', 'live'] })
    expect(codes().key).not.toBe(before.key)
    // The key says both were replaced; the new PIN could be the same six digits by chance.
    expect(pair.redeem(before.key)).toEqual({ ok: false, code: 'wrong_code' })
    expect(pair.redeem(codes().key).ok).toBe(true)
  })

  it('replaces the codes after two minutes', () => {
    pair.open()
    const before = codes()
    expect(before.expiresAt).toBe(time + PAIRING_TTL)
    time += 119_999
    expect(codes()).toEqual(before)
    time += 1
    expect(pair.redeem(before.key)).toEqual({ ok: false, code: 'wrong_code' })
    expect(codes().key).not.toBe(before.key)
    expect(codes().expiresAt).toBe(time + PAIRING_TTL)
  })

  it('gives what the operator allows, and editing only when they said so', () => {
    pair.open(['read', 'edit'])
    expect(pair.redeem(codes().pin)).toEqual({ ok: true, scopes: ['read', 'edit'] })
    pair.open()
    expect(pair.redeem(codes().pin)).toEqual({ ok: true, scopes: ['read', 'live'] })
  })

  it('locks out after ten wrong codes in a minute, also for the right one and after opening again', () => {
    pair.open()
    for (let i = 0; i < 10; i++) expect(pair.redeem(i % 2 ? wrongPin() : 'x')).toEqual({ ok: false, code: 'wrong_code' })
    expect(pair.redeem(codes().pin)).toEqual({ ok: false, code: 'rate_limited', retryAfter: 60 })
    pair.open()
    time += 59_000
    expect(pair.redeem(codes().key)).toEqual({ ok: false, code: 'rate_limited', retryAfter: 1 })
    time += 1000
    expect(pair.redeem(codes().key).ok).toBe(true)
  })
})

describe('the QR code', () => {
  it('says where the Mac is, who it is and the key, written so that every reader agrees on it', () => {
    const uri = pairingUri({ host: '192.168.1.20', id: 'b7c1', name: 'Booth Mac + café & co', fingerprint: 'ab'.repeat(32), key: 'k_-1' })
    expect(uri).toBe(`screenbuddy://pair?v=1&host=192.168.1.20&port=7412&id=b7c1&name=Booth%20Mac%20%2B%20caf%C3%A9%20%26%20co&fp=${'ab'.repeat(32)}&key=k_-1`)
    expect(new URL(uri).searchParams.get('name')).toBe('Booth Mac + café & co')
  })
})
