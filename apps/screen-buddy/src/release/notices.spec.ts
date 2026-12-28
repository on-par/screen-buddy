import { existsSync, readFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { shippedPackages, thirdPartyNotices } from './notices'

/** Looked for, because a mutation run tests a copy of the app in another folder. */
let root = import.meta.dirname
while (!existsSync(join(root, 'package-lock.json'))) root = dirname(root)

const committed = readFileSync(resolve(import.meta.dirname, '../../resources/THIRD_PARTY_NOTICES.txt'), 'utf8')

describe('the third-party notices', () => {
  it('are up to date (if not: node scripts/third-party-notices.mjs)', () => {
    // Not toBe: a difference would print thousands of lines.
    expect(committed === thirdPartyNotices(root)).toBe(true)
  })

  it.each(['react 1', 'electron-updater 6', '@fontsource-variable/inter 5', 'dictionary-en 4', 'dictionary-en-gb 3', 'Berean Standard Bible'])('list %s', (name) => {
    expect(committed).toContain(`\n${name}`)
  })

  it('cover what the Apple Silicon app ships and nothing else', () => {
    const packages = {
      '': {}, 'apps/screen-buddy': {}, 'node_modules/screen-buddy': { link: true },
      'node_modules/b': {}, 'apps/screen-buddy/node_modules/a': {}, 'node_modules/dictionary-en': { dev: true }, 'node_modules/vite': { dev: true },
      'node_modules/c-mac': { os: ['darwin'], cpu: ['arm64'] }, 'node_modules/c-intel': { os: ['darwin'], cpu: ['x64'] }, 'node_modules/c-linux': { os: ['linux'], cpu: ['arm64'] },
    }
    expect(shippedPackages(packages).map(([path]) => path)).toEqual(['apps/screen-buddy/node_modules/a', 'node_modules/b', 'node_modules/c-mac', 'node_modules/dictionary-en'])
  })
})
