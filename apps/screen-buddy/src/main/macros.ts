// Runs macros (issue 20, docs/adr/009). Pure: every step goes through the show's own action layer, handed in as
// `perform`, and outputs.ts keeps the clock for waits and events. One macro runs at a time.
import { isGraphicEmpty } from './graphics'
import { macroItemIds, type Macro, type MacroInput, type MacroRecord, type MacroRehearsal, type MacroStep, type MacroTrigger } from '../shared/macro'
import type { VideoPlayback } from '../shared/media'
import type { Action, LayerKind, Overlay, Screen, Service } from '../shared/model'
import { presetOf, STAGE_PRESETS } from '../shared/stage'
import type { ControlView, MacroView } from '../shared/view'
import { cuesOf } from './cues'
import type { Applied, ShowState } from './show'
import { scheduleItemIds, scheduleMacroIds } from '../shared/schedule'
import { withHold } from './hold'
import { snapshotOf } from './snapshot'
import { fieldsOf } from './stage'

export type Perform = (state: ShowState, action: unknown, now: number) => Applied

/** A macro waiting to go on. It keeps its own steps, so editing the macro does not change a run under way. */
export interface MacroRun {
  recordId: number
  macroId: string
  name: string
  steps: MacroStep[]
  next: number
  resumeAt: number
  /** The macros that led here, this one last. None of them may start again from what this run sets going. */
  chain: string[]
}

/** Runtime only: nothing here is saved, and opening a service starts it afresh. */
export interface MacroState {
  /** Whether macros may start by themselves. Off at every start, and after opening a service. */
  armed: boolean
  run: MacroRun | null
  log: MacroRecord[]
  /** Which macros set the playing media and the running countdown going. */
  origins: { of: VideoPlayback | Overlay; chain: string[] }[]
}

export const noMacros = (): MacroState => ({ armed: false, run: null, log: [], origins: [] })

/** The wait in `run` is over. */
export class MacroDue {
  constructor(readonly run: MacroRun) {}
}
/** The media cue played to its end. Only the show makes one. */
export class MediaEnded {
  constructor(readonly video: VideoPlayback) {}
}
/** A countdown reached zero. Only the show makes one. */
export class TimerFinished {
  constructor(readonly countdown: Overlay) {}
}

const LAYER_NAMES: Record<LayerKind | 'all', string> = {
  background: 'the background', slide: 'the slide', lowerThird: 'the lower third', overlay: 'the overlay', all: 'everything',
}
export const quoted = (name: string) => `“${name}”`
const overlayOf = (service: Service) => service.layers.find((l) => l.kind === 'overlay')?.content ?? null
const itemTitle = (service: Service, id: string) => service.items.find((i) => i.id === id)?.title

export function stepText(step: MacroStep, service: Service): string {
  switch (step.do) {
    case 'show_item': return `Show ${itemTitle(service, step.itemId) ?? 'a missing item'}`
    case 'select_item': return `Get ${itemTitle(service, step.itemId) ?? 'a missing item'} ready`
    case 'next': return 'Next slide'
    case 'start_timer': return `Start timer ${itemTitle(service, step.itemId) ?? '(missing)'}`
    case 'fade_music': return 'Fade out the music'
    case 'stop_music': return 'Stop the music'
    case 'stage_view': return `Switch ${step.screen ?? 'all Stage screens'} to ${step.view === 'worship' ? 'Worship' : 'Sermon'}`
    case 'lower_third': return `Show lower third ${step.content.title || step.content.subtitle}`
    case 'clear': return `Clear ${LAYER_NAMES[step.layer]}`
    case 'restore': return `Bring back ${LAYER_NAMES[step.layer]}`
    default: return `Wait ${step.seconds} ${step.seconds === 1 ? 'second' : 'seconds'}`
  }
}

