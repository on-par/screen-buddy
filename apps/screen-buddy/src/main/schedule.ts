// Runs scheduled actions (issue 21, docs/adr/011). Pure: outputs.ts keeps the clock and says when to look. Every action goes
// through the macro runner, so a schedule can do nothing the operator can't, and never starts or ends the show.
import type { MacroInput } from '../shared/macro'
import type { Action, Overlay } from '../shared/model'
import {
  isSkipped, localDate, MAX_EVENTS, occurrenceKey, occurrences, runsOn, timeText, whenText,
  type Occurrence, type ScheduledEvent, type ScheduleInput, type ScheduleRecord, type ScheduleRehearsal,
} from '../shared/schedule'
import type { ControlView, ScheduledView } from '../shared/view'
import { withHold } from './hold'
import { macroProblem, MacroDue, MediaEnded, noMacros, quoted, runScheduled, stepText, TimerFinished, type Perform } from './macros'
import { endOfCue } from './media/media-show'
import type { Applied, ShowState } from './show'
import { snapshotOf } from './snapshot'
import { emptyService } from './songs'

/** It is `at`, and the schedule has something to do. Only the show makes one. */
export class ScheduleDue {
  constructor(readonly at: number) {}
}

/** How late an action may still run: a busy moment, not a nap. */
export const GRACE_MS = 30_000
/** Opening a service tells what it missed this recently. */
const LOOK_BACK_MS = 2 * 3_600_000
const LOG_LENGTH = 200

const eventsOf = (state: ShowState): ScheduledEvent[] => state.service.schedule ?? []

/** The macro an event runs: a saved one, or its single step. Null when that macro is gone. */
function macroOf({ id, run }: ScheduleInput & { id?: string }, { service }: ShowState): (MacroInput & { id: string }) | null {
  if (run.do === 'macro') return service.macros?.find((m) => m.id === run.macroId) ?? null
  return { id: id ?? '', name: stepText(run, service), steps: [run] }
}
const nameOf = (event: ScheduleInput, state: ShowState): string => macroOf(event, state)?.name ?? 'Missing macro'

const GONE = 'That macro is no longer in this service.'
function problemOf(event: ScheduleInput, state: ShowState): string | null {
  const macro = macroOf(event, state)
  if (!macro) return GONE
  const problem = macroProblem(macro, state)
  return event.run.do === 'macro' ? problem : problem?.replace(/^Step 1: /, '') ?? null
}

interface Due extends Occurrence {
  event: ScheduledEvent
}

/** What comes up after `from` until `to` and has not been dealt with, in order. At the same time, the list's order counts. */
function dueBetween(state: ShowState, from: number, to: number): Due[] {
  const known = new Set(state.scheduleLog.map((r) => r.key))
  const due: Due[] = []
  for (const event of eventsOf(state)) {
    for (const occurrence of occurrences(event, from)) {
      if (occurrence.at > to) break
      if (!known.has(occurrenceKey(event, occurrence.date))) due.push({ event, ...occurrence })
    }
  }
  return due.toSorted((a, b) => a.at - b.at)
}

/** The next time an event comes up, leaving out what has been dealt with (a clock set back passes those again). */
function nextOf(event: ScheduledEvent, state: ShowState, now: number, skipped: boolean): Occurrence | null {
  const known = new Set(state.scheduleLog.map((r) => r.key))
  for (const occurrence of occurrences(event, now)) {
    if (!known.has(occurrenceKey(event, occurrence.date)) && (skipped || !isSkipped(event, occurrence.date))) return occurrence
  }
  return null
}

/** Whether to look at the schedule now: something is due, or the clock went back. */
export const scheduleWaits = (state: ShowState, now: number): boolean =>
  eventsOf(state).length > 0 && (now < state.schedule.checkedAt || dueBetween(state, state.schedule.checkedAt, now).length > 0)

/** When the schedule next has something to do, or null. In the past when that is still to be dealt with. */
export function nextDueAt(state: ShowState, now: number): number | null {
  const times = eventsOf(state).flatMap((event) => nextOf(event, state, Math.min(state.schedule.checkedAt, now), true)?.at ?? [])
  return times.length ? Math.min(...times) : null
}

const logged = (state: ShowState, { event, date, at }: Due, result: Pick<ScheduleRecord, 'status' | 'detail' | 'runId'>): ShowState => ({
  ...state,
  scheduleLog: [{ key: occurrenceKey(event, date), at, name: nameOf(event, state), service: state.service.name, ...result }, ...state.scheduleLog].slice(0, LOG_LENGTH),
})

const told = (state: ShowState, texts: string[]): ShowState =>
  texts.length ? { ...state, notice: { id: (state.notice?.id ?? 0) + 1, text: texts.join(' ') } } : state

