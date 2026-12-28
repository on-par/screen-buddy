#!/usr/bin/env node
// Cuts a release (ADR-014). It builds nothing and uploads nothing: .github/workflows/release.yml does, from the tag.
//   scripts/release patch|minor|major|1.2.3   commits the new version on its own branch and pushes it, for a pull request
//   scripts/release                           on an up-to-date main: checks, tags the version there and waits for the run
// --dry-run says what either would do and changes nothing. --yes skips the question.
import { execFileSync, spawnSync } from 'node:child_process'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { createInterface } from 'node:readline/promises'
import { setTimeout as sleep } from 'node:timers/promises'
import { parseArgs } from 'node:util'
import { nextVersion, releaseAssets, releaseProblems, withVersion } from '../apps/screen-buddy/src/release/version.ts'

const REPO = 'on-par/screen-buddy'
const root = resolve(import.meta.dirname, '..')
const files = ['apps/screen-buddy/package.json', 'package-lock.json']

/** @param {string} message @returns {never} */
function fail(message) {
  console.error(`release: ${message}`)
  process.exit(1)
}

/** The command's output. @param {string} command @param {string[]} args */
const read = (command, ...args) => execFileSync(command, args, { cwd: root, encoding: 'utf8' }).trim()

/** Shows the command's own output. Whether it worked. @param {string} command @param {string[]} args */
const runs = (command, ...args) => spawnSync(command, args, { cwd: root, stdio: 'inherit' }).status === 0

/** The same, and stops when it did not work. @param {string} command @param {string[]} args */
function run(command, ...args) {
  if (!runs(command, ...args)) fail(`failed: ${command} ${args.join(' ')}`)
}

/** @param {string} question */
async function confirm(question) {
  if (values.yes) return
  const terminal = createInterface({ input: process.stdin, output: process.stdout })
  const answer = await terminal.question(`${question} [y/N] `)
  terminal.close()
  if (!/^y(es)?$/i.test(answer.trim())) fail('stopped, nothing changed')
}

/** @returns {string} */
function currentVersion() {
  /** @type {unknown} */
  const manifest = JSON.parse(readFileSync(resolve(root, 'apps/screen-buddy/package.json'), 'utf8'))
  return typeof manifest === 'object' && manifest && 'version' in manifest ? String(manifest.version) : ''
}

/** The version goes through a pull request like any other change: nothing is pushed to main from here. @param {string} wanted */
async function prepare(wanted) {
  const version = nextVersion(current, wanted) ?? fail(`"${wanted}" is not patch, minor, major or a version after ${current}`)
  const branch = `release/v${version}`
  console.log(`release: ${current} becomes ${version} on the branch ${branch}`)
  if (dryRun) return console.log('release: dry run, nothing changed')
  if (read('git', 'status', '--porcelain')) fail('there are uncommitted changes')
  await confirm(`Commit and push ${branch}?`)
  run('git', 'switch', '--create', branch, '--no-track', 'origin/main')
  if (currentVersion() !== current) fail(`main is at ${currentVersion()}, not ${current}. Update your main and run this again`)
  for (const file of files) writeFileSync(resolve(root, file), withVersion(readFileSync(resolve(root, file), 'utf8'), current, version))
  run('git', 'commit', '-m', `Release ${version}`, '--', ...files)
  run('git', 'push', '--set-upstream', 'origin', branch)
  console.log(`release: open a pull request for ${branch}. Once it is merged, update main and run scripts/release`)
}

/** @param {string} version */
async function release(version) {
  const tag = `v${version}`
  console.log(`release: ${tag} from ${read('git', 'log', '-1', '--format=%h %s')}`)
  const problems = releaseProblems({
    workflow: existsSync(resolve(root, '.github/workflows/release.yml')),
    changes: read('git', 'status', '--porcelain'),
    head: read('git', 'rev-parse', 'HEAD'),
    main: read('git', 'rev-parse', 'origin/main'),
    tag,
    tagExists: read('git', 'tag', '--list', tag) !== '' || read('git', 'ls-remote', '--tags', 'origin', `refs/tags/${tag}`) !== '',
  })
  if (spawnSync('gh', ['auth', 'status'], { stdio: 'ignore' }).status !== 0) problems.push('not logged in to GitHub: run gh auth login')
  const list = problems.map((problem) => `- ${problem}`).join('\n')
  if (dryRun) {
    if (problems.length) console.log(`release: a real run would stop here:\n${list}`)
    console.log(`release: a real run checks with scripts/verify, pushes ${tag}, waits for the run and looks for ${releaseAssets(version).join(', ')}`)
    return console.log('release: dry run, nothing tagged')
  }
  if (problems.length) fail(`can't release ${tag}:\n${list}`)
  run('scripts/verify')
  await confirm(`Tag ${tag} and publish it to everyone?`)
  run('git', 'tag', '--annotate', tag, '--message', `Screen Buddy ${version}`)
  if (!runs('git', 'push', 'origin', `refs/tags/${tag}`)) {
    // Left here, the tag would make the next try refuse a version that was never published.
    run('git', 'tag', '--delete', tag)
    fail(`could not push ${tag}, so the local tag is deleted. Fix the push and run this again`)
  }
  run('gh', 'run', 'watch', await findRun(tag), '--repo', REPO, '--exit-status')
  const published = read('gh', 'release', 'view', tag, '--repo', REPO, '--json', 'isDraft,assets', '--jq', 'if .isDraft then empty else .assets[].name end').split('\n')
  const missing = releaseAssets(version).filter((name) => !published.includes(name))
  if (missing.length) fail(`the run passed, but the public release has no ${missing.join(', ')}`)
  console.log(`release: done. https://github.com/${REPO}/releases/tag/${tag}`)
}

/** GitHub takes a moment to start the run. @param {string} tag */
async function findRun(tag) {
  for (let tries = 0; tries < 40; tries++) {
    const id = read('gh', 'run', 'list', '--repo', REPO, '--workflow', 'release.yml', '--branch', tag, '--limit', '1', '--json', 'databaseId', '--jq', '.[].databaseId')
    if (id) return id
    // One look after the other is the point.
    // oxlint-disable-next-line eslint/no-await-in-loop
    await sleep(15_000)
  }
  return fail(`no run started for ${tag}. Look at https://github.com/${REPO}/actions/workflows/release.yml`)
}

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: { 'dry-run': { type: 'boolean', default: false }, yes: { type: 'boolean', short: 'y', default: false } },
})
if (positionals.length > 1) fail('usage: scripts/release [patch|minor|major|1.2.3] [--dry-run] [--yes]')
const [bump] = positionals
const dryRun = values['dry-run']
const current = currentVersion()
read('git', 'fetch', '--quiet', 'origin', 'main')
await (bump === undefined ? release(current) : prepare(bump))
