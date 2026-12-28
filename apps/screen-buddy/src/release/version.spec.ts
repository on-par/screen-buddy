import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { nextVersion, releaseAssets, releaseProblems, withVersion } from './version'

const lock = (version: string) => `{ "node_modules/a": { "version": "0.9.0" }, "apps/screen-buddy": { "version": "${version}" }, "node_modules/b": { "version": "0.9.0" } }`

describe('the next version', () => {
  it.each([
    ['patch', '1.2.4'],
    ['minor', '1.3.0'],
    ['major', '2.0.0'],
    ['1.2.10', '1.2.10'],
    ['1.10.0', '1.10.0'],
    ['2.0.0', '2.0.0'],
  ])('%s makes 1.2.3 into %s', (bump, next) => expect(nextVersion('1.2.3', bump)).toBe(next))

  it.each(['1.2.3', '1.2.2', '1.1.9', '0.9.9', 'v1.3.0', '1.3', '1.3.0-beta', 'big', ''])('refuses %j after 1.2.3', (bump) => expect(nextVersion('1.2.3', bump)).toBeNull())

  it('needs a version to start from', () => expect(nextVersion('beta', 'patch')).toBeNull())
})

describe('writing the version', () => {
  it('changes only the version in package.json', () => {
    expect(withVersion('{\n  "version": "0.9.0",\n  "a": { "b": "0.9.0" }\n}', '0.9.0', '0.9.1')).toBe('{\n  "version": "0.9.1",\n  "a": { "b": "0.9.0" }\n}')
  })

  it("changes only the app's entry in package-lock.json", () => {
    expect(withVersion(lock('0.9.0'), '0.9.0', '1.0.0')).toBe(lock('1.0.0'))
  })

  it('refuses a file that holds another version', () => {
    expect(() => withVersion('{ "version": "0.8.0" }', '0.9.0', '0.9.1')).toThrow('No version 0.9.0 to change.')
    expect(() => withVersion('{ "apps/screen-buddy": { "version": "0.8.0" }, "b": { "version": "0.9.0" } }', '0.9.0', '0.9.1')).toThrow('No version 0.9.0')
  })
})

describe('whether a commit can be released', () => {
  const ready = { workflow: true, changes: '\n', head: 'abc', main: 'abc', tag: 'v0.9.0', tagExists: false }

  it('can when it is a clean, untagged main', () => expect(releaseProblems(ready)).toEqual([]))

  it('says everything that is in the way', () => {
    expect(releaseProblems({ ...ready, workflow: false, changes: ' M README.md', head: 'def', tagExists: true })).toEqual([
      'there is no .github/workflows/release.yml, so nothing would build the tag',
      'there are uncommitted changes',
      'this is not the latest commit of main on GitHub',
      'v0.9.0 exists already: a version is released once, so bump it',
    ])
  })
})

describe('the files of a release', () => {
  it('are named as the build names them', () => {
    const manifest = readFileSync(resolve(import.meta.dirname, '../../package.json'), 'utf8')
    const name = (/"artifactName": "([^"]+)"/.exec(manifest)?.[1] ?? '').replace('${version}', '0.9.0').replace('${arch}', 'arm64')
    const named = (ext: string) => name.replace('${ext}', ext)
    expect(releaseAssets('0.9.0')).toEqual([named('zip'), `${named('zip')}.blockmap`, named('dmg'), 'latest-mac.yml'])
  })
})