const missedText = (due: Due[], state: ShowState, why: string): string[] => {
  const [first] = due
  if (!first) return []
  return [due.length === 1 ? `Missed ${nameOf(first.event, state)} at ${timeText(first.at)}. ${why}` : `Missed ${due.length} scheduled actions. ${why}`]
}

function runOne(state: ShowState, due: Due, now: number, perform: Perform): { state: ShowState; said: string[] } {
  const macro = macroOf(due.event, state)
  if (!macro) return { state: logged(state, due, { status: 'failed', detail: GONE }), said: [`A scheduled macro didn’t run. ${GONE}`] }
  const { state: after, error } = runScheduled(state, macro, `Scheduled for ${timeText(due.at)}`, now, perform)
  const [record] = after.macros.log
  const dark = !error && !state.onAir
  const detail = record?.detail ?? (dark ? 'The show wasn’t live.' : undefined)
  const next = logged(after, due, {
    status: record?.status ?? 'done', ...(detail !== undefined && { detail }), ...(record?.status === 'running' && { runId: record.id }),
  })
  return { state: next, said: error ? [error] : dark ? [`${quoted(macro.name)} ran, but the show isn’t live. Press Go Live to put it on the screens.`] : [] }
}

/**
 * Deals with everything that has come due, once. Only what is due at the latest of those moments may run, and only on
 * time: anything older is reported, so waking the Mac or moving its clock never plays a morning back in a burst.
 */
export function runDue(state: ShowState, now: number, perform: Perform): ShowState {
  const all = dueBetween(state, Math.min(state.schedule.checkedAt, now), now)
  const wanted = all.filter(({ event, date }) => !isSkipped(event, date))
  const latest = wanted.at(-1)?.at
  let next: ShowState = { ...state, schedule: { checkedAt: now } }
  const missed: Due[] = []
  const off: Due[] = []
  const said: string[] = []
  for (const due of all) {
    if (!wanted.includes(due)) next = logged(next, due, { status: 'skipped', detail: 'You skipped it.' })
    else if (due.at !== latest || now - due.at > GRACE_MS) {
      missed.push(due)
      next = logged(next, due, { status: 'missed', detail: 'The Mac was asleep, or its clock changed.' })
    } else if (!next.macros.armed) {
      off.push(due)
      next = logged(next, due, { status: 'skipped', detail: 'Auto was off.' })
    } else {
      const ran = runOne(next, due, now, perform)
      next = ran.state
      said.push(...ran.said)
    }
  }
  const names = off.map(({ event }) => nameOf(event, state)).join(', ')
  return told(next, [
    ...missedText(missed, state, 'The Mac was asleep, or its clock changed.'),
    ...(off.length ? [`${names} didn’t run at ${timeText(off[0]?.at ?? now)}: Auto is off.`] : []),
    ...said,
  ])
}

/** A run that waited is over: its record says how it went. */
export function settleSchedule(state: ShowState): ShowState {
  if (!state.scheduleLog.some((r) => r.runId !== undefined)) return state
  const scheduleLog = state.scheduleLog.map((record) => {
    const run = record.runId === undefined ? undefined : state.macros.log.find((r) => r.id === record.runId)
    if (!run || run.status === 'running') return record
    const { runId: _over, ...rest } = record
    return { ...rest, status: run.status, ...(run.detail !== undefined && { detail: run.detail }) }
  })
  return { ...state, scheduleLog }
}

/** Runs end with their service or with the app, whatever their record still says. */
export const endRuns = (log: ScheduleRecord[]): ScheduleRecord[] => log.map((record) => {
  if (record.status !== 'running') return record
  const { runId: _over, ...rest } = record
  return { ...rest, status: 'stopped', detail: 'The service or the app was closed.' }
})

/** A saved service was opened: what it was meant to do a moment ago is reported, never made up for. */
export function reportMissed(state: ShowState, now: number): ShowState {
  const missed = dueBetween(state, now - LOOK_BACK_MS, now).filter(({ event, date }) => !isSkipped(event, date))
  const why = 'This service wasn’t open.'
  return told(missed.reduce((next, due) => logged(next, due, { status: 'missed', detail: why }), state), missedText(missed, state, why))
}

/** `input` as it will be kept: only the fields an event has, and no skipped dates that have gone by. */
function clean({ run, time, timeZone, repeat, skip = [] }: ScheduleInput, now: number): ScheduleInput {
  const today = localDate(now, timeZone)
  const ahead = [...new Set(skip)].filter((date) => date >= today).toSorted((a, b) => a.localeCompare(b))
  return {
    run: run.do === 'macro' ? { do: 'macro', macroId: run.macroId } : { do: run.do, itemId: run.itemId },
    time, ...(timeZone !== undefined && { timeZone }),
    repeat: 'on' in repeat ? { on: repeat.on }
      : { weekdays: [...new Set(repeat.weekdays)].toSorted((a, b) => a - b), ...(repeat.until !== undefined && { until: repeat.until }) },
    ...(ahead.length && { skip: ahead }),
  }
}

