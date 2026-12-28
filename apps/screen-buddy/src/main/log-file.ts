// The log a church can send after a bad Sunday: every `[screen-buddy]` warn line, with the time and the app's version.
// The lines hold identifiers and error codes only (see `warn`), so the file does too.
import { appendFileSync, existsSync, mkdirSync, renameSync, statSync } from 'node:fs'
import { dirname, join } from 'node:path'
import type { App } from 'electron'
import { warn } from '../shared/warn'

/** The file never grows past this. One older file is kept beside it, so the pair stays under 2 MB. */
export const MAX_LOG_BYTES = 1_000_000
const PREFIX = '[screen-buddy] '

export interface LogPort {
  /** Bytes in the file; 0 when there is none. */
  size(path: string): number
  append(path: string, text: string): void
  /** Replaces whatever is at `to`. */
  rename(from: string, to: string): void
}

const disk: LogPort = {
  size: (path) => (existsSync(path) ? statSync(path).size : 0),
  append(path, text) {
    mkdirSync(dirname(path), { recursive: true })
    appendFileSync(path, text)
  },
  rename: renameSync,
}

/** Where the log is. A run with its own data folder (e2e) keeps its log in there, never in the real logs folder. */
export const logFilePath = (app: Pick<App, 'getPath' | 'commandLine'>): string =>
  join(app.commandLine.hasSwitch('user-data-dir') ? join(app.getPath('userData'), 'logs') : app.getPath('logs'), 'screen-buddy.log')

/** Where in the app an error was thrown, as " at index.js:12:34": a file name and a place, never the message. */
export function thrownAt(error: unknown): string {
  const place = error instanceof Error ? /^\s+at .*?([\w.-]+:\d+:\d+)\)?$/m.exec(error.stack ?? '')?.[1] : undefined
  return place ? ` at ${place}` : ''
}

/** Adds one line to the log at `path`. A full file becomes `<path>.old` first. */
export function logWriter(path: string, version: string, port: LogPort = disk, now: () => number = Date.now) {
  return (line: string): void => {
    const entry = `${new Date(now()).toISOString()} v${version} ${line.replaceAll(/\s+/g, ' ')}\n`
    const size = port.size(path)
    if (size > 0 && size + Buffer.byteLength(entry) > MAX_LOG_BYTES) port.rename(path, `${path}.old`)
    port.append(path, entry)
  }
}

/**
 * From now on `out.warn` also writes the app's own lines to the log. A library's warnings stay out of it:
 * they can quote content. A log that can't be written is said on the console only.
 */
export function keepWarnings(out: Pick<Console, 'warn'>, write: (line: string) => void): void {
  const print = out.warn.bind(out)
  let writing = false
  out.warn = (...args: unknown[]) => {
    print(...args)
    const [line] = args
    if (writing || typeof line !== 'string' || !line.startsWith(PREFIX)) return
    writing = true
    try {
      write(line.slice(PREFIX.length))
    } catch (error) {
      warn('log-write', error)
    } finally {
      writing = false
    }
  }
}
