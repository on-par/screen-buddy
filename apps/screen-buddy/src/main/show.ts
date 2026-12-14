import type { Action, DisplayInfo, Item, Layer, LayerKind, Screen, ScreenStatus, Service } from '../shared/model'
import { cuesOf, findCue, stepCue, type Cue } from './cues'
import { insertAfter, songFromLyrics, withSlideLines } from './songs'
import { applyStyle, isStyleAction } from './styling'
import type { LyricStyle } from '../shared/style'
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
  /** Number for the next item id ("song-3"). */
  nextItem: number
  /** The all-songs lyric style on this Mac (A1 "All songs"; kept in memory until the workspace file lands). */
  appStyle: LyricStyle
  /** The live video cue's clock, if one is live (A3). */
  video: VideoPlayback | null
}

export type Applied = { ok: true; state: ShowState } | { ok: false; error: string }

/** The next free number for a song id: one past the highest "song-N" in the service (a saved service keeps its ids). */
const nextSongNumber = (service: Service): number =>
  1 + Math.max(0, ...service.items.map((i) => Number(/^song-(\d+)$/.exec(i.id)?.[1] ?? 0)))

export function initialState(service: Service, world: World, now: number, appStyle: LyricStyle = {}, screens: Screen[] = []): ShowState {
  return {
    service,
    screens,
    lostSince: {},
    onAir: false,
    selectedItemId: service.items[0]?.id ?? null,
    world,
    notice: null,
    changedAt: now,
    nextScreen: screens.length + 1,
    nextItem: nextSongNumber(service),
    appStyle,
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

/** Clearing the Slide layer stops a playing video where it is; restoring brings it back paused (A3 §5.9). */
const pauseOnClear = (state: ShowState, slideCleared: boolean, now: number): Applied =>
  slideCleared && state.video?.playing ? applyMedia(state, { type: 'pause_video' }, now) : { ok: true, state }

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null
const isText = (value: unknown): value is string => typeof value === 'string'
const isTextList = (value: unknown): value is string[] => Array.isArray(value) && value.every(isText)
const LINES: unknown[] = [1, 2, 3, 4]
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
  add_song_from_lyrics: (a) =>
    isText(a['title']) &&
    isText(a['lyrics']) &&
    (a['linesPerSlide'] === undefined || LINES.includes(a['linesPerSlide'])) &&
    (a['after'] === undefined || isText(a['after'])),
  update_slide: (a) => isText(a['itemId']) && isText(a['slideId']) && isTextList(a['lines']),
  set_arrangement: (a) => isText(a['itemId']) && isTextList(a['sectionIds']),
  delete_item: (a) => isText(a['itemId']),
  set_lyric_style: isStyleAction,
  reset_lyric_style: isStyleAction,
  apply_style_to_all_songs: isStyleAction,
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
      return pauseOnClear(setCleared(state, [action.layer], action.type === 'clear_layer', now), action.type === 'clear_layer' && action.layer === 'slide', now)
    case 'clear_all':
      return pauseOnClear(setCleared(state, ['background', 'slide', 'lowerThird', 'overlay'], true, now), true, now)
    case 'add_song_from_lyrics':
      return addSong(state, action)
    case 'update_slide':
    case 'set_arrangement':
    case 'delete_item':
      return editItem(state, action, now)
    case 'set_lyric_style':
    case 'reset_lyric_style':
    case 'apply_style_to_all_songs': {
      const levels = applyStyle(state, action)
      if (typeof levels === 'string') return fail(levels)
      return { ok: true, state: { ...state, service: levels.service, appStyle: levels.appStyle, changedAt: now } }
    }
    case 'add_media':
    case 'set_item_background':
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

/** Spec 8 and AC 13: the song goes after the selected item (or `after`) and becomes the selected item. */
function addSong(state: ShowState, action: Extract<Action, { type: 'add_song_from_lyrics' }>): Applied {
  const id = `song-${state.nextItem}`
  const song = songFromLyrics(id, action.title, action.lyrics, action.linesPerSlide ?? 2)
  if (typeof song === 'string') return fail(song)
  const items = insertAfter(state.service.items, song, action.after ?? state.selectedItemId)
  return { ok: true, state: { ...state, service: { ...state.service, items }, selectedItemId: id, nextItem: state.nextItem + 1 } }
}

/**
 * Spec 8.5: a new arrangement changes play order only. The live slide stays live, at its place in the new order
 * nearest to where it was (a repeated section appears more than once); if its section is gone, nothing is live.
 */
function liveAfterReorder(live: Service['live'], before: Item, after: Item): Service['live'] {
  if (live.itemId !== before.id || live.cueIndex === null) return live
  const { cueIndex } = live
  const slideId = cuesOf(before)[cueIndex]?.slide.id
  const places = cuesOf(after).flatMap((c) => (c.slide.id === slideId ? [c.cueIndex] : []))
  const nearest = places.toSorted((a, b) => Math.abs(a - cueIndex) - Math.abs(b - cueIndex))[0]
  return nearest === undefined ? { itemId: null, cueIndex: null } : { itemId: before.id, cueIndex: nearest }
}

type ItemEdit = Extract<Action, { type: 'update_slide' | 'set_arrangement' | 'delete_item' }>

/** Edits of one item. A changed slide that is live reaches the screens at once. */
function editItem(state: ShowState, action: ItemEdit, now: number): Applied {
  const { items } = state.service
  const item = items.find((i) => i.id === action.itemId)
  if (!item) return fail('No such item.')
  const withItem = (next: Item | null, live = state.service.live): ShowState => ({
    ...state,
    service: { ...state.service, items: next ? items.map((i) => (i.id === item.id ? next : i)) : items.filter((i) => i !== item), live },
    changedAt: now,
  })
  switch (action.type) {
    case 'update_slide': {
      if (item.kind !== 'song') return fail('Only songs have lyrics to edit.')
      const lines = action.lines.map((l) => l.trim()).filter(Boolean)
      if (!lines.length) return fail('A slide needs at least one line.')
      const next = withSlideLines(item, action.slideId, lines)
      return next ? { ok: true, state: withItem(next) } : fail('No such slide.')
    }
    case 'set_arrangement': {
      if (item.kind !== 'song') return fail('Only songs have lyrics to edit.')
      if (!action.sectionIds.every((id) => item.sections.some((s) => s.id === id))) return fail('No such section.')
      const next = { ...item, arrangement: action.sectionIds }
      return { ok: true, state: withItem(next, liveAfterReorder(state.service.live, item, next)) }
    }
    default: {
      // delete_item
      const isLive = state.service.layers.some((l) => l.kind === 'slide' && l.content?.itemId === item.id)
      if (isLive && state.onAir) return fail('That item is on screen. Take another cue first.')
      const deleted = withItem(null, state.service.live.itemId === item.id ? { itemId: null, cueIndex: null } : state.service.live)
      const at = items.indexOf(item)
      const selectedItemId =
        state.selectedItemId === item.id ? (items[at + 1] ?? items[at - 1] ?? null)?.id ?? null : state.selectedItemId
      const service = isLive
        ? setLayer(deleted.service, 'slide', (l) => ({ kind: 'slide', content: null, cleared: l.cleared, opacity: l.opacity }))
        : deleted.service
      return { ok: true, state: { ...deleted, service, selectedItemId } }
    }
  }
}
