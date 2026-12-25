// What the afterAllArtifactBuild hook (build/afterAllArtifactBuild.cjs) does with the built disk images. electron-builder
// notarizes and staples the app before it makes the .dmg, so the .dmg needs a ticket of its own.
// Node runs this file as it is: only type syntax it can strip.

export interface NotarizationStep {
  dmg: string
  /** Arguments for `xcrun`. */
  submit: string[]
  staple: string[]
}

export type NotarizationPlan = { notarize: false; reason: string } | { notarize: true; steps: NotarizationStep[]; secrets: string[] }

type Env = Record<string, string | undefined>

/** The parts of the build's `mac` configuration used here. `identity` is null for an unsigned build. */
export interface MacBuild {
  identity?: string | null
  notarize?: boolean
}

/** Throws when the build is to be notarized and can't be: electron-builder only warns, and the release would go out without a ticket. */
export function planDmgNotarization(artifacts: readonly string[], env: Env, mac: MacBuild): NotarizationPlan {
  if (mac.identity === null) return { notarize: false, reason: 'unsigned build' }
  if (mac.notarize === false) return { notarize: false, reason: 'mac.notarize is false' }
  const dmgs = artifacts.filter((path) => path.endsWith('.dmg'))
  if (!dmgs.length) return { notarize: false, reason: 'no .dmg was built' }
  const read = (name: string) => env[name]?.trim() ?? ''
  const profile = read('APPLE_KEYCHAIN_PROFILE')
  const appleId = read('APPLE_ID')
  const password = read('APPLE_APP_SPECIFIC_PASSWORD')
  const team = read('APPLE_TEAM_ID')
  if (!profile && !(appleId && password && team)) {
    throw new Error('Set APPLE_KEYCHAIN_PROFILE, or APPLE_ID, APPLE_APP_SPECIFIC_PASSWORD and APPLE_TEAM_ID, to notarize the .dmg.')
  }
  const login = profile ? ['--keychain-profile', profile] : ['--apple-id', appleId, '--team-id', team, '--password', password]
  return {
    notarize: true,
    steps: dmgs.map((dmg) => ({ dmg, submit: ['notarytool', 'submit', dmg, ...login, '--wait'], staple: ['stapler', 'staple', dmg] })),
    secrets: profile ? [] : [password, appleId, team],
  }
}

/** A failed command's message holds its arguments, the password included. */
export function redact(text: string, secrets: readonly string[]): string {
  return secrets.filter((secret) => secret !== '').reduce((clean, secret) => clean.replaceAll(secret, '***'), text)
}
