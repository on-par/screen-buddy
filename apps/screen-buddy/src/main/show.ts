import type { Action, DisplayInfo, Layer, LayerKind, Screen, ScreenStatus, Service } from '../shared/model'
import { findCue, stepCue, type Cue } from './cues'
import type { VideoPlayback } from '../shared/media'
import { applyMedia, backgroundFor, MEDIA_SHAPES, videoForCue } from './media/media-show'

/** The connected displays and which one is the operator's: the display the control window is on. */
export interface World {
  displays: DisplayInfo[]
  operatorId: string
}

/** The whole show. Only `apply`, `syncWorld` and `withNotice` make a new one. */
export interface ShowState {
  service: Service
  screens: Screen[]
  /** When each lost screen lost its display (runtime only, spec 16). */
  lostSince: Record<string, number>
  onAir: boolean
  selectedItemId: string | null
  world: World
  /** The latest message for the operator; a new id means a new toast. */
  notice: { id: number; text: string } | null
  /** When the visible content last changed. */
  changedAt: number
  nextScreen: number
  /** The live video cue's clock, if one is live (A3). */
  video: VideoPlayback | null
}

export type Applied = { ok: true; state: ShowState } | { ok: false; error: string }

export function initialState(service: Service, world: World, now: number): ShowState {
  return {
    service,
    screens: [],
    lostSince: {},
    onAir: false,
    selectedItemId: service.items[0]?.id ?? null,
    world,
    notice: null,
    changedAt: now,
    nextScreen: 1,
    video: null,
  }
}

/**
 * Spec 14.1/14.2: a display screen whose display is gone, or has become the operator's display, is lost.
 * Window screens are never lost. Only the same display id brings a screen back.
 */
export function statusOf(screen: Screen, state: Pick<ShowState, 'world' | 'onAir'>): ScreenStatus {
  if (screen.target.type === 'display') {
    const { id } = screen.target.displayKey
    const present = state.world.displays.some((d) => d.id === id)
    if (!present || id === state.world.operatorId) return 'lost'
  }
  return state.onAir ? 'live' : 'ready'
}

/** "Main", "Main and Lobby", "Main, Lobby and Stage". */
export const joinNames = (names: string[]): string =>
  `${names.slice(0, -1).join(', ')}${names.length > 1 ? ' and ' : ''}${String(names.at(-1))}`

/** A new toast for the operator. */
export const withNotice = (state: ShowState, text: string): ShowState => ({
  ...state,
  notice: { id: (state.notice?.id ?? 0) + 1, text },
})

/** Takes in a new display list: marks screens lost or back, with a toast for those that came back. */
export function syncWorld(state: ShowState, world: World, now: number): ShowState {
  const next = { ...state, world }
  const lostSince: Record<string, number> = {}
  const back: string[] = []
  for (const screen of state.screens) {
    const since = state.lostSince[screen.id]
    if (statusOf(screen, next) === 'lost') lostSince[screen.id] = since ?? now
    else if (since !== undefined) back.push(screen.name)
  }
  const synced = { ...next, lostSince }
  return back.length ? withNotice(synced, `${joinNames(back)} ${back.length === 1 ? 'is' : 'are'} back.`) : synced
}

const fail = (error: string): Applied => ({ ok: false, error })

/** The display as a screen target, or why it cannot carry `screenId` (or a new screen) (spec 14.2.7). */
function displayTarget(state: ShowState, displayId: string, screenId?: string): Screen['target'] | string {
  const d = state.world.displays.find((x) => x.id === displayId)
  if (!d) return 'That display is not connected.'
  if (displayId === state.world.operatorId) return 'That is the operator display.'
  const user = state.screens.find(
    (s) => s.id !== screenId && s.target.type === 'display' && s.target.displayKey.id === displayId,
  )
  if (user) return `Used by ${user.name}`
  return { type: 'display', displayKey: { id: d.id, label: d.label, width: d.bounds.width, height: d.bounds.height } }
}

const setLayer = (service: Service, kind: LayerKind, change: (layer: Layer) => Layer): Service => ({
  ...service,
  layers: service.layers.map((l) => (l.kind === kind ? change(l) : l)),
})

/** Spec 13.5: the cue goes on the Slide layer; entering another item also brings that item's background. */
function goToCue(state: ShowState, cue: Cue, now: number): ShowState {
  let service: Service = { ...state.service, live: { itemId: cue.itemId, cueIndex: cue.cueIndex } }
  service = setLayer(service, 'slide', (l) => ({
    kind: 'slide',
    content: { itemId: cue.itemId, slideId: cue.slide.id },
    cleared: false,
    opacity: l.opacity,
  }))
  const item = service.items.find((i) => i.id === cue.itemId)
  const background = backgroundFor(service, item)
  if (background && state.service.live.itemId !== cue.itemId) {
    service = setLayer(service, 'background', (l) => ({ kind: 'background', content: background, cleared: false, opacity: l.opacity }))
  }
  const video = videoForCue(item, cue.slide.id, now)
  return { ...state, service, selectedItemId: cue.itemId, changedAt: now, video }
}

