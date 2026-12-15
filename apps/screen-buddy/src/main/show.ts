import type { Action, DisplayInfo, Item, Layer, LayerKind, Screen, ScreenStatus, Service } from '../shared/model'
import { cuesOf, findCue, stepCue, type Cue } from './cues'
import { countdownTime, insertAfter, songFromLyrics, withSlideLines } from './songs'
import { applyStyle, isStyleAction } from './styling'
import type { LyricStyle } from '../shared/style'
import type { VideoPlayback } from '../shared/media'
import { applyMedia, backgroundFor, MEDIA_SHAPES, videoForCue } from './media/media-show'
import { notesDocOf, type NotesDoc } from '../shared/notes'

/** The connected displays and which one is the operator's: the display the control window is on. */
export interface World {
  displays: DisplayInfo[]
  operatorId: string
}

/** The whole show. Only `apply`, `syncWorld` and `withNotice` make a new one. */
export interface ShowState {
  undo: ItemEditState[]
  redo: ItemEditState[]
  service: Service
  screens: Screen[]
  /** When each lost screen lost its display (runtime only, spec 16). */
  lostSince: Record<string, number>
  onAir: boolean
  selectedItemId: string | null
  world: World
  /** The latest message for the operator; a new id means a new toast. `undo` offers Undo on it (spec 9.5). */
  notice: { id: number; text: string; undo?: boolean } | null
  /** Notes waiting in the review sheet (spec 9.5); never saved. A new id opens the sheet again. */
  review: { id: number; doc: NotesDoc } | null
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
    undo: [],
    redo: [],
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
    review: null,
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

const isNotesSlide = (s: unknown) => isRecord(s) && isTextList(s['lines']) && (s['reference'] === undefined || isText(s['reference']))
const isNotesSection = (s: unknown) => isRecord(s) && isText(s['name']) && Array.isArray(s['slides']) && s['slides'].every(isNotesSlide)
const isNotesItem = (i: unknown) =>
  isRecord(i) && isText(i['title']) && isTextList(i['notes']) && Array.isArray(i['sections']) && i['sections'].every(isNotesSection)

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
  add_countdown: (a) => isText(a['title']) && (a['after'] === undefined || isText(a['after'])),
  add_text_item: (a) => isText(a['title']) && isText(a['text']) && (a['after'] === undefined || isText(a['after'])),
  import_notes: (a) => isText(a['name']),
  close_notes: () => true,
  add_notes: (a) => Array.isArray(a['items']) && a['items'].every(isNotesItem) && (a['after'] === undefined || isText(a['after'])),
  add_song_from_lyrics: (a) =>
    isText(a['title']) &&
    isText(a['lyrics']) &&
    (a['linesPerSlide'] === undefined || LINES.includes(a['linesPerSlide'])) &&
    (a['after'] === undefined || isText(a['after'])),
  update_slide: (a) => isText(a['itemId']) && isText(a['slideId']) && isTextList(a['lines']),
  set_arrangement: (a) => isText(a['itemId']) && isTextList(a['sectionIds']),
  undo: () => true,
  redo: () => true,
  rename_item: (a) => isText(a['itemId']) && isText(a['title']),
  move_item: (a) => isText(a['itemId']) && (a['before'] === null || isText(a['before'])),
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
  if (action?.type === 'undo' || action?.type === 'redo') return travel(state, action.type, now)
  const result = perform(state, action, now)
  if (!result.ok || result.state.service.items === state.service.items) return result
  return { ok: true, state: { ...result.state, undo: [...state.undo.slice(-99), checkpoint(state)], redo: [] } }
}

interface ItemEditState {
  items: Item[]
  selectedItemId: string | null
}

function checkpoint(state: ShowState): ItemEditState {
  return { items: state.service.items, selectedItemId: state.selectedItemId }
}

function samePicture(current: Item, restored: Item | undefined): boolean {
  if (current.kind === 'media') return restored?.kind === 'media' && restored.slides === current.slides
  if (current.kind === 'countdown' || restored?.kind !== current.kind) return false
  return current.sections === restored.sections && current.style === restored.style && current.background === restored.background
}

function travel(state: ShowState, direction: 'undo' | 'redo', now: number): Applied {
  const target = state[direction].at(-1)
  if (!target) return fail('Nothing to ' + direction + '.')
  const other = direction === 'undo' ? 'redo' : 'undo'
  const { service } = state
  const showing = service.layers.find(l => l.kind === 'slide')?.content
  const current = service.items.find(i => i.id === showing?.itemId)
  const restored = target.items.find(i => i.id === showing?.itemId)
  if (state.onAir && current && !samePicture(current, restored)) return fail('That item is on screen. Take another cue first.')
  const live = current && restored ? liveAfterReorder(service.live, current, restored) : service.live
  const next = {
    ...state,
    [direction]: state[direction].slice(0, -1),
    [other]: [...state[other], checkpoint(state)],
    service: { ...service, items: target.items, live },
    selectedItemId: target.selectedItemId,
    changedAt: now,
  }
  if (current && !restored) {
    next.video = null
    next.service = setLayer({ ...next.service, live: { itemId: null, cueIndex: null } }, 'slide', l => ({ ...l, content: null }))
  }
  return { ok: true, state: next }
}