function saveProblem(input: ScheduleInput, { service }: ShowState, now: number): string | null {
  const { run, repeat } = input
  const target = run.do === 'macro' ? service.macros?.some((m) => m.id === run.macroId) : service.items.some((i) => i.id === run.itemId)
  if (!target) return 'Choose what to run.'
  if ('weekdays' in repeat && !repeat.weekdays.length) return 'Pick at least one day.'
  if (!occurrences(input, now).next().done) return null
  return 'on' in repeat ? 'That time has passed.' : 'It ends before it would run.'
}

type ScheduleChange = Extract<Action, { type: 'save_scheduled' | 'delete_scheduled' | 'skip_scheduled' }>

export function applySchedule(state: ShowState, action: ScheduleChange, now: number): Applied {
  const saved = eventsOf(state)
  const put = (schedule: ScheduledEvent[]): Applied => {
    const { schedule: _old, ...rest } = state.service
    // From now on only: a time that went by before this change is not a missed one.
    return { ok: true, state: { ...state, schedule: { checkedAt: now }, service: schedule.length ? { ...rest, schedule } : rest } }
  }
  const { scheduleId } = action
  const event = saved.find((e) => e.id === scheduleId)
  if (scheduleId !== undefined && !event) return { ok: false, error: 'No such scheduled action.' }
  if (action.type === 'save_scheduled') {
    const input = clean(action.event, now)
    const problem = saveProblem(input, state, now) ?? (!event && saved.length >= MAX_EVENTS ? 'This service has as many scheduled actions as it can hold.' : null)
    if (problem) return { ok: false, error: problem }
    if (event) return put(saved.map((e) => (e === event ? { id: e.id, ...input } : e)))
    let stamp = now
    while (saved.some((e) => e.id === `event-${stamp}`)) stamp++
    return put([...saved, { id: `event-${stamp}`, ...input }])
  }
  if (action.type === 'delete_scheduled') return put(saved.filter((e) => e !== event))
  if (!event || !runsOn(event, action.date)) return { ok: false, error: 'It doesn’t run on that day.' }
  const others = (event.skip ?? []).filter((date) => date !== action.date)
  const { id, ...input } = event
  return put(saved.map((e) => (e === event ? { id, ...clean({ ...input, skip: action.skip ? [...others, action.date] : others }, now) } : e)))
}

const waitOf = (event: ScheduledEvent, state: ShowState): number =>
  macroOf(event, state)?.steps.slice(0, -1).reduce((sum, step) => sum + (step.do === 'wait' ? step.seconds * 1000 : 0), 0) ?? 0

export function scheduleViews(state: ShowState, now: number): Pick<ControlView, 'schedule' | 'scheduleLog'> {
  const events = eventsOf(state).map((event) => ({ event, next: nextOf(event, state, now, true) }))
    .toSorted((a, b) => (a.next?.at ?? Infinity) - (b.next?.at ?? Infinity) || 0)
  const running = events.filter(({ event, next }) => next && !isSkipped(event, next.date))
  return {
    scheduleLog: state.scheduleLog.slice(0, 50),
    schedule: events.map(({ event, next }): ScheduledView => {
      const skipped = next !== null && isSkipped(event, next.date)
      const problem = problemOf(event, state)
      let conflict: string | null = null
      if (next && !skipped) {
        const place = running.findIndex((other) => other.event === event)
        const busy = running.slice(0, place).find((other) => other.next && next.at < other.next.at + waitOf(other.event, state))
        const same = running.find((other) => other.event !== event && other.next?.at === next.at)
        conflict = busy ? `${quoted(nameOf(busy.event, state))} will still be running then, so this will be skipped.`
          : same ? `Same time as ${quoted(nameOf(same.event, state))}. They run in the order listed.` : null
      }
      return {
        ...event, name: nameOf(event, state), when: whenText(event),
        next: next && { ...next, skipped }, following: skipped ? nextOf(event, state, now, false)?.at ?? null : null,
        ...(problem && { problem }), ...(conflict && { conflict }),
      }
    }),
  }
}

const overlayOf = (state: ShowState): Overlay | null => state.service.layers.find((l) => l.kind === 'overlay')?.content ?? null

interface Moment {
  at: number
  input: ScheduleDue | MacroDue | TimerFinished | MediaEnded
}

