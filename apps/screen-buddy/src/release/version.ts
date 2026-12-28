// What scripts/release.mjs decides before it tags: the version, whether it may go out, and what the finished release must
// hold. Node runs this file as it is: only type syntax it can strip.

const parts = (version: string) => /^(\d+)\.(\d+)\.(\d+)$/.exec(version)?.slice(1).map(Number) ?? null

/** `patch`, `minor`, `major` or a version of its own. Null when it is none of these, or not newer than `current`. */
export function nextVersion(current: string, bump: string): string | null {
  const now = parts(current)
  if (!now) return null
  const [major = 0, minor = 0, patch = 0] = now
  if (bump === 'major') return `${major + 1}.0.0`
  if (bump === 'minor') return `${major}.${minor + 1}.0`
  if (bump === 'patch') return `${major}.${minor}.${patch + 1}`
  const wanted = parts(bump)
  if (!wanted) return null
  const at = wanted.findIndex((part, i) => part !== now[i])
  return at >= 0 && (wanted[at] ?? 0) > (now[at] ?? 0) ? bump : null
}

/** Changes the app's version in the text of package.json or package-lock.json and nothing else, not even the layout. */
export function withVersion(text: string, from: string, to: string): string {
  // In the lock file, the app's own entry; in the app's package.json, the only version there is.
  const lock = text.indexOf('"apps/screen-buddy": {')
  const old = `"version": "${from}"`
  const at = text.indexOf(old, Math.max(lock, 0))
  if (at < 0 || (lock >= 0 && at > text.indexOf('}', lock))) throw new Error(`No version ${from} to change.`)
  return `${text.slice(0, at)}"version": "${to}"${text.slice(at + old.length)}`
}

export interface ReleaseState {
  /** .github/workflows/release.yml is there: without it a pushed tag builds nothing. */
  workflow: boolean
  /** `git status --porcelain`. */
  changes: string
  head: string
  /** The commit main points at on GitHub. */
  main: string
  tag: string
  tagExists: boolean
}

/** Why this commit can't be released, one line each; empty when it can. */
export function releaseProblems({ workflow, changes, head, main, tag, tagExists }: ReleaseState): string[] {
  const problems: string[] = []
  if (!workflow) problems.push('there is no .github/workflows/release.yml, so nothing would build the tag')
  if (changes.trim()) problems.push('there are uncommitted changes')
  if (head !== main) problems.push('this is not the latest commit of main on GitHub')
  if (tagExists) problems.push(`${tag} exists already: a version is released once, so bump it`)
  return problems
}

/** The four files an installed app and a new user need (ADR-014). */
export function releaseAssets(version: string): string[] {
  const name = `Screen.Buddy-${version}-arm64-mac`
  return [`${name}.zip`, `${name}.zip.blockmap`, `${name}.dmg`, 'latest-mac.yml']
}
