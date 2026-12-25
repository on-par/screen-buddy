// Scheduled actions (issue 21, docs/adr/011): what runs when, and the calendar arithmetic. Pure; src/main/schedule.ts runs them.
import type { MacroStatus, MacroStep } from './macro'
import type { Snapshot } from './model'
import { warn } from './warn'

/** One action on the clock: a macro, or a single macro step. Neither can start or end the show. */
export type ScheduleAction = { do: 'macro'; macroId: string } | Extract<MacroStep, { do: 'show_item' | 'select_item' | 'start_timer' }>

export interface ScheduleInput {
  run: ScheduleAction
  /** Local time, "08:30". */
  time: string
  /** An IANA name. Absent: whatever this Mac's clock says, so a template works on every campus. */
  timeZone?: string
  /** One date, or weekdays (0 is Sunday) up to and including an end date. Dates are "2026-12-27". */
  repeat: { on: string } | { weekdays: number[]; until?: string }
  /** Dates to leave out. */
  skip?: string[]
}

/** Saved in the service, so a template brings its schedule along. */
export interface ScheduledEvent extends ScheduleInput {
  /** Made from the moment of creation, so events of different services never share one. */
  id: string
}

/** One time an event comes up. */
export interface Occurrence {
  date: string
  at: number
}

/** How one occurrence ended. Kept on this Mac, so the same one never runs again after a restart. */
export interface ScheduleRecord {
  key: string
  at: number
  name: string
  service: string
  status: MacroStatus | 'missed'
  detail?: string
  /** Its line in the macro history, while it is still running. */
  runId?: number
}

/** One day run through on a copy of the show. */
export interface ScheduleRehearsal {
  /** Upcoming days with something scheduled. */
  days: string[]
  date: string | null
  steps: { at: number; name: string; status: ScheduleRecord['status']; detail?: string; snapshot: Snapshot }[]
}

export const MAX_EVENTS = 100
const DAY = 86_400_000
const HORIZON_DAYS = 400

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null
const isText = (value: unknown): value is string => typeof value === 'string'
const dayStart = (date: string) => Date.parse(`${date}T00:00:00Z`)
const dateOf = (utc: number) => new Date(utc).toISOString().slice(0, 10)
export const isDate = (value: unknown): value is string =>
  isText(value) && /^\d{4}-\d\d-\d\d$/.test(value) && !Number.isNaN(dayStart(value)) && dateOf(dayStart(value)) === value

function isZone(value: unknown): value is string {
  if (!isText(value)) return false
  try {
    formatter(value)
    return true
  } catch (error) {
    warn('time-zone', error)
    return false
  }
}

function isRun(value: unknown): value is ScheduleAction {
  if (!isRecord(value)) return false
  if (value['do'] === 'macro') return isText(value['macroId'])
  return (value['do'] === 'show_item' || value['do'] === 'select_item' || value['do'] === 'start_timer') && isText(value['itemId'])
}

const isRepeat = (value: unknown): value is ScheduleInput['repeat'] =>
  isRecord(value) && ('on' in value ? isDate(value['on'])
    : Array.isArray(value['weekdays']) && value['weekdays'].every((d) => Number.isInteger(d) && d >= 0 && d <= 6) &&
      (value['until'] === undefined || isDate(value['until'])))

export const isScheduleInput = (value: unknown): value is ScheduleInput =>
  isRecord(value) && isRun(value['run']) && isText(value['time']) && /^([01]\d|2[0-3]):[0-5]\d$/.test(value['time']) &&
  (value['timeZone'] === undefined || isZone(value['timeZone'])) && isRepeat(value['repeat']) &&
  (value['skip'] === undefined || (Array.isArray(value['skip']) && value['skip'].every(isDate)))

export const isScheduledEvent = (value: unknown): value is ScheduledEvent => isScheduleInput(value) && 'id' in value && isText(value.id)

const STATUSES: unknown[] = ['running', 'done', 'failed', 'stopped', 'skipped', 'missed'] satisfies ScheduleRecord['status'][]
export const isScheduleRecord = (value: unknown): value is ScheduleRecord =>
  isRecord(value) && isText(value['key']) && Number.isSafeInteger(value['at']) && isText(value['name']) && isText(value['service']) &&
  STATUSES.includes(value['status']) && (value['detail'] === undefined || isText(value['detail'])) &&
  (value['runId'] === undefined || Number.isInteger(value['runId']))