const setCleared = (state: ShowState, kinds: LayerKind[], cleared: boolean, now: number): ShowState => ({
  ...state,
  service: { ...state.service, layers: state.service.layers.map((l) => (kinds.includes(l.kind) ? { ...l, cleared } : l)) },
  changedAt: now,
})

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null
const isText = (value: unknown): value is string => typeof value === 'string'
const LAYER_KINDS: unknown[] = ['background', 'slide', 'lowerThird', 'overlay'] satisfies LayerKind[]

function isTarget(target: unknown): boolean {
  return isRecord(target) && (target['type'] === 'window' || (target['type'] === 'display' && isText(target['displayId'])))
}

/** The fields each action needs. Actions arrive over IPC (and later the API), so none is trusted before it is checked. */
const SHAPES: Record<Action['type'], (action: Record<string, unknown>) => boolean> = {
  add_screen: (a) => isText(a['name']) && isTarget(a['target']),
  assign_display: (a) => isText(a['screenId']) && isText(a['displayId']),
  reconnect: (a) => isText(a['screenId']),
  go_live: () => true,
  end_show: () => true,
  select_item: (a) => isText(a['itemId']),
  go_to_cue: (a) => isText(a['itemId']) && Number.isInteger(a['cueIndex']),
  next: () => true,
  prev: () => true,
  clear_layer: (a) => LAYER_KINDS.includes(a['layer']),
  restore_layer: (a) => LAYER_KINDS.includes(a['layer']),
  clear_all: () => true,
  ...MEDIA_SHAPES,
}
const SHAPE_OF = new Map<unknown, (action: Record<string, unknown>) => boolean>(Object.entries(SHAPES))

const isAction = (value: unknown): value is Action => isRecord(value) && SHAPE_OF.get(value['type'])?.(value) === true

/** The one action layer: every change to the show goes through here, whichever door it came in by. */
export function apply(state: ShowState, input: unknown, now: number): Applied {
  const action = isAction(input) ? input : null
  switch (action?.type) {
    case 'add_screen': {
      const name = action.name.trim()
      if (!name) return fail('Name the screen.')
      if (state.screens.some((s) => s.name.toLowerCase() === name.toLowerCase())) return fail('That name is taken.')
      const target = action.target.type === 'display' ? displayTarget(state, action.target.displayId) : { type: 'window' as const }
      if (typeof target === 'string') return fail(target)
      const screen: Screen = { id: `screen-${state.nextScreen}`, name, layout: 'full', target }
      return { ok: true, state: { ...state, screens: [...state.screens, screen], nextScreen: state.nextScreen + 1 } }
    }
    case 'assign_display': {
      if (!state.screens.some((s) => s.id === action.screenId)) return fail('No such screen.')
      const target = displayTarget(state, action.displayId, action.screenId)
      if (typeof target === 'string') return fail(target)
      const screens = state.screens.map((s) => (s.id === action.screenId ? { ...s, target } : s))
      const lostSince = Object.fromEntries(Object.entries(state.lostSince).filter(([id]) => id !== action.screenId))
      return { ok: true, state: { ...state, screens, lostSince } }
    }
    case 'reconnect': {
      const screen = state.screens.find((s) => s.id === action.screenId)
      if (!screen) return fail('No such screen.')
      if (statusOf(screen, state) === 'lost') return fail(`Still can't find ${screen.name}'s display.`)
      return { ok: true, state }
    }
    case 'go_live':
      if (!state.screens.length) return fail('Add a screen first')
      return { ok: true, state: { ...state, onAir: true } }
    case 'end_show':
      return { ok: true, state: { ...state, onAir: false } }
    case 'select_item':
      if (!state.service.items.some((i) => i.id === action.itemId)) return fail('No such item.')
      return { ok: true, state: { ...state, selectedItemId: action.itemId } }
    case 'go_to_cue': {
      const cue = findCue(state.service, action)
      return cue ? { ok: true, state: goToCue(state, cue, now) } : fail('No such cue.')
    }
    case 'next':
    case 'prev': {
      const cue = stepCue(state.service, state.selectedItemId, action.type === 'next' ? 1 : -1)
      if (!cue) return fail(action.type === 'next' ? 'End of service' : 'Start of service')
      return { ok: true, state: goToCue(state, cue, now) }
    }
    case 'clear_layer':
    case 'restore_layer':
      return { ok: true, state: setCleared(state, [action.layer], action.type === 'clear_layer', now) }
    case 'clear_all':
      return { ok: true, state: setCleared(state, ['background', 'slide', 'lowerThird', 'overlay'], true, now) }
    case 'add_media':
    case 'set_default_background':
    case 'play_video':
    case 'pause_video':
    case 'seek_video':
    case 'restart_video':
    case 'set_cue_video':
      return applyMedia(state, action, now)
    default:
      return fail('Unknown action.')
  }
}