function perform(state: ShowState, action: Action | null, now: number): Applied {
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
    case 'add_countdown': {
      const time = countdownTime(action.seconds, action.until)
      if (!time) return fail('Choose a duration or a time.')
      return addItem(state, { kind: 'countdown', id: nextId(state, 'countdown'), title: action.title.trim() || 'Countdown', ...time }, action.after)
    }
    case 'add_text_item': {
      const text = action.text.trim().replace(/\r\n?/g, '\n')
      if (!text) return fail('Add some text first.')
      const id = nextId(state, 'text')
      const slides = text.split(/\n(?:[ \t]*\n)+/).map((block, i) => ({
        id: id + '-' + (i + 1), content: { type: 'text' as const, lines: block.split('\n') }, edited: false,
      }))
      return addItem(state, {
        kind: 'text', id, title: action.title.trim() || text.split('\n')[0] || 'Text',
        sections: [{ id, name: 'Text', slides }], arrangement: [id], themeId: 'deep',
      }, action.after)
    }
    case 'add_song_from_lyrics':
      return addSong(state, action)
    case 'import_notes': {
      // Spec 9.1, AC 69: opens the review sheet and adds nothing; only the operator's Add changes the service.
      const doc = notesDocOf(action)
      if (typeof doc === 'string') return fail(doc)
      return { ok: true, state: { ...state, review: { id: (state.review?.id ?? 0) + 1, doc } } }
    }
    case 'close_notes':
      return { ok: true, state: { ...state, review: null } }
    case 'add_notes':
      return addNotes(state, action)
    case 'update_slide':
    case 'set_arrangement':
    case 'move_item':
    case 'rename_item':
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
  return addItem(state, song, action.after)
}

/** Spec 9.5 Add: one text item per chosen draft item, after `after`; the first is selected and the toast offers Undo. */
function addNotes(state: ShowState, action: Extract<Action, { type: 'add_notes' }>): Applied {
  let next = state
  let after = action.after ?? state.selectedItemId ?? undefined
  let first: string | null = null
  let slides = 0
  const titles: string[] = []
  for (const input of action.items) {
    const id = nextId(next, 'text')
    const sections = input.sections.flatMap((section, s) => {
      const sectionId = `${id}-s${s + 1}`
      const made = section.slides.flatMap((slide, n) => {
        const lines = slide.lines.map((l) => l.trim()).filter(Boolean)
        if (!lines.length) return []
        return [{ id: `${sectionId}-${n + 1}`, content: { type: 'text' as const, lines }, edited: false, ...(slide.reference ? { reference: slide.reference } : {}) }]
      })
      return made.length ? [{ id: sectionId, name: section.name.trim() || 'Notes', slides: made }] : []
    })
    if (!sections.length) continue
    const item: Item = {
      kind: 'text', id, title: input.title.trim() || 'Notes', sections, arrangement: sections.map((s) => s.id), themeId: 'deep',
      ...(input.notes.length ? { notes: input.notes } : {}),
    }
    const added = addItem(next, item, after)
    if (!added.ok) return added
    next = added.state
    after = id
    first ??= id
    titles.push(item.title)
    slides += sections.reduce((n, s) => n + s.slides.length, 0)
  }
  if (!first) return fail('Choose at least one slide to add.')
  const text = `Added ${joinNames(titles)} · ${slides} ${slides === 1 ? 'slide' : 'slides'}`
  return { ok: true, state: { ...next, selectedItemId: first, review: null, notice: { id: (state.notice?.id ?? 0) + 1, text, undo: true } } }
}

function nextId(state: ShowState, kind: string): string {
  let n = state.service.items.length + 1
  while (state.service.items.some(i => i.id === kind + '-' + n)) n++
  return kind + '-' + n
}

function addItem(state: ShowState, item: Item, after?: string): Applied {
  const id = item.id
  const items = insertAfter(state.service.items, item, after ?? state.selectedItemId)
  return { ok: true, state: { ...state, service: { ...state.service, items }, selectedItemId: id, nextItem: item.kind === 'song' ? state.nextItem + 1 : state.nextItem } }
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

type ItemEdit = Extract<Action, { type: 'update_slide' | 'set_arrangement' | 'delete_item' | 'rename_item' | 'move_item' }>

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
    case 'rename_item': {
      const title = action.title.trim()
      if (title === item.title) return { ok: true, state }
      return title ? { ok: true, state: withItem({ ...item, title }) } : fail('Name the item.')
    }
    case 'move_item': {
      if (action.before === item.id) return { ok: true, state }
      const reordered = items.filter(i => i !== item)
      const index = action.before === null ? reordered.length : reordered.findIndex(i => i.id === action.before)
      if (index < 0) return fail('No such item.')
      reordered.splice(index, 0, item)
      return { ok: true, state: { ...state, service: { ...state.service, items: reordered } } }
    }
    case 'update_slide': {
      if (item.kind !== 'song' && item.kind !== 'text') return fail('Only songs have lyrics to edit.')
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
      return { ok: true, state: { ...deleted, service, selectedItemId, video: isLive ? null : deleted.video } }
    }
  }
}
