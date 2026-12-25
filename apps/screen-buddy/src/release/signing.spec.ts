import { describe, expect, it } from 'vitest'
import { findSigningIdentity, missingSigningVars, SIGNING_VARS } from './signing'

const TEAM = 'TEAM123456'
const NAME = `Developer ID Application: On Par (${TEAM})`
const listed = (...names: string[]) => names.map((name, i) => `  ${i + 1}) ABCDEF "${name}"`).join('\n') + `\n     ${names.length} valid identities found\n`

describe('signing variables', () => {
  it('names each one that is missing or blank, in order, and no value', () => {
    expect(missingSigningVars({})).toEqual(['APPLE_CERT_P12_BASE64', 'APPLE_CERT_PASSWORD', 'APPLE_ID', 'APPLE_TEAM_ID', 'APPLE_APP_SPECIFIC_PASSWORD'])
    const all = Object.fromEntries(SIGNING_VARS.map((name) => [name, 'value']))
    expect(missingSigningVars(all)).toEqual([])
    expect(missingSigningVars({ ...all, APPLE_ID: '', APPLE_TEAM_ID: '  ' })).toEqual(['APPLE_ID', 'APPLE_TEAM_ID'])
  })
})

describe('the signing identity', () => {
  it("is the team's Developer ID Application certificate, listed once or twice", () => {
    const output = listed(`Apple Development: Someone (${TEAM})`, 'Developer ID Application: Other (OTHER)', NAME, NAME)
    expect(findSigningIdentity(output, ` ${TEAM}\n`)).toEqual({ ok: true, identity: NAME })
  })

  it('is refused when there is none, or more than one', () => {
    expect(findSigningIdentity(listed(`Developer ID Installer: On Par (${TEAM})`), TEAM)).toEqual({
      ok: false,
      error: 'No Developer ID Application certificate for APPLE_TEAM_ID. Check that APPLE_CERT_P12_BASE64 holds the certificate and its private key.',
    })
    expect(findSigningIdentity(listed(NAME, `Developer ID Application: Two (${TEAM})`), TEAM)).toEqual({ ok: false, error: 'Found 2 Developer ID Application certificates for APPLE_TEAM_ID. Keep one in the signing keychain.' })
  })

  it('needs the team', () => {
    expect(findSigningIdentity(listed(NAME), ' ')).toEqual({ ok: false, error: 'APPLE_TEAM_ID is not set.' })
  })
})
