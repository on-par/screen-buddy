#!/usr/bin/env node
// Helpers for the sharded mutation stage in .github/workflows/ci.yml.
//   node scripts/mutation-shards.mjs shard <i> <n>   print the --mutate list for shard i of n
//   node scripts/mutation-shards.mjs gate <n> <dir>  merge the n shard JSON reports and enforce thresholds.break
// Shards split the "mutate" list by file size (largest first, each file to the lightest shard),
// so every mutated file lands in exactly one shard and new files are picked up automatically.
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'

const APP = 'apps/screen-buddy'
const config = JSON.parse(readFileSync(join(APP, 'stryker.config.json'), 'utf8'))
const mutate = config.mutate
if (!Array.isArray(mutate) || mutate.some((f) => /[*?{}[\]!]|:\d/.test(f))) {
  fail('stryker.config.json "mutate" must be a list of plain file paths for sharding to cover every file exactly once')
}

function fail(message) {
  console.error(`mutation-shards: ${message}`)
  process.exit(1)
}

function split(n) {
  const shards = Array.from({ length: n }, () => ({ size: 0, files: [] }))
  const sized = mutate
    .map((file) => ({ file, size: statSync(join(APP, file)).size }))
    .sort((a, b) => b.size - a.size || a.file.localeCompare(b.file))
  for (const { file, size } of sized) {
    const lightest = shards.reduce((best, s) => (s.size < best.size ? s : best))
    lightest.files.push(file)
    lightest.size += size
  }
  return shards
}

function shard(i, n) {
  if (!(n >= 1 && i >= 1 && i <= n)) fail(`bad shard ${i}/${n}`)
  const files = split(n)[i - 1].files
  if (files.length === 0) fail(`shard ${i}/${n} has no files`)
  console.log(files.join(','))
}

function findReports(dir) {
  return readdirSync(dir, { recursive: true })
    .filter((p) => p.endsWith('.json'))
    .map((p) => join(dir, p))
}

function gate(n, dir) {
  const reports = findReports(dir)
  if (reports.length !== n) fail(`expected ${n} shard reports in ${dir}, found ${reports.length}`)
  const seen = new Map()
  const count = { Killed: 0, Timeout: 0, Survived: 0, NoCoverage: 0 }
  for (const path of reports) {
    const report = JSON.parse(readFileSync(path, 'utf8'))
    for (const [file, result] of Object.entries(report.files)) {
      if (seen.has(file)) fail(`${file} appears in two shard reports`)
      seen.set(file, path)
      for (const mutant of result.mutants) {
        if (mutant.status === 'Pending') fail(`${file} has a mutant that was not tested`)
        if (mutant.status in count) count[mutant.status]++
      }
    }
  }
  const missing = mutate.filter((file) => !seen.has(file))
  const extra = [...seen.keys()].filter((file) => !mutate.includes(file))
  if (missing.length || extra.length) fail(`shard reports do not match "mutate" (missing: ${missing.join(', ') || 'none'}; unexpected: ${extra.join(', ') || 'none'})`)

  // Same formula as Stryker: detected = killed + timeout, valid = detected + survived + no coverage.
  const detected = count.Killed + count.Timeout
  const valid = detected + count.Survived + count.NoCoverage
  const score = valid > 0 ? (detected / valid) * 100 : 100
  const breaking = config.thresholds?.break
  console.log(`Merged ${n} shards, ${seen.size} files: killed ${count.Killed}, timeout ${count.Timeout}, survived ${count.Survived}, no coverage ${count.NoCoverage}`)
  if (typeof breaking !== 'number') {
    console.log(`Mutation score ${score.toFixed(2)}; no break threshold configured`)
    return
  }
  if (score < breaking) fail(`mutation score ${score.toFixed(2)} is under the break threshold ${breaking}`)
  console.log(`Mutation score ${score.toFixed(2)} is greater than or equal to break threshold ${breaking}`)
}

const [command, ...args] = process.argv.slice(2)
if (command === 'shard') shard(Number(args[0]), Number(args[1]))
else if (command === 'gate') gate(Number(args[0]), args[1])
else fail('usage: shard <i> <n> | gate <n> <dir>')
