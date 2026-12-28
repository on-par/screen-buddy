import { mkdtempSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, expect, it, vi } from 'vitest'
import { warn } from '../shared/warn'
import { keepWarnings, logFilePath, logWriter, MAX_LOG_BYTES, thrownAt, type LogPort } from './log-file'

afterEach(() => {
  vi.restoreAllMocks()
})

const at = () => Date.UTC(2026, 11, 27, 9, 30)

/** A disk in memory. */
function fakeDisk(start: Record<string, string> = {}) {
  const files = new Map(Object.entries(start))
  const port: LogPort = {
    size: (path) => Buffer.byteLength(files.get(path) ?? ''),
    append: (path, text) => void files.set(path, (files.get(path) ?? '') + text),
    rename(from, to) {
      files.set(to, files.get(from) ?? '')
      files.delete(from)
    },
  }
  return { files, port }
}

it('writes the time, the version and the line, always on one line', () => {
  const { files, port } = fakeDisk()
  const write = logWriter('app.log', '1.2.3', port, at)
  write('output screen-1 failed code=crashed')
  write('service-open failed\ncode=ENOENT')
  expect(files.get('app.log')).toBe(
    '2026-12-27T09:30:00.000Z v1.2.3 output screen-1 failed code=crashed\n'
    + '2026-12-27T09:30:00.000Z v1.2.3 service-open failed code=ENOENT\n',
  )
})

it('starts a new file before the log passes its limit, and keeps only the one before it', () => {
  const full = 'x'.repeat(MAX_LOG_BYTES - 10)
  const { files, port } = fakeDisk({ 'app.log': full, 'app.log.old': 'last month' })
  logWriter('app.log', '1.2.3', port, at)('a failed code=B')
  expect([...files.keys()].toSorted()).toEqual(['app.log', 'app.log.old'])
  expect(files.get('app.log.old')).toBe(full)
  expect(files.get('app.log')).toBe('2026-12-27T09:30:00.000Z v1.2.3 a failed code=B\n')
})

it('keeps every warn line of the app in a file on disk, and still prints it; a library line is only printed', () => {
  const printed: unknown[] = []
  const out = { warn: (line: unknown) => void printed.push(line) }
  const path = join(mkdtempSync(join(tmpdir(), 'screen-buddy-log-')), 'logs', 'app.log')
  keepWarnings(out, logWriter(path, '1.2.3', undefined, at))
  out.warn('[screen-buddy] navigate blocked code=NAVIGATION_DENIED')
  out.warn('Could not parse: Amazing grace')
  expect(printed).toHaveLength(2)
  expect(readFileSync(path, 'utf8')).toBe('2026-12-27T09:30:00.000Z v1.2.3 navigate blocked code=NAVIGATION_DENIED\n')
})

it('a log that cannot be written says so once per line on the console, and the app goes on', () => {
  const printed: unknown[] = []
  vi.spyOn(console, 'warn').mockImplementation((line: unknown) => void printed.push(line))
  keepWarnings(console, () => {
    throw Object.assign(new Error('full'), { code: 'ENOSPC' })
  })
  warn('recovery-write', new TypeError('secret'))
  expect(printed).toEqual(['[screen-buddy] recovery-write failed code=TypeError', '[screen-buddy] log-write failed code=ENOSPC'])
})

it('says where an error was thrown, and nothing of its message', () => {
  const error = new TypeError('Amazing grace')
  error.stack = 'TypeError: Amazing grace\n    at act (file:///Applications/Screen%20Buddy.app/out/main/index.js:12:34)\n    at other.js:5:6'
  expect(thrownAt(error)).toBe(' at index.js:12:34')
  expect(thrownAt('Amazing grace')).toBe('')
})

/** The app, with a data folder of its own or not. */
const app = (own: boolean) => ({
  getPath: (name: string) => `/${name}`,
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- only hasSwitch is asked
  commandLine: { hasSwitch: () => own } as unknown as Electron.CommandLine,
})

it('is in the logs folder, or in the data folder of a run that has its own', () => {
  expect(logFilePath(app(false))).toBe('/logs/screen-buddy.log')
  expect(logFilePath(app(true))).toBe('/userData/logs/screen-buddy.log')
})