/** Every item the schedule names, so a new item never takes the id of a deleted one. */
export const scheduleItemIds = (events: ScheduleInput[] = []): string[] => events.flatMap(({ run }) => (run.do === 'macro' ? [] : [run.itemId]))
export const scheduleMacroIds = (events: ScheduleInput[] = []): string[] => events.flatMap(({ run }) => (run.do === 'macro' ? [run.macroId] : []))

const formatters = new Map<string, Intl.DateTimeFormat>()
function formatter(timeZone: string): Intl.DateTimeFormat {
  const known = formatters.get(timeZone)
  if (known) return known
  const made = new Intl.DateTimeFormat('en-US', {
    timeZone, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric',
  })
  formatters.set(timeZone, made)
  return made
}

/** What clocks in the zone read at `at`, written as if it were UTC. */
function wall(at: number, timeZone: string | undefined): number {
  if (timeZone === undefined) {
    const d = new Date(at)
    return Date.UTC(d.getFullYear(), d.getMonth(), d.getDate(), d.getHours(), d.getMinutes(), d.getSeconds())
  }
  const parts = Object.fromEntries(formatter(timeZone).formatToParts(at).map((p) => [p.type, Number(p.value)]))
  return Date.UTC(parts['year'] ?? 0, (parts['month'] ?? 1) - 1, parts['day'], parts['hour'], parts['minute'], parts['second'])
}

/** The date at `at`, in the zone or on this Mac. */
export const localDate = (at: number, timeZone?: string): string => dateOf(wall(at, timeZone))

/**
 * The moment a local time happens. A time the clocks go through twice means the first; one they jump over moves on by
 * the size of the jump (2:30 becomes 3:30), as calendars do.
 */
export function momentOf(date: string, time: string, timeZone?: string): number {
  const wanted = Date.parse(`${date}T${time}:00Z`)
  const offset = (at: number) => wall(at, timeZone) - Math.floor(at / 1000) * 1000
  const before = wanted - offset(wanted - DAY)
  const after = wanted - offset(wanted + DAY)
  const real = [before, after].filter((at) => wall(at, timeZone) === wanted)
  return real.length ? Math.min(...real) : before
}

export const runsOn = ({ repeat }: ScheduleInput, date: string): boolean =>
  'on' in repeat ? repeat.on === date
    : repeat.weekdays.includes(new Date(dayStart(date)).getUTCDay()) && (repeat.until === undefined || date <= repeat.until)

/** The times the event comes up after `after`, in order, skipped ones too. Stops a little over a year on. */
export function* occurrences(event: ScheduleInput, after: number): Generator<Occurrence> {
  const { repeat, time, timeZone } = event
  const first = dayStart(localDate(after, timeZone)) - DAY
  const once = 'on' in repeat
  for (let n = 0; n < (once ? 1 : HORIZON_DAYS); n++) {
    const date = once ? repeat.on : dateOf(first + n * DAY)
    if (!runsOn(event, date)) continue
    const at = momentOf(date, time, timeZone)
    if (at > after) yield { date, at }
  }
}

/** Names one occurrence. A new time or zone makes it another one; a clock that goes back does not. */
export const occurrenceKey = ({ id, time, timeZone = '' }: ScheduledEvent, date: string): string => `${id} ${date} ${time} ${timeZone}`.trim()

export const isSkipped = ({ skip }: ScheduleInput, date: string): boolean => skip?.includes(date) === true

export const timeText = (at: number): string => new Date(at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })
export const dateText = (date: string): string =>
  new Date(dayStart(date)).toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric', timeZone: 'UTC' })
export const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']

/** "Sundays at 8:30 AM". */
export function whenText({ repeat, time, timeZone }: ScheduleInput): string {
  const clock = new Date(Date.parse(`2000-01-01T${time}:00Z`)).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit', timeZone: 'UTC' })
  const at = `at ${clock}${timeZone ? ` (${timeZone.replaceAll('_', ' ')})` : ''}`
  if ('on' in repeat) return `${dateText(repeat.on)} ${at}`
  const days = WEEKDAYS.filter((_, n) => repeat.weekdays.includes(n))
  const named = days.length === 7 ? 'Every day' : days.length === 1 ? `${String(days[0])}s` : days.map((d) => d.slice(0, 3)).join(', ')
  return `${named} ${at}${repeat.until ? ` until ${dateText(repeat.until)}` : ''}`
}