const EVENT_TEXT: Record<MacroTrigger['on'], (title: string) => string> = {
  item_shown: (title) => `When ${title} is shown`,
  media_ended: (title) => `When ${title} ends`,
  timer_finished: (title) => `When ${title} reaches zero`,
}
const triggerText = ({ on, itemId }: MacroTrigger, service: Service) => EVENT_TEXT[on](itemTitle(service, itemId) ?? 'a missing item')

const stagesFor = (screens: Screen[], name: string | null) =>
  screens.filter((s) => s.layout === 'stage' && (name === null || s.name.toLowerCase() === name.toLowerCase()))

/** Why a step can't run in this service on this Mac, or null. */
function stepProblem(step: MacroStep, { service, screens }: Pick<ShowState, 'service' | 'screens'>): string | null {
  if (step.do === 'show_item' || step.do === 'select_item') {
    const item = service.items.find((i) => i.id === step.itemId)
    if (!item) return 'That item is no longer in this service.'
    return cuesOf(item).length ? null : `${item.title} has no slides to show.`
  }
  if (step.do === 'start_timer') {
    return service.items.some((i) => i.id === step.itemId && i.kind === 'countdown') ? null : 'That countdown is no longer in this service.'
  }
  if (step.do === 'stage_view' && !stagesFor(screens, step.screen).length) {
    return step.screen === null ? 'There is no Stage screen.' : `There is no Stage screen called ${step.screen}.`
  }
  return null
}

function triggerProblem({ on, itemId }: MacroTrigger, service: Service): string | null {
  const item = service.items.find((i) => i.id === itemId)
  if (!item) return 'That item is no longer in this service, so this macro won’t start by itself.'
  const fits = on === 'timer_finished' ? item.kind === 'countdown' : on === 'item_shown' ? cuesOf(item).length > 0
    // Music and loops play until they are stopped, so they have no end.
    : item.kind === 'media' && item.slides.some((s) => s.content.media.kind !== 'image' && !s.video?.music && s.video?.end !== 'loop')
  return fits ? null : `${item.title} never does that. Choose another item.`
}

/** The show actions for one step. None when the show is already as the step wants it. */
function actionsFor(step: Exclude<MacroStep, { do: 'wait' }>, state: ShowState): Action[] {
  switch (step.do) {
    case 'show_item': return [{ type: 'go_to_cue', itemId: step.itemId, cueIndex: 0 }]
    case 'select_item': return [{ type: 'select_item', itemId: step.itemId }]
    case 'next': return [{ type: 'next' }]
    case 'start_timer':
      return [{ type: 'set_layer_content', layer: 'overlay', content: { type: 'countdown', itemId: step.itemId, nextDay: true } }]
    case 'fade_music':
      // Music still waiting for Go Live has nothing to fade: take it off, so it does not start later.
      return state.music ? [{ type: state.music.playing ? 'fade_out_music' : 'stop_music' }] : []
    case 'stop_music': return state.music ? [{ type: 'stop_music' }] : []
    case 'stage_view':
      return stagesFor(state.screens, step.screen).filter((s) => presetOf(fieldsOf(s)) !== step.view)
        .map((s) => ({ type: 'set_stage_fields', screenId: s.id, fields: STAGE_PRESETS[step.view] }))
    case 'lower_third': return [{ type: 'set_layer_content', layer: 'lowerThird', content: step.content }]
    case 'clear': return [step.layer === 'all' ? { type: 'clear_all' } : { type: 'clear_layer', layer: step.layer }]
    default: return [{ type: 'restore_layer', layer: step.layer }]
  }
}

function performStep(state: ShowState, step: Exclude<MacroStep, { do: 'wait' }>, now: number, perform: Perform): Applied {
  // Looked at again here: things may have changed during a wait.
  const problem = stepProblem(step, state)
  if (problem) return { ok: false, error: problem }
  let next = state
  for (const action of actionsFor(step, state)) {
    const applied = perform(next, action, now)
    if (!applied.ok) return applied
    next = applied.state
  }
  return { ok: true, state: next }
}

const withMacros = (state: ShowState, patch: Partial<MacroState>): ShowState => ({ ...state, macros: { ...state.macros, ...patch } })

