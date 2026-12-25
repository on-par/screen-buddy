// The Activity log (spec 11.6): what the assistant, network clients and the operator did. Kept across launches in
// activity.json, at most 500 entries and 30 days, and never with a secret in it.
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import type { ActivityResult, ActivityView, ActorKind } from '../../shared/assistant'
import { warn } from '../../shared/warn'
import { writeAtomic } from '../saved'
import { isRecord } from './records'

const MAX_ENTRIES = 500
const MAX_AGE = 30 * 24 * 60 * 60 * 1000
const MAX_TEXT = 600
/** Read for secrets: far more than is kept, and little enough that a huge input can't hold up the show. */
const MAX_READ = 4000

export type Entry = Omit<ActivityView, 'undoable'>

const SECRETS = [
  /\b(?:sk|xai|rk|pk|gsk|ghp|gho|key|token)[-_][\w-]{8,}/gi,
  /\bbearer\s+[\w.~+/=-]{8,}/gi,
  /\b(?:api[ _-]?key|token|password|secret)\b["']?\s*[:=]\s*["']?[^\s"',}]{6,}/gi,
  // Long unbroken runs with both letters and digits: keys, tokens and hashes, never lyrics.
  /\b(?=[\w-]*\d)(?=[\w-]*[A-Za-z])[\w-]{32,}\b/g,
]

/** `text` without anything that looks like a key or token, and short enough to keep. */
export function redact(text: string): string {
  const clean = SECRETS.reduce((rest, pattern) => rest.replace(pattern, '[hidden]'), text.slice(0, MAX_READ))
  return clean.length > MAX_TEXT || text.length > MAX_READ ? `${clean.slice(0, MAX_TEXT)}…` : clean
}

/** Inputs as short JSON text. Each text is cleaned before it is quoted: an escaped line break or quote mark would hide a secret beside it. */
const inputText = (inputs: unknown): string =>
  redact(JSON.stringify(inputs, (_, value: unknown) => (typeof value === 'string' ? redact(value) : value)))

const isText = (value: unknown): value is string => typeof value === 'string'
const isTextOrNull = (value: unknown): value is string | null => value === null || isText(value)
const ACTORS: unknown[] = ['assistant', 'client', 'operator'] satisfies ActorKind[]
const RESULTS: unknown[] = ['proposed', 'discarded', 'done', 'waiting', 'denied', 'expired', 'failed', 'refused', 'undone'] satisfies ActivityResult[]

const isEntry = (v: unknown): v is Entry =>
  isRecord(v) && isText(v['id']) && typeof v['at'] === 'number' && isRecord(v['actor']) && ACTORS.includes(v['actor']['kind']) &&
  isText(v['actor']['name']) && isText(v['action']) && isText(v['summary']) && RESULTS.includes(v['result']) &&
  isTextOrNull(v['errorCode']) && isTextOrNull(v['detail']) && isText(v['inputs'])

function read(path: string): Entry[] {
  if (!existsSync(path)) return []
  try {
    const data: unknown = JSON.parse(readFileSync(path, 'utf8'))
    if (Array.isArray(data)) {
      const kept = data.filter(isEntry)
      if (kept.length < data.length) console.warn(`[screen-buddy] activity-read dropped=${data.length - kept.length} code=BAD_ENTRY`)
      // Cards and proposals can't outlive the app: what was waiting when it quit never happened.
      return kept.map((e) => (e.result === 'waiting' || e.result === 'proposed' ? { ...e, result: 'expired' as const } : e))
    }
    console.warn('[screen-buddy] activity-read failed code=BAD_FILE')
  } catch (error) {
    warn('activity-read', error)
  }
  return []
}

export interface NewEntry {
  actor: Entry['actor']
  action: string
  summary: string
  inputs?: unknown
  result: ActivityResult
  errorCode?: string | null
  detail?: string | null
}

export type ActivityLog = ReturnType<typeof activityLog>

export function activityLog(folder: string, now: () => number = Date.now) {
  const path = join(folder, 'activity.json')
  let entries = read(path)
  let next = entries.reduce((highest, e) => Math.max(highest, Number(e.id.slice(1)) || 0), 0) + 1
  let timer: ReturnType<typeof setTimeout> | undefined
  const listeners = new Set<() => void>()

  const prune = () => {
    const oldest = now() - MAX_AGE
    if (entries.length > MAX_ENTRIES || entries.some((e) => e.at < oldest)) entries = entries.filter((e) => e.at >= oldest).slice(-MAX_ENTRIES)
  }

  const flush = () => {
    if (!timer) return
    clearTimeout(timer)
    timer = undefined
    try {
      writeAtomic(path, JSON.stringify(entries))
    } catch (error) {
      warn('activity-write', error)
    }
  }

  const writeSoon = () => {
    timer ??= setTimeout(flush, 500)
  }

  const changed = () => {
    prune()
    writeSoon()
    for (const listener of listeners) listener()
  }
  const saved = entries
  prune()
  // What is too old must leave the file too, also when nothing new is logged.
  if (entries !== saved) writeSoon()

  return {
    /** Adds an entry and answers its id. Everything in it is redacted first. */
    add(entry: NewEntry): string {
      const id = `a${next++}`
      entries = [...entries, {
        id,
        at: now(),
        actor: { kind: entry.actor.kind, name: redact(entry.actor.name) },
        action: redact(entry.action),
        summary: redact(entry.summary),
        inputs: entry.inputs === undefined ? '' : inputText(entry.inputs),
        result: entry.result,
        errorCode: entry.errorCode ?? null,
        detail: entry.detail ? redact(entry.detail) : null,
      }]
      changed()
      return id
    },
    /** The outcome of an entry that was waiting, or was undone. */
    settle(id: string, result: ActivityResult, errorCode: string | null = null, detail: string | null = null): void {
      entries = entries.map((e) => (e.id === id ? { ...e, result, errorCode, detail: detail ? redact(detail) : null } : e))
      changed()
    },
    /** Oldest first. */
    entries(): Entry[] {
      prune()
      return entries
    },
    onChange(listener: () => void): () => void {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    flush,
  }
}
