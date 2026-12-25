import { describe, expect, it } from 'vitest'
import { feedProblems, parseFeed } from './update-feed'

const ZIP = 'Screen.Buddy-0.1.0-arm64-mac.zip'
const FEED = `version: 0.1.0
files:
  - url: ${ZIP}
    sha512: abc+/==
    size: 10
path: ${ZIP}
sha512: abc+/==
releaseDate: '2026-12-25T00:00:00.000Z'
`
const built = [{ name: ZIP, size: 10, sha512: 'abc+/==' }]
const problems = (text: string, files = built) => feedProblems(parseFeed(text), files, '0.1.0')

describe('reading latest-mac.yml', () => {
  it('keeps the top-level fields apart from each file’s', () => {
    expect(parseFeed(`${FEED}# note\r\n\r\nquoted: "a: b"\r\n`)).toEqual({
      top: { version: '0.1.0', files: '', path: ZIP, sha512: 'abc+/==', releaseDate: '2026-12-25T00:00:00.000Z', quoted: 'a: b' },
      files: [{ url: ZIP, sha512: 'abc+/==', size: '10' }],
    })
    expect(parseFeed('  stray: 1\n- url: a\n- url: b\n  size: 2')).toEqual({ top: {}, files: [{ url: 'a' }, { url: 'b', size: '2' }] })
  })
})

describe('checking the feed against the build', () => {
  it('accepts a feed that describes the build', () => {
    expect(problems(FEED)).toEqual([])
  })

  it('names a wrong version, on the feed and on the file', () => {
    expect(feedProblems(parseFeed(FEED), built, '0.2.0')).toEqual(['version is 0.1.0, expected 0.2.0', `${ZIP} is not named for version 0.2.0`])
  })

  it('names a wrong size and a wrong sha512', () => {
    expect(problems(FEED, [{ name: ZIP, size: 11, sha512: 'new' }])).toEqual([`${ZIP} size is 10, expected 11`, `${ZIP} sha512 is abc+/==, expected new`])
    expect(problems(FEED.replace(/\nsha512: .*/, '\nsha512: old'))).toEqual(['sha512 is old, expected abc+/=='])
  })

  it('names a file that was not built', () => {
    expect(problems(FEED, [])).toEqual([`${ZIP} was not built`])
    expect(problems(`${FEED}files:\n  - size: 1\n`)).toEqual(['a file with no url was not built'])
  })

  it('refuses a name with a space, which GitHub would change', () => {
    const name = 'Screen Buddy-0.1.0.zip'
    expect(problems(FEED.replaceAll(ZIP, name), [{ name, size: 10, sha512: 'abc+/==' }])).toEqual([`${name} has a space in its name`])
  })

  it('refuses a feed that does not lead to a .zip', () => {
    const name = 'Screen.Buddy-0.1.0.dmg'
    expect(problems(FEED.replaceAll(ZIP, name), [{ name, size: 10, sha512: 'abc+/==' }])).toEqual([`path is ${name}, expected the .zip that Squirrel.Mac installs`])
    expect(problems('version: 0.1.0')).toEqual(['path is missing, expected the .zip that Squirrel.Mac installs', 'path is not one of the files'])
    expect(problems(FEED.replace(`path: ${ZIP}`, 'path: other.zip'))).toEqual(['path is not one of the files'])
  })
})