/** What happens next in a copy of the show: a scheduled action, or the end of a wait, countdown, video or audio. */
function upcoming(state: ShowState, now: number, over: Set<unknown>): Moment | null {
  const { video } = state
  const { run } = state.macros
  const overlay = overlayOf(state)
  const next = nextDueAt(state, now)
  const all: Moment[] = [
    ...(run ? [{ at: run.resumeAt, input: new MacroDue(run) }] : []),
    ...(overlay?.type === 'countdown' && overlay.pausedAt === undefined && !over.has(overlay) ? [{ at: overlay.endsAt, input: new TimerFinished(overlay) }] : []),
    ...(video?.playing && video.duration && !over.has(video) && endOfCue(state.service, video) !== 'loop'
      ? [{ at: video.startAt + video.duration * 1000, input: new MediaEnded(video) }] : []),
    ...(next === null ? [] : [{ at: next, input: new ScheduleDue(next) }]),
  ]
  return all.toSorted((a, b) => a.at - b.at)[0] ?? null
}

/**
 * Runs one day's schedule on a copy of the show, from empty screens, by a clock of its own. The real show, its screens
 * and its history stay as they are.
 */
export function rehearseDay(state: ShowState, wanted: string | null, now: number, apply: Perform, clockOffset = 0): ScheduleRehearsal {
  const days = [...new Set(eventsOf(state).flatMap((event) => {
    const list: string[] = []
    for (const { at } of occurrences(event, now)) if (list.push(localDate(at)) >= 8) break
    return list
  }))].toSorted((a, b) => a.localeCompare(b)).slice(0, 8)
  const date = wanted ?? days[0] ?? null
  const start = date === null ? now : new Date(`${date}T00:00:00`).getTime()
  const inDay = eventsOf(state).flatMap((event) => {
    const list: number[] = []
    for (const { at } of occurrences(event, start - 1)) {
      if (localDate(at) !== date) break
      list.push(at)
    }
    return list
  })
  if (date === null || !inDay.length) return { days, date, steps: [] }
  const last = Math.max(...inDay)
  let clock = Math.min(...inDay) - 1
  let copy: ShowState = {
    ...state, service: { ...state.service, layers: emptyService().layers.map((l) => ({ ...l, opacity: state.service.layers.find((own) => own.kind === l.kind)?.opacity ?? 1 })), live: { itemId: null, cueIndex: null } },
    selectedItemId: state.service.items[0]?.id ?? null, video: null, music: null, hold: null, backgroundUnder: null, onAir: true,
    macros: { ...noMacros(), armed: true }, schedule: { checkedAt: clock }, scheduleLog: [],
  }
  const steps: (ScheduleRehearsal['steps'][number] & { key?: string; runId?: number })[] = []
  const over = new Set<unknown>()
  // Bounded: macros that keep setting each other going would never end.
  for (let turns = 0; turns < 500; turns++) {
    const next = upcoming(copy, clock, over)
    // A countdown from the last action may still start a macro, so go on for an hour. Another day's actions are not part of it.
    if (!next || next.at > last + 3_600_000 || (next.input instanceof ScheduleDue && next.at > last)) break
    clock = Math.max(clock, next.at)
    if (next.input instanceof TimerFinished) over.add(next.input.countdown)
    if (next.input instanceof MediaEnded) over.add(next.input.video)
    const applied = apply(copy, next.input, clock)
    const after = applied.state ?? copy
    const snapshot = {
      ...withHold(snapshotOf(after.service, after.changedAt, after.appStyle, after.video, clock - now + clockOffset), after), transition: { kind: 'cut' as const },
    }
    const records = after.scheduleLog.slice(0, after.scheduleLog.length - copy.scheduleLog.length).toReversed()
    const runs = after.macros.log.filter((r) => r.id > (copy.macros.log[0]?.id ?? 0) && r.trigger !== null).toReversed()
    if (next.input instanceof MacroDue) steps.push({ at: clock, name: `${next.input.run.name}, after its wait`, status: 'done', runId: next.input.run.recordId, snapshot })
    else if (records.length) steps.push(...records.map(({ key, at, name, status, detail }) => ({ key, at, name, status, ...(detail !== undefined && { detail }), snapshot })))
    else steps.push(...runs.map((r) => ({ at: clock, name: `${r.name} (${String(r.trigger).replace(/^W/, 'w')})`, status: r.status, runId: r.id, snapshot, ...(r.detail !== undefined && { detail: r.detail }) })))
    copy = after
  }
  // A run that waited is told as it ended.
  return { days, date, steps: steps.map(({ key, runId, ...step }) => {
    const end = key === undefined ? copy.macros.log.find((r) => r.id === runId) : copy.scheduleLog.find((r) => r.key === key)
    return end ? { ...step, status: end.status, ...(end.detail !== undefined && { detail: end.detail }) } : step
  }) }
}
