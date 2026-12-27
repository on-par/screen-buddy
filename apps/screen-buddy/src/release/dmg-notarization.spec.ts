import { describe, expect, it } from 'vitest'
import { planDmgNotarization, redact } from './dmg-notarization'

const SIGNED = { identity: 'On Par (TEAM123456)', notarize: true }
const APPLE = { APPLE_ID: 'dev@example.test', APPLE_APP_SPECIFIC_PASSWORD: ' abcd-efgh ', APPLE_TEAM_ID: 'TEAM123456' }
const FILES = ['/d/a.zip', '/d/a.dmg', '/d/a.dmg.blockmap', '/d/b.dmg']

describe('notarizing the disk images', () => {
  it('submits and staples each .dmg with the Apple ID', () => {
    const login = ['--apple-id', 'dev@example.test', '--team-id', 'TEAM123456', '--password', 'abcd-efgh', '--wait']
    expect(planDmgNotarization(FILES, APPLE, SIGNED)).toEqual({
      notarize: true,
      steps: ['/d/a.dmg', '/d/b.dmg'].map((dmg) => ({ dmg, submit: ['notarytool', 'submit', dmg, ...login], staple: ['stapler', 'staple', dmg] })),
      secrets: ['abcd-efgh', 'dev@example.test', 'TEAM123456'],
    })
  })

  it('prefers a keychain profile, which keeps every secret out of the command', () => {
    expect(planDmgNotarization(['/d/a.dmg'], { ...APPLE, APPLE_KEYCHAIN_PROFILE: 'notary' }, {})).toEqual({
      notarize: true,
      steps: [{ dmg: '/d/a.dmg', submit: ['notarytool', 'submit', '/d/a.dmg', '--keychain-profile', 'notary', '--wait'], staple: ['stapler', 'staple', '/d/a.dmg'] }],
      secrets: [],
    })
  })

  it('skips an unsigned build, whatever is set', () => {
    expect(planDmgNotarization(FILES, APPLE, { ...SIGNED, identity: null })).toEqual({ notarize: false, reason: 'unsigned build' })
  })

  it('skips a signed build that turns notarization off, whatever is set', () => {
    expect(planDmgNotarization(FILES, APPLE, { ...SIGNED, notarize: false })).toEqual({ notarize: false, reason: 'mac.notarize is false' })
  })

  it.each(Object.keys(APPLE))('stops the build without %s, naming what to set', (name) => {
    expect(() => planDmgNotarization(FILES, { ...APPLE, [name]: '  ' }, SIGNED))
      .toThrow('Set APPLE_KEYCHAIN_PROFILE, or APPLE_ID, APPLE_APP_SPECIFIC_PASSWORD and APPLE_TEAM_ID, to notarize the .dmg.')
  })

  it('skips when no .dmg was built', () => {
    expect(planDmgNotarization(['/d/a.dmg.blockmap'], {}, SIGNED)).toEqual({ notarize: false, reason: 'no .dmg was built' })
  })
})

describe('error messages', () => {
  it('lose every copy of every secret', () => {
    expect(redact('failed: --password p.w --apple-id me p.w pxw', ['p.w', '', 'me'])).toBe('failed: --password *** --apple-id *** *** pxw')
  })
})
