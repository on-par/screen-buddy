#!/usr/bin/env node
// Checks apps/screen-buddy/dist/latest-mac.yml against the files the build made and the app's version.
// Run it after `npm run package -w screen-buddy`:  node scripts/verify-update-feed.mjs
import { createHash } from 'node:crypto'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { feedProblems, parseFeed } from '../apps/screen-buddy/src/release/update-feed.ts'

const app = resolve(import.meta.dirname, '../apps/screen-buddy')
const dist = join(app, 'dist')
const feedPath = join(dist, 'latest-mac.yml')
if (!existsSync(feedPath)) {
  console.error(`verify-update-feed: no ${feedPath}. Run: npm run package -w screen-buddy`)
  process.exit(1)
}
/** @type {unknown} */
const manifest = JSON.parse(readFileSync(join(app, 'package.json'), 'utf8'))
const version = typeof manifest === 'object' && manifest && 'version' in manifest ? String(manifest.version) : ''
const built = readdirSync(dist)
  .filter((name) => /\.(?:zip|dmg)$/.test(name))
  .map((name) => {
    const bytes = readFileSync(join(dist, name))
    return { name, size: bytes.length, sha512: createHash('sha512').update(bytes).digest('base64') }
  })
const feed = parseFeed(readFileSync(feedPath, 'utf8'))
const problems = feedProblems(feed, built, version)
if (problems.length) {
  console.error(`verify-update-feed: latest-mac.yml does not match this build:\n${problems.map((problem) => `- ${problem}`).join('\n')}`)
  process.exit(1)
}
console.log(`verify-update-feed: latest-mac.yml matches ${feed.top.path} (${version})`)