const updateRecord = (state: ShowState, id: number, patch: Partial<MacroRecord>): ShowState =>
  withMacros(state, { log: state.macros.log.map((r) => (r.id === id ? { ...r, ...patch } : r)) })

const addRecord = (state: ShowState, record: Omit<MacroRecord, 'id'>): ShowState =>
  withMacros(state, { log: [{ id: (state.macros.log[0]?.id ?? 0) + 1, ...record }, ...state.macros.log].slice(0, 20) })

/** Remembers which macros set the media or countdown of `after` going, if it is not the one from `before`. */
function withOrigins(before: ShowState, after: ShowState, chain: string[]): ShowState {
  const made = [after.video !== before.video ? after.video : null, overlayOf(after.service) !== overlayOf(before.service) ? overlayOf(after.service) : null]
  const current = after.macros.origins.filter(({ of }) => of === after.video || of === overlayOf(after.service))
  return withMacros(after, { origins: [...current.filter(({ of }) => !made.includes(of)), ...made.flatMap((of) => (of ? [{ of, chain }] : []))] })
}

/** Seeking, pausing and playing make a new clock for the same media or countdown: it keeps the macros that set it going. */
function keepOrigins(before: ShowState, after: ShowState, type: unknown): ShowState {
  if (!after.macros.origins.length) return after
  const [was, overlay] = [overlayOf(before.service), overlayOf(after.service)]
  const same = (of: VideoPlayback | Overlay): VideoPlayback | Overlay => {
    if (of === before.video && after.video?.itemId === before.video.itemId && after.video.slideId === before.video.slideId) return after.video
    return of === was && overlay && type === 'set_countdown_paused' ? overlay : of
  }
  return withMacros(after, { origins: after.macros.origins.map(({ of, chain }) => ({ of: same(of), chain })) })
}

/** Carries out the run's steps up to its next wait, its end or its first failure. What already ran stays as it is. */
function advance(state: ShowState, run: MacroRun, now: number, perform: Perform): Applied {
  let next = withMacros(state, { run: null })
  const ran = [...(next.macros.log.find((r) => r.id === run.recordId)?.ran ?? [])]
  for (let i = run.next; i < run.steps.length; i++) {
    const step = run.steps[i]
    if (!step) break
    const text = stepText(step, next.service)
    if (step.do === 'wait') {
      ran.push(text)
      if (i === run.steps.length - 1) break
      return { ok: true, state: withMacros(updateRecord(next, run.recordId, { ran }), { run: { ...run, next: i + 1, resumeAt: now + step.seconds * 1000 } }) }
    }
    const applied = performStep(next, step, now, perform)
    if (!applied.ok) {
      const detail = `Step ${i + 1}, ${text}: ${applied.error.replace(/\.?$/, '.')}`
      const already = i === 0 ? 'Nothing ran.' : i === 1 ? 'Step 1 already ran.' : `Steps 1 to ${i} already ran.`
      return {
        ok: false, error: `${quoted(run.name)} stopped. ${detail} ${already}`,
        state: updateRecord(next, run.recordId, { status: 'failed', ran, detail }),
      }
    }
    next = withOrigins(next, applied.state, run.chain)
    ran.push(text)
  }
  return { ok: true, state: updateRecord(next, run.recordId, { status: 'done', ran }) }
}

/** Ends the run under way, if any: its remaining steps never happen. */
export function stopRun(state: ShowState, detail: string): ShowState {
  const { run } = state.macros
  return run ? withMacros(updateRecord(state, run.recordId, { status: 'stopped', detail }), { run: null }) : state
}

/** A step that can't work is found before anything runs. */
export function macroProblem(macro: MacroInput, state: ShowState): string | null {
  for (const [i, step] of macro.steps.entries()) {
    const problem = stepProblem(step, state)
    if (problem) return `Step ${i + 1}: ${problem}`
  }
  return null
}

