#!/usr/bin/env node
// Signing checks for a release build. Never prints the value of a secret.
//   node scripts/ci-signing.mjs check-secrets
//   security find-identity -v -p codesigning "$KEYCHAIN" | node scripts/ci-signing.mjs identity
// `identity` prints `Developer ID Application: Name (TEAM)`. electron-builder's -c.mac.identity wants it without the prefix.
import { text } from 'node:stream/consumers'
import { findSigningIdentity, missingSigningVars } from '../apps/screen-buddy/src/release/signing.ts'

/** @param {string} message @param {number} code */
function fail(message, code = 1) {
  console.error(`ci-signing: ${message}`)
  process.exit(code)
}

switch (process.argv[2]) {
  case 'check-secrets': {
    const missing = missingSigningVars(process.env)
    if (missing.length) fail(`not set: ${missing.join(', ')}. A release is never built unsigned.`)
    console.log('ci-signing: every signing variable is set')
    break
  }
  case 'identity': {
    const found = findSigningIdentity(await text(process.stdin), process.env.APPLE_TEAM_ID ?? '')
    if (found.ok) console.log(found.identity)
    else fail(found.error)
    break
  }
  default:
    fail('usage: node scripts/ci-signing.mjs <check-secrets|identity>', 2)
}
