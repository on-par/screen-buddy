// Does latest-mac.yml describe the files this build made? Installed apps trust it: a wrong name, size or sha512 breaks
// every update. Used by scripts/verify-update-feed.mjs. Node runs this file as it is: only type syntax it can strip.

type Fields = Partial<Record<string, string>>

export interface UpdateFeed {
  /** version, path and sha512. */
  top: Fields
  /** url, sha512 and size of each file. */
  files: Fields[]
}

export interface BuiltFile {
  name: string
  size: number
  /** Base64, as in the feed. */
  sha512: string
}

/** Reads the fixed shape electron-builder writes; not a YAML parser. */
export function parseFeed(text: string): UpdateFeed {
  const feed: UpdateFeed = { top: {}, files: [] }
  for (const line of text.split(/\r?\n/)) {
    const [, indent = '', dash, key = '', raw = ''] = /^( *)(- )?(\w+): *(.*)$/.exec(line) ?? []
    if (!key) continue
    if (dash) feed.files.push({})
    const target = dash || indent ? feed.files.at(-1) : feed.top
    if (target) target[key] = raw.trim().replace(/^(['"])(.*)\1$/, '$2')
  }
  return feed
}

/** What is wrong with the feed, one line each; empty when it matches the build. */
export function feedProblems(feed: UpdateFeed, built: readonly BuiltFile[], version: string): string[] {
  const problems: string[] = []
  const { top, files } = feed
  const expect = (what: string, found: string | undefined, wanted: string) => {
    if (found !== wanted) problems.push(`${what} is ${found ?? 'missing'}, expected ${wanted}`)
  }
  expect('version', top['version'], version)
  if (!top['path']?.endsWith('.zip')) problems.push(`path is ${top['path'] ?? 'missing'}, expected the .zip that Squirrel.Mac installs`)
  const main = files.find((file) => file['url'] === top['path'])
  if (!main) problems.push('path is not one of the files')
  else expect('sha512', top['sha512'], main['sha512'] ?? 'the .zip’s own')
  for (const file of files) {
    const url = file['url'] ?? ''
    const match = built.find(({ name }) => name === url)
    if (!match) {
      problems.push(`${url || 'a file with no url'} was not built`)
      continue
    }
    // GitHub renames an upload with spaces, and the update would not be found.
    if (/\s/.test(url)) problems.push(`${url} has a space in its name`)
    if (!url.includes(version)) problems.push(`${url} is not named for version ${version}`)
    expect(`${url} size`, file['size'], String(match.size))
    expect(`${url} sha512`, file['sha512'], match.sha512)
  }
  return problems
}