function start(state: ShowState, macro: MacroInput & { id: string }, now: number, perform: Perform, trigger: string | null, chain: string[]): Applied {
  const record = { at: now, name: macro.name, trigger, ran: [], total: macro.steps.length }
  const detail = macroProblem(macro, state)
  if (detail) return { ok: false, error: `${quoted(macro.name)} didn’t run. ${detail}`, state: addRecord(state, { ...record, status: 'failed', detail }) }
  const logged = addRecord(state, { ...record, status: 'running' })
  return advance(logged, {
    recordId: logged.macros.log[0]?.id ?? 0, macroId: macro.id, name: macro.name, steps: macro.steps, next: 0, resumeAt: now,
    chain: [...chain, macro.id],
  }, now, perform)
}

/** A press, a key or MCP. It takes over from a different macro that is waiting. */
export function runMacro(state: ShowState, macroId: string, now: number, perform: Perform): Applied {
  const macro = state.service.macros?.find((m) => m.id === macroId)
  if (!macro) return { ok: false, error: 'No such macro.' }
  if (state.macros.run?.macroId === macroId) return { ok: false, error: `${quoted(macro.name)} is already running.` }
  if (macroProblem(macro, state)) return start(state, macro, now, perform, null, [])
  return start(stopRun(state, `${quoted(macro.name)} was started.`), macro, now, perform, null, [])
}

/**
 * A scheduled time (schedule.ts). Like an event, it never interrupts a macro that is waiting. `error` is for the operator:
 * nobody pressed anything, so nobody is waiting for an answer.
 */
export function runScheduled(state: ShowState, macro: MacroInput & { id: string }, why: string, now: number, perform: Perform): { state: ShowState; error: string | null } {
  const { run } = state.macros
  if (run) {
    const detail = `${quoted(run.name)} was still running.`
    const record = { at: now, name: macro.name, trigger: why, status: 'skipped' as const, ran: [], total: macro.steps.length, detail }
    return { state: addRecord(state, record), error: `${quoted(macro.name)} was skipped: ${detail}` }
  }
  const started = start(state, macro, now, perform, why, [])
  return { state: started.state ?? state, error: started.ok ? null : started.error }
}

/** Nobody pressed anything, so a failure becomes a message for the operator. */
const announced = (result: Applied, before: ShowState): ShowState => {
  if (result.ok) return result.state
  const state = result.state ?? before
  return { ...state, notice: { id: (state.notice?.id ?? 0) + 1, text: result.error } }
}

export const resumeMacro = (state: ShowState, due: MacroDue, now: number, perform: Perform): ShowState =>
  state.macros.run === due.run ? announced(advance(state, due.run, now, perform), state) : state

interface Happened {
  trigger: MacroTrigger
  chain: string[]
}

const chainOf = (state: ShowState, of: VideoPlayback | Overlay): string[] => state.macros.origins.find((o) => o.of === of)?.chain ?? []

/** Runs the macro waiting for this event, if macros may start by themselves and nothing else is running. */
function react(state: ShowState, { trigger, chain }: Happened, now: number, perform: Perform): { state: ShowState; ran: boolean } {
  const macro = state.service.macros?.find((m) => m.trigger?.on === trigger.on && m.trigger.itemId === trigger.itemId)
  if (!macro || !state.macros.armed) return { state, ran: false }
  const why = triggerText(trigger, state.service)
  const { run } = state.macros
  const detail = run ? `${quoted(run.name)} was still running.` : chain.includes(macro.id) ? 'It would have started itself again.' : null
  if (detail) {
    return { state: addRecord(state, { at: now, name: macro.name, trigger: why, status: 'skipped', ran: [], total: macro.steps.length, detail }), ran: false }
  }
  return { state: announced(start(state, macro, now, perform, why, chain), state), ran: !macroProblem(macro, state) }
}

/** The media's own At end setting. */
function endMedia(state: ShowState, action: Action | null, now: number, perform: Perform): Applied {
  return action ? perform(state, action, now) : { ok: true, state }
}

/**
 * The media played out. A macro for that moment takes the place of the At end setting, so one end never moves the
 * show twice. Otherwise `atEnd` happens, and may bring on an item with a macro of its own.
 */
