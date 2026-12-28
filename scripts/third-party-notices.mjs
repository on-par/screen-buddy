#!/usr/bin/env node
// Writes the licences of what ships in the app to apps/screen-buddy/resources/THIRD_PARTY_NOTICES.txt.
// Run it after a dependency changes:  node scripts/third-party-notices.mjs
import { writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { thirdPartyNotices } from '../apps/screen-buddy/src/release/notices.ts'

const root = resolve(import.meta.dirname, '..')
const file = resolve(root, 'apps/screen-buddy/resources/THIRD_PARTY_NOTICES.txt')
writeFileSync(file, thirdPartyNotices(root))
console.log(`third-party-notices: wrote ${file}`)
