// The checks a signed release makes before it builds. Used by scripts/ci-signing.mjs. Messages name the variables and
// never hold their values. Node runs this file as it is: only type syntax it can strip.

export const SIGNING_VARS = ['APPLE_CERT_P12_BASE64', 'APPLE_CERT_PASSWORD', 'APPLE_ID', 'APPLE_TEAM_ID', 'APPLE_APP_SPECIFIC_PASSWORD']

/** The names of the variables that are not set. GitHub passes an unset secret as an empty string. */
export const missingSigningVars = (env: Record<string, string | undefined>): string[] => SIGNING_VARS.filter((name) => !env[name]?.trim())

export type Identity = { ok: true; identity: string } | { ok: false; error: string }

/** The team's `Developer ID Application: Name (TEAM)` in the output of `security find-identity -v -p codesigning`. */
export function findSigningIdentity(output: string, teamId: string): Identity {
  const team = teamId.trim()
  if (!team) return { ok: false, error: 'APPLE_TEAM_ID is not set.' }
  const names = [...output.matchAll(/"(Developer ID Application: [^"]+)"/g)].map(([, name = '']) => name)
  // The same certificate can be in two keychains.
  const [identity, ...others] = new Set(names.filter((name) => name.endsWith(` (${team})`)))
  if (!identity) return { ok: false, error: 'No Developer ID Application certificate for APPLE_TEAM_ID. Check that APPLE_CERT_P12_BASE64 holds the certificate and its private key.' }
  if (others.length) return { ok: false, error: `Found ${others.length + 1} Developer ID Application certificates for APPLE_TEAM_ID. Keep one in the signing keychain.` }
  return { ok: true, identity }
}