export function mediaEnded(state: ShowState, { video }: MediaEnded, atEnd: Action | null, now: number, perform: Perform): Applied {
  if (state.video !== video) return { ok: true, state }
  const chain = chainOf(state, video)
  const reacted = react(state, { trigger: { on: 'media_ended', itemId: video.itemId }, chain }, now, perform)
  if (reacted.ran) return { ok: true, state: reacted.state }
  const ended = endMedia(reacted.state, atEnd, now, perform)
  if (!ended.ok) return ended
  const next = chain.length ? withOrigins(reacted.state, ended.state, chain) : ended.state
  return { ok: true, state: itemShown(state, next, chain, now, perform) }
}

export function timerFinished(state: ShowState, { countdown }: TimerFinished, now: number, perform: Perform): ShowState {
  if (overlayOf(state.service) !== countdown || countdown.type !== 'countdown' || countdown.itemId === undefined) return state
  return react(state, { trigger: { on: 'timer_finished', itemId: countdown.itemId }, chain: chainOf(state, countdown) }, now, perform).state
}

function itemShown(before: ShowState, after: ShowState, chain: string[], now: number, perform: Perform): ShowState {
  const { itemId } = after.service.live
  if (itemId === null || itemId === before.service.live.itemId) return after
  return react(after, { trigger: { on: 'item_shown', itemId }, chain }, now, perform).state
}

const TAKES_A_SLIDE = new Set<unknown>(['go_to_cue', 'next', 'prev'] satisfies Action['type'][])

/** After something the operator did: their choice wins over a macro that is waiting, and showing an item may start one. */
export function afterAction(before: ShowState, after: ShowState, type: unknown, now: number, perform: Perform): ShowState {
  if (TAKES_A_SLIDE.has(type)) return itemShown(before, stopRun(after, 'Another slide was taken.'), [], now, perform)
  const next = keepOrigins(before, after, type)
  if (type === 'end_show') return stopRun(next, 'The show ended.')
  return type === 'clear_all' ? stopRun(next, 'The screens were cleared.') : next
}

/** Keeps the macros aimed at a Stage screen that gets a new name. */
export function renameInMacros(service: Service, from: string, to: string): Service {
  if (!service.macros) return service
  return { ...service, macros: service.macros.map((m) => ({
    ...m, steps: m.steps.map((s) => (s.do === 'stage_view' && s.screen?.toLowerCase() === from.toLowerCase() ? { ...s, screen: to } : s)),
  })) }
}

/** `input` as it will be kept: only the fields a macro has. */
function clean({ name, key, trigger, steps }: MacroInput): MacroInput {
  return {
    name: name.trim(), ...(key !== undefined && { key }), ...(trigger && { trigger: { on: trigger.on, itemId: trigger.itemId } }), steps,
  }
}

function saveProblem(input: MacroInput, others: Macro[], service: Service): string | null {
  if (!input.name) return 'Name the macro.'
  if (!input.steps.length) return 'Add at least one step.'
  if (others.some((m) => m.name.toLowerCase() === input.name.toLowerCase())) return 'That name is taken.'
  const onKey = input.key !== undefined && others.find((m) => m.key === input.key)
  if (onKey) return `Key ${input.key} already runs ${quoted(onKey.name)}.`
  const { trigger } = input
  const onEvent = trigger && others.find((m) => m.trigger?.on === trigger.on && m.trigger.itemId === trigger.itemId)
  if (trigger && onEvent) return `${quoted(onEvent.name)} already runs then: ${triggerText(trigger, service)}.`
  const blank = input.steps.findIndex((s) => s.do === 'lower_third' && isGraphicEmpty(s.content))
  return blank < 0 ? null : `Step ${blank + 1}: Add a title.`
}

type MacroAction = Extract<Action, { type: 'save_macro' | 'delete_macro' | 'stop_macro' | 'arm_macros' }>

