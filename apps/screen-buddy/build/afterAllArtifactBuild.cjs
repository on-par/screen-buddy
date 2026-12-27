// electron-builder's afterAllArtifactBuild hook: notarizes and staples each .dmg. What to do is decided, and tested, in
// src/release/dmg-notarization.ts. A failure stops the build: a release never ships an unstapled .dmg.
const { execFileSync } = require('node:child_process')
const path = require('node:path')

/** @param {{ artifactPaths: string[]; configuration: { mac?: import('../src/release/dmg-notarization.ts').MacBuild | null } }} result */
module.exports = async function afterAllArtifactBuild({ artifactPaths, configuration }) {
  const { planDmgNotarization, redact } = await import('../src/release/dmg-notarization.ts')
  const plan = planDmgNotarization(artifactPaths, process.env, configuration.mac ?? {})
  if (!plan.notarize) {
    console.log(`  • skipped .dmg notarization  reason=${plan.reason}`)
    return []
  }
  for (const { dmg, submit, staple } of plan.steps) {
    console.log(`  • notarizing ${path.basename(dmg)} (waits for Apple)`)
    try {
      execFileSync('xcrun', submit, { stdio: 'inherit' })
      execFileSync('xcrun', staple, { stdio: 'inherit' })
    } catch (error) {
      // No `cause`: Node prints it too, with the password still in it.
      // oxlint-disable-next-line eslint/preserve-caught-error
      throw new Error(redact(error instanceof Error ? error.message : String(error), plan.secrets))
    }
  }
  return []
}