export function applyMacro(state: ShowState, action: MacroAction): Applied {
  const saved = state.service.macros ?? []
  switch (action.type) {
    case 'save_macro': {
      const { macroId } = action
      if (macroId !== undefined && !saved.some((m) => m.id === macroId)) return { ok: false, error: 'No such macro.' }
      const input = clean(action.macro)
      const problem = saveProblem(input, saved.filter((m) => m.id !== macroId), state.service)
      if (problem) return { ok: false, error: problem }
      // Never the id of a deleted macro the schedule still names.
      const id = macroId ?? `macro-${1 + Math.max(0, ...[...saved.map((m) => m.id), ...scheduleMacroIds(state.service.schedule)].map((known) => Number(/^macro-(\d+)$/.exec(known)?.[1] ?? 0)))}`
      const macro = { id, ...input }
      const macros = macroId === undefined ? [...saved, macro] : saved.map((m) => (m.id === id ? macro : m))
      return { ok: true, state: { ...state, service: { ...state.service, macros } } }
    }
    case 'delete_macro': {
      const macros = saved.filter((m) => m.id !== action.macroId)
      if (macros.length === saved.length) return { ok: false, error: 'No such macro.' }
      const { macros: _old, ...rest } = state.service
      return { ok: true, state: { ...state, service: macros.length ? { ...rest, macros } : rest } }
    }
    case 'stop_macro': return { ok: true, state: stopRun(state, 'Stopped by the operator.') }
    default: {
      const next = action.armed ? state : stopRun(state, 'Auto was turned off.')
      return { ok: true, state: withMacros(next, { armed: action.armed }) }
    }
  }
}

/** Tries the macro on a copy of the show, with its waits skipped over. Nothing live changes. */
export function rehearse(state: ShowState, macro: MacroInput, now: number, perform: Perform): MacroRehearsal {
  let copy = state
  let after = 0
  let ok = true
  const steps = macro.steps.map((step): MacroRehearsal['steps'][number] => {
    const line = { text: stepText(step, state.service), after }
    if (step.do === 'wait') {
      after += step.seconds
      return line
    }
    const problem = stepProblem(step, copy)
    if (problem || !ok) {
      ok = false
      return problem ? { ...line, problem } : line
    }
    const idle = !actionsFor(step, copy).length
    const applied = performStep(copy, step, now + after * 1000, perform)
    if (!applied.ok) {
      ok = false
      return { ...line, problem: applied.error }
    }
    copy = applied.state
    return idle ? { ...line, note: step.do === 'stage_view' ? 'Already set.' : 'No music is playing now.' } : line
  })
  const snapshot = withHold(snapshotOf(copy.service, copy.changedAt, copy.appStyle, copy.video), copy)
  return { steps, ok, snapshot: { ...snapshot, transition: { kind: 'cut' } } }
}

export function macroViews(state: ShowState): Pick<ControlView, 'macros' | 'macroRun' | 'macrosArmed' | 'macroLog'> {
  const { service } = state
  const { run, armed, log } = state.macros
  const next = run?.steps[run.next]
  return {
    macros: (service.macros ?? []).map((macro): MacroView => {
      const { trigger } = macro
      const problem = trigger && triggerProblem(trigger, service)
      return {
        ...macro,
        lines: macro.steps.map((step) => {
          const why = stepProblem(step, state)
          return { text: stepText(step, service), ...(why && { problem: why }) }
        }),
        ...(trigger && { when: triggerText(trigger, service) }),
        ...(problem && { triggerProblem: problem }),
      }
    }),
    macroRun: run && next ? { macroId: run.macroId, name: run.name, resumeAt: run.resumeAt, next: stepText(next, service) } : null,
    macrosArmed: armed,
    macroLog: log,
  }
}

/** Whether `id` is free for a new item: not in the service, and not named by a macro or scheduled action whose item was deleted. */
export const isFreeId = (service: Service, id: string): boolean =>
  !service.items.some((i) => i.id === id) && !macroItemIds(service.macros).includes(id) && !scheduleItemIds(service.schedule).includes(id)
