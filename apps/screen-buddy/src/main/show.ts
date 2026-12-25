import { basename } from 'node:path'
import { messageOn, stageMessageFor, type StageMessage } from './stage'
import { isStageFields } from '../shared/stage'
import { isStreamFields } from '../shared/stream'
import { RelinkMedia } from './media/check-service'
import { keepArrangement } from '../shared/lyrics'
import { graphicFor, isGraphicAction, pauseCountdown, saveLowerThird } from './graphics'
import { applyDesign, DESIGN_SHAPES } from './designs'
import { STARTER_THEMES, type Theme } from '../shared/design'
import { isLowerThird } from './overlays'
import { isOpacity, screenNameError } from '../shared/model'
import type { Hold, Logo } from '../shared/hold'
import type { Action, DisplayInfo, Item, SongItem, Layer, LayerKind, LowerThird, SavedLowerThird, Screen, ScreenStatus, Service, Slide } from '../shared/model'
import { cuesOf, findCue, stepCue, type Cue } from './cues'
import { songIdentity, keepLooks, catalogSong, copySong, countdownTime, insertAfter, keepsLines, librarySlides, sameSplit, songFromLyrics, withoutSlide, withSlideLines, withSlides } from './songs'
import { slideText } from '../shared/slide-draft'
import type { Group } from '../shared/groups'
import { applyStyle, isStyleAction } from './styling'
import type { LyricStyle } from '../shared/style'
import { pageName, retitled } from '../shared/deck'
import type { BackgroundSpec, MediaItem, MusicPlayback, VideoPlayback } from '../shared/media'
import { applyMedia, backgroundFor, backgroundUnder, endOfCue, followBackground, isAudioCue, MEDIA_SHAPES, returningBackground, sameBackground, shownBackground, videoForCue } from './media/media-show'
import { settleMusic } from './media/music'
import { applyGroup, moveItem, placeAdded, startItemId, withGroups } from './groups'
import { isMacroInput, macroItemIds, type MacroInput, type MacroRehearsal } from '../shared/macro'
import { afterAction, applyMacro, isFreeId, MacroDue, MediaEnded, mediaEnded, noMacros, rehearse, renameInMacros, resumeMacro, runMacro, TimerFinished, timerFinished, type MacroState } from './macros'
import { isDate, isScheduleInput, scheduleItemIds, type ScheduleRecord, type ScheduleRehearsal } from '../shared/schedule'
import { applySchedule, endRuns, rehearseDay, reportMissed, runDue, ScheduleDue, settleSchedule } from './schedule'
import { findPassage } from './bible'
import { notesDocOf, type NotesDoc } from '../shared/notes'
import type { AskView } from '../shared/view'
import { EXTENSION, fileText, openError, type Extra, type OpenError, type Opened } from './service-file'
import { emptyService, serviceFromTemplate } from './songs'
import { sampleService } from './sample-service'
import { isLogo } from './hold'
import type { SpellingPlace } from '../shared/check-service'
import { fixSpelling, isFixAction, liveWords } from './spelling-texts'
import { wordKey } from '../shared/spelling'
import { markUnverified, reviewed, reviewedCopy, type Author } from './unverified'
import { isCredits } from './saved'

/** The connected displays and which one is the operator's: the display the control window is on. */
export interface World {
  displays: DisplayInfo[]
  operatorId: string
}

/** The whole show. Only `apply`, `syncWorld` and `withNotice` make a new one. */
export interface ShowState {
  documentId: number
  undo: Edit[]
  redo: Edit[]
  service: Service
  library: SongItem[]
  /** Lower thirds saved on this Mac, for any service. */
  lowerThirds: SavedLowerThird[]
  /** The looks saved on this Mac for slides (issue 18). */
  themes: Theme[]
  screens: Screen[]
  /** When each lost screen lost its display (runtime only, spec 16). */
  outputStatus: Record<string, 'opening' | 'error'>
  missing: string[]
  /** Stream screens the operator stopped; the end of the show clears it (runtime only). */
  stoppedStreams: string[]
  lostSince: Record<string, number>
  onAir: boolean
  selectedItemId: string | null
  /** The section last selected; it counts only while no item is selected (`selectedGroup`). */
  selectedGroupId: string | null
  world: World
  /** The latest message for the operator; a new id means a new toast. `undo` offers Undo on it (spec 9.5). */
  notice: { id: number; text: string; undo?: boolean } | null
  /** Notes waiting in the review sheet (spec 9.5); never saved. A new id opens the sheet again. */
  review: { id: number; doc: NotesDoc } | null
  /** The private message on Stage screens (issue 17); never saved, never on a Full screen. */
  stageMessage: StageMessage | null
  /** When the visible content last changed. */
  changedAt: number
  nextScreen: number
  /** Number for the next item id ("song-3"). */
  nextItem: number
  /** The all-songs lyric style on this Mac (A1 "All songs"; kept in memory until the workspace file lands). */
  appStyle: LyricStyle
  /** The live video cue's clock, if one is live (A3). */
  video: VideoPlayback | null
  /** What covers the audience screens, if anything; never saved. */
  hold: Hold | null
  /** The logo image for this Mac (Settings). */
  logo: Logo | null
  /** The background that returns when the shown slide's own media is taken off (runtime only). */
  backgroundUnder?: BackgroundSpec | null
  /** The music bed: it plays on while cues change. */
  music: MusicPlayback | null
  /** Macros under way and their history (issue 20); never saved. */
  macros: MacroState
  /** Up to when the schedule has been dealt with (issue 21, runtime only). */
  schedule: { checkedAt: number }
  /** How scheduled actions went, newest first. Kept on this Mac, so none runs twice. */
  scheduleLog: ScheduleRecord[]
  /** The `.screenbuddy` file this service belongs to (null: not saved yet), its text as last read or written, and the fields this app does not know. */
  file: { path: string | null; saved: string; extra: Extra }
  /** Service files opened or saved, newest first. */
  recent: string[]
  /** Names of the service templates in the data folder. */
  templates: string[]
  /** The question the control window is asking, if any (restore, quit, can't open). */
  ask: AskView | null
}

/** `state` on a failure: a macro stopped part way, and this is where it left the show. */
export type Applied = { ok: true; state: ShowState } | { ok: false; error: string; detail?: string; state?: ShowState }

/** Reads and checks a service file (service-file.ts); main passes the real one, tests a fake. */
export type OpenFile = (path: string) => Opened | OpenError

/** Unsaved changes: the service no longer matches its file as last read or written (13.11 title dot). */
export const isDirty = (state: Pick<ShowState, 'service' | 'file'>): boolean =>
  fileText(state.service, state.file.path, state.file.extra) !== state.file.saved

/** The next free number for a song id: one past the highest "song-N" in the service, its macros or its schedule (a saved service keeps its ids). */
const nextSongNumber = (service: Service): number =>
  1 + Math.max(0, ...[...service.items.map((i) => i.id), ...macroItemIds(service.macros), ...scheduleItemIds(service.schedule)].map((id) => Number(/^song-(\d+)$/.exec(id)?.[1] ?? 0)))

export function initialState(service: Service, world: World, now: number, appStyle: LyricStyle = {}, screens: Screen[] = [], library: SongItem[] = [], lowerThirds: SavedLowerThird[] = [], themes: Theme[] = STARTER_THEMES): ShowState {
  const links = new Map(library.map(song => [song.id, song.id]))
  const items = service.items.map(item => {
    if (item.kind !== 'song') return item
    const known = item.libraryId && links.get(item.libraryId)
    if (known) return { ...item, libraryId: known }
    const entry = catalogSong(library, item)
    if (item.libraryId) links.set(item.libraryId, entry.song.libraryId)
    library = entry.library
    return entry.song
  })
  const linked = { ...service, items }
  return {
    documentId: 0,
    service: linked,
    file: { path: null, saved: fileText(linked, null), extra: {} },
    recent: [],
    templates: [],
    ask: null,
    library,
    lowerThirds,
    themes,
    screens,
    undo: [],
    redo: [],
    outputStatus: {},
    missing: screens.map(s => s.id),
    stoppedStreams: [],
    lostSince: {},
    onAir: false,
    selectedItemId: service.items[0]?.id ?? null,
    selectedGroupId: service.groups?.[0]?.id ?? null,
    world,
    notice: null,
    changedAt: now,
    nextScreen: screens.length + 1,
    nextItem: nextSongNumber(service),
    appStyle,
    video: null,
    music: null,
    macros: noMacros(),
    schedule: { checkedAt: now },
    scheduleLog: [],
    review: null,
    hold: null,
    logo: null,
    stageMessage: null,
  }
}

/**
 * Spec 14.1/14.2: a display screen whose display is gone, or has become the operator's display, is lost.
 * Window screens are never lost, and nor is a stream the operator stopped.
 */
export function statusOf(screen: Screen, state: Pick<ShowState, 'world' | 'onAir' | 'missing' | 'outputStatus' | 'stoppedStreams'>): ScreenStatus {
  if (screen.layout === 'stream' && state.stoppedStreams.includes(screen.id)) return 'stopped'
  if (screen.target.type === 'display') {
    const { id } = screen.target.displayKey
    const present = state.world.displays.some((d) => d.id === id)
    if (!present || id === state.world.operatorId) return state.missing.includes(screen.id) ? 'missing' : 'lost'
  }
  return state.onAir ? state.outputStatus[screen.id] ?? 'live' : 'ready'
}

/** "Main", "Main and Lobby", "Main, Lobby and Stage". */
export const joinNames = (names: string[]): string =>
  `${names.slice(0, -1).join(', ')}${names.length > 1 ? ' and ' : ''}${String(names.at(-1))}`

/** A new toast for the operator. */
export const withNotice = (state: ShowState, text: string): ShowState => ({
  ...state,
  notice: { id: (state.notice?.id ?? 0) + 1, text },
})

function displayKey(display: DisplayInfo) {
  const { id, label, bounds, scaleFactor = 1 } = display
  return { id, label, width: Math.round(bounds.width * scaleFactor), height: Math.round(bounds.height * scaleFactor) }
}

/** Prefer exact IDs. Never guess between identical projectors or take another screen's output. */
function matchScreens(screens: Screen[], world: World): Screen[] {
  const claimed = new Set(screens.flatMap(s => s.target.type === 'display' ? [s.target.displayKey.id] : []))
  const displays = world.displays.map(displayKey)
  const present = new Set(displays.map(d => d.id))
  const unresolved = screens.flatMap(s => s.target.type === 'display' && !present.has(s.target.displayKey.id)
    ? [s.target.displayKey] : [])
  if (!unresolved.length) return screens
  const matched = screens.map((screen): Screen => {
    if (screen.target.type === 'window') return screen
    const key = screen.target.displayKey
    if (!unresolved.includes(key) || !key.label) return screen
    const same = (d: typeof key) => d.label === key.label && d.width === key.width && d.height === key.height
    if (unresolved.filter(same).length !== 1) return screen
    const free = displays.filter(d => same(d) && d.id !== world.operatorId && !claimed.has(d.id))
    const one = free[0]
    if (free.length !== 1 || !one) return screen
    return { ...screen, target: { type: 'display', displayKey: one } }
  })
  return matched.some((screen, index) => screen !== screens[index]) ? matched : screens
}

/** Takes in a new display list: marks screens lost or back, with a toast for those that came back. */
export function syncWorld(state: ShowState, world: World, now: number): ShowState {
  const next = { ...state, world, screens: matchScreens(state.screens, world) }
  const lostSince: Record<string, number> = {}
  const back: string[] = []
  const missing: string[] = []
  for (const screen of next.screens) {
    const since = state.lostSince[screen.id]
    // A stopped stream raises no alarm, but where its display is stays known for when it starts again.
    const stopped = statusOf(screen, next) === 'stopped'
    const status = statusOf(screen, { ...next, stoppedStreams: [] })
    if (status === 'missing') missing.push(screen.id)
    else if (status === 'lost') lostSince[screen.id] = since ?? now
    else if (since !== undefined && !stopped) back.push(screen.name)
  }
  const outputStatus = { ...state.outputStatus }
  for (const id of [...missing, ...Object.keys(lostSince)]) delete outputStatus[id]
  const synced = { ...next, lostSince, missing, outputStatus }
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
  return { type: 'display', displayKey: displayKey(d) }
}

const setLayer = (service: Service, kind: LayerKind, change: (layer: Layer) => Layer): Service => ({
  ...service,
  layers: service.layers.map((l) => (l.kind === kind ? change(l) : l)),
})

/** Spec 13.5: the cue goes on the Slide layer; entering another item, or a slide with a different one, also brings its background. */
function goToCue(state: ShowState, cue: Cue, now: number): ShowState {
  let service: Service = { ...state.service, live: { itemId: cue.itemId, cueIndex: cue.cueIndex } }
  service = setLayer(service, 'slide', (l) => ({
    kind: 'slide',
    content: { itemId: cue.itemId, slideId: cue.slide.id },
    cleared: false,
    opacity: l.opacity,
  }))
  const item = service.items.find((i) => i.id === cue.itemId)
  const background = backgroundFor(service, item, cue.slide)
  if (background && (state.service.live.itemId !== cue.itemId || !sameBackground(background, shownBackground(state.service)))) {
    service = setLayer(service, 'background', (l) => ({ kind: 'background', content: background, cleared: false, opacity: l.opacity }))
  } else if (!background) {
    // Media on a song's slide stays with that slide: a cue that brings none keeps the song's own background instead.
    const returning = returningBackground(state.service)
    if (returning) service = setLayer(service, 'background', (l) => (l.kind === 'background' ? { ...l, content: returning } : l))
  }
  const video = videoForCue(item, cue.slide.id, now, state.onAir)
  return { ...state, service, selectedItemId: cue.itemId, changedAt: now, video, backgroundUnder: backgroundUnder(state) }
}

const setCleared = (state: ShowState, kinds: LayerKind[], cleared: boolean, now: number): ShowState => ({
  ...state,
  service: { ...state.service, layers: state.service.layers.map((l) => (kinds.includes(l.kind) ? { ...l, cleared } : l)) },
  changedAt: now,
})

/** Clearing the Slide layer stops a playing video where it is; restoring brings it back paused (A3 §5.9). */
const pauseOnClear = (state: ShowState, slideCleared: boolean, now: number): Applied =>
  slideCleared && state.video && (state.video.playing || state.video.queued) ? applyMedia(state, { type: 'pause_video' }, now) : { ok: true, state }

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null
const isText = (value: unknown): value is string => typeof value === 'string'
const isTextList = (value: unknown): value is string[] => Array.isArray(value) && value.every(isText)
const LAYOUTS: unknown[] = ['full', 'stage', 'stream'] satisfies Screen['layout'][]
const LINES: unknown[] = [1, 2, 3, 4]
const LAYER_KINDS: unknown[] = ['background', 'slide', 'lowerThird', 'overlay'] satisfies LayerKind[]

const isNotesSlide = (s: unknown) => isRecord(s) && isTextList(s['lines']) && (s['reference'] === undefined || isText(s['reference']))
const isNotesSection = (s: unknown) => isRecord(s) && isText(s['name']) && Array.isArray(s['slides']) && s['slides'].every(isNotesSlide)
const isNotesItem = (i: unknown) =>
  isRecord(i) && isText(i['title']) && isTextList(i['notes']) && Array.isArray(i['sections']) && i['sections'].every(isNotesSection)

const isSectionEdit = (s: unknown) => isRecord(s) && isText(s['id']) && Array.isArray(s['slides']) &&
  s['slides'].every((slide) => isRecord(slide) && isTextList(slide['lines']) && (slide['id'] === undefined || isText(slide['id'])) &&
    (slide['copyOf'] === undefined || isText(slide['copyOf'])))

function isTarget(target: unknown): boolean {
  return isRecord(target) && (target['type'] === 'window' || (target['type'] === 'display' && isText(target['displayId'])))
}

/** The fields each action needs. Actions arrive over IPC (and later the API), so none is trusted before it is checked. */
const validSongScope = (value: unknown) => value === undefined || value === 'service' || value === 'library'
/** What `apply_edits` may hold: edits of items, which one checkpoint can undo together. */
const EDITS = new Set<unknown>([
  'add_countdown', 'add_text_item', 'add_library_song', 'add_song_from_lyrics', 'edit_lyrics', 'update_slide', 'set_arrangement',
  'rename_item', 'move_item', 'delete_item', 'set_item_background',
] satisfies Action['type'][])
const SHAPES: Record<Action['type'], (action: Record<string, unknown>) => boolean> = {
  add_screen: (a) => (a['layout'] === undefined || LAYOUTS.includes(a['layout'])) && isText(a['name']) && isTarget(a['target']),
  assign_display: (a) => isText(a['screenId']) && (a['displayId'] === null || isText(a['displayId'])),
  remove_screen: a => isText(a['screenId']),
  rename_screen: a => isText(a['screenId']) && isText(a['name']),
  set_screen_layout: a => isText(a['screenId']) && LAYOUTS.includes(a['layout']),
  set_stage_fields: a => isText(a['screenId']) && isStageFields(a['fields']),
  set_stream_fields: a => isText(a['screenId']) && isStreamFields(a['fields']),
  set_stream_running: a => isText(a['screenId']) && typeof a['running'] === 'boolean',
  set_stage_message: a => isText(a['text']) && (a['screenId'] === null || isText(a['screenId'])) &&
    (a['seconds'] === undefined || (typeof a['seconds'] === 'number' && a['seconds'] > 0 && a['seconds'] <= 86_400)),
  clear_stage_message: () => true,
  reconnect: (a) => isText(a['screenId']),
  set_transition: a => (a['kind'] === 'cut' || a['kind'] === 'fade') &&
    (a['seconds'] === undefined || (typeof a['seconds'] === 'number' && a['seconds'] >= 0 && a['seconds'] <= 2)),
  go_live: () => true,
  end_show: () => true,
  select_item: (a) => isText(a['itemId']),
  go_to_cue: (a) => isText(a['itemId']) && Number.isInteger(a['cueIndex']),
  next: () => true,
  prev: () => true,
  set_layer_content: isGraphicAction,
  save_lower_third: a => (a['id'] === undefined || isText(a['id'])) && isLowerThird(a['content']),
  delete_lower_third: a => isText(a['id']),
  set_countdown_paused: a => typeof a['paused'] === 'boolean',
  clear_layer: (a) => LAYER_KINDS.includes(a['layer']),
  set_layer_opacity: a => LAYER_KINDS.includes(a.layer) && isOpacity(a.opacity),
  restore_layer: (a) => LAYER_KINDS.includes(a['layer']),
  clear_all: () => true,
  set_hold: a => a['hold'] === null || a['hold'] === 'black' || a['hold'] === 'logo',
  set_logo: a => a['file'] === null || isLogo(a['file']),

  add_countdown: (a) => isText(a['title']) && (a['after'] === undefined || isText(a['after'])),
  add_text_item: (a) => isText(a['title']) && isText(a['text']) && (a['after'] === undefined || isText(a['after'])),
  import_notes: (a) => isText(a['name']),
  close_notes: () => true,
  add_notes: (a) => Array.isArray(a['items']) && a['items'].every(isNotesItem) && (a['after'] === undefined || a['after'] === null || isText(a['after'])),
  add_scripture: (a) => isText(a['reference']) && (a['after'] === undefined || isText(a['after'])),
  add_library_song: (a) => isText(a['libraryId']),
  add_song_from_lyrics: (a) =>
    isText(a['title']) &&
    isText(a['lyrics']) &&
    (a['linesPerSlide'] === undefined || LINES.includes(a['linesPerSlide'])) &&
    (a['after'] === undefined || isText(a['after'])),
  import_songs: (a) => Array.isArray(a['songs']) && a['songs'].length > 0 && a['songs'].every((song: unknown) => isRecord(song) &&
    isText(song['title']) && isText(song['lyrics']) && LINES.includes(song['linesPerSlide']) &&
    (song['credits'] === undefined || isCredits(song['credits']))),
  edit_lyrics: (a) => (a['scope'] === 'service' || a['scope'] === 'library') && isText(a['itemId']) &&
    isText(a['lyrics']) && LINES.includes(a['linesPerSlide']),
  apply_edits: (a) => (a['from'] === null || isText(a['from'])) && (a['fromGroup'] === undefined || a['fromGroup'] === null || isText(a['fromGroup'])) && Array.isArray(a['actions']) && a['actions'].every((one) => isRecord(one) && EDITS.has(one['type'])),
  update_slide: (a) => validSongScope(a['scope']) && isText(a['itemId']) && isText(a['slideId']) && isTextList(a['lines']),
  delete_slide: (a) => isText(a['itemId']) && isText(a['slideId']),
  fix_spelling: isFixAction,
  mark_lyrics_reviewed: (a) => isText(a['itemId']) && (a['slideIds'] === undefined || isTextList(a['slideIds'])),
  ignore_word: (a) => isText(a['word']) && a['word'].trim() !== '',
  edit_slides: (a) => validSongScope(a['scope']) && isText(a['itemId']) && Array.isArray(a['sections']) && a['sections'].every(isSectionEdit),
  set_arrangement: (a) => validSongScope(a['scope']) && isText(a['itemId']) && isTextList(a['sectionIds']),
  undo: () => true,
  redo: () => true,
  rename_item: (a) => validSongScope(a['scope']) && isText(a['itemId']) && isText(a['title']),
  move_item: (a) => isText(a['itemId']) && (a['before'] === null || isText(a['before'])) &&
    (a['groupId'] === undefined || a['groupId'] === null || isText(a['groupId'])),
  select_group: (a) => isText(a['groupId']),
  add_group: (a) => isText(a['name']) && (a['from'] === undefined || isText(a['from'])),
  rename_group: (a) => isText(a['groupId']) && isText(a['name']),
  move_group: (a) => isText(a['groupId']) && (a['before'] === null || isText(a['before'])),
  delete_group: (a) => isText(a['groupId']),
  add_slot: (a) => isText(a['title']) && (a['after'] === undefined || isText(a['after'])),
  delete_item: (a) => isText(a['itemId']),
  set_lyric_style: isStyleAction,
  reset_lyric_style: isStyleAction,
  apply_style_to_all_songs: isStyleAction,
  create_service: (a) => isText(a['name']) && (a['discard'] === undefined || typeof a['discard'] === 'boolean') &&
    (a['sample'] === undefined || typeof a['sample'] === 'boolean'),
  open_service: (a) => isText(a['path']) && (a['discard'] === undefined || typeof a['discard'] === 'boolean') &&
    (a['template'] === undefined || typeof a['template'] === 'boolean'),
  ...DESIGN_SHAPES,
  save_macro: a => (a['macroId'] === undefined || isText(a['macroId'])) && isMacroInput(a['macro']),
  delete_macro: a => isText(a['macroId']),
  run_macro: a => isText(a['macroId']),
  stop_macro: () => true,
  arm_macros: a => typeof a['armed'] === 'boolean',
  save_scheduled: a => (a['scheduleId'] === undefined || isText(a['scheduleId'])) && isScheduleInput(a['event']),
  delete_scheduled: a => isText(a['scheduleId']),
  skip_scheduled: a => isText(a['scheduleId']) && isDate(a['date']) && typeof a['skip'] === 'boolean',
  ...MEDIA_SHAPES,
}
const SHAPE_OF = new Map<unknown, (action: Record<string, unknown>) => boolean>(Object.entries(SHAPES))

/** Whether the show has this action, whatever its fields say. */
export const knowsAction = (type: string): boolean => SHAPE_OF.has(type)

const isAction = (value: unknown): value is Action => isRecord(value) && SHAPE_OF.get(value['type'])?.(value) === true

// Only a native import can supply file references. IPC cannot construct this action.
export class ImportPresentation {
  readonly type = 'import_presentation'
  constructor(readonly service: Service, readonly discard = false) {}
}

/** A timed lower third's time is up. Only the show makes one, and it hides only the content it was timed for. */
export class HideLowerThird {
  constructor(readonly content: LowerThird) {}
}

const cannotRead: OpenFile = () => openError('READ_FAILED')

// These change no lyrics by hand: a library copy, a review, a step back in history or another service keep the marks they have.
// `apply_edits` marks its edits one by one, so a reviewed library song among them stays reviewed.
const KEEPS_MARKS: ReadonlySet<unknown> = new Set(['apply_edits', 'add_library_song', 'mark_lyrics_reviewed', 'undo', 'redo', 'create_service', 'open_service', 'import_presentation'])

/**
 * The one action layer: every change to the show goes through here, whichever door it came in by. `by` is who asks:
 * lyrics the assistant creates or edits stay marked unverified until the operator reviews them.
 */
export function apply(state: ShowState, input: unknown, now: number, open: OpenFile = cannotRead, by: Author = 'operator'): Applied {
  const applied = applyInput(state, input, now, open, by)
  return applied.state ? { ...applied, state: settleSchedule(applied.state) } : applied
}

function applyInput(state: ShowState, input: unknown, now: number, open: OpenFile, by: Author): Applied {
  if (input instanceof ScheduleDue) return { ok: true, state: runDue(state, input.at, performOne) }
  if (input instanceof MacroDue) return { ok: true, state: resumeMacro(state, input, now, performOne) }
  if (input instanceof TimerFinished) return { ok: true, state: timerFinished(state, input, now, performOne) }
  if (input instanceof MediaEnded) return mediaEnded(state, input, atEnd(state, input), now, performOne)
  if (isAction(input) && input.type === 'run_macro') return runMacro(state, input.macroId, now, performOne)
  const result = performOne(state, input, now, open, by)
  return result.ok ? { ok: true, state: afterAction(state, result.state, isRecord(input) && input['type'], now, performOne) } : result
}

/** One action by itself: what a macro step uses, so a step never sets off another macro. */
function performOne(state: ShowState, input: unknown, now: number, open: OpenFile = cannotRead, by: Author = 'operator'): Applied {
  const type = isRecord(input) ? input['type'] : null
  if (type === 'mark_lyrics_reviewed' && by === 'assistant') return fail('Only the operator can mark lyrics reviewed.')
  const applied = applyAction(state, input, now, open, by)
  const result = applied.ok ? settleMusic(state, applied.state, now) : applied
  if (!result.ok || KEEPS_MARKS.has(type)) return result
  const items = markUnverified(state.service.items, result.state.service.items, by)
  const library = markUnverified(state.library, result.state.library, by)
  if (items === result.state.service.items && library === result.state.library) return result
  return { ok: true, state: { ...result.state, library, service: { ...result.state.service, items } } }
}

/** What a finished media cue does by its own At end setting: nothing when it holds the last frame. */
function atEnd(state: ShowState, { video }: MediaEnded): Action | null {
  const { service } = state
  const mode = endOfCue(service, video)
  if (mode === 'clear') return { type: 'clear_layer', layer: 'slide' }
  if (mode !== 'advance') return null
  return { type: stepCue(service, startItemId(state), 1) ? 'next' : 'pause_video' } // Last cue: hold the last frame.
}

/** What a macro would do now. The show stays as it is. */
export const rehearseMacro = (state: ShowState, macro: MacroInput, now: number): MacroRehearsal => rehearse(state, macro, now, performOne)

/** One day's schedule on a copy of the show. The show stays as it is. */
export const rehearseSchedule = (state: ShowState, date: string | null, now: number, clockOffset = 0): ScheduleRehearsal =>
  rehearseDay(state, date, now, apply, clockOffset)

function applyAction(state: ShowState, input: unknown, now: number, open: OpenFile, by: Author): Applied {
  if (input instanceof ImportPresentation) return replaceService(state, input, now, open)
  if (input instanceof RelinkMedia) return input.apply(state, now)
  if (input instanceof HideLowerThird) {
    // Not an operator edit, so Undo never brings back a name that timed out.
    const showing = state.service.layers.some(l => l.kind === 'lowerThird' && l.content === input.content)
    return { ok: true, state: showing ? setCleared(state, ['lowerThird'], true, now) : state }
  }
  const action = isAction(input) ? input : null
  if ((action?.type === 'fix_spelling' || action?.type === 'delete_slide' || action?.type === 'mark_lyrics_reviewed') &&
      action.documentId !== undefined && action.documentId !== state.documentId) return fail('Those words have changed. Check again.')
  if (action?.type === 'undo' || action?.type === 'redo') return travel(state, action.type, now)
  if (action?.type === 'create_service' || action?.type === 'open_service') return replaceService(state, action, now, open)
  if (action?.type === 'apply_edits') return applyEdits(state, action, now, by)
  const performed = perform(state, action, now)
  if (!performed.ok) return performed
  const result = { ...performed, state: placeAdded(state, performed.state, action) }
  if (result.state.screens !== state.screens) {
    return { ok: true, state: { ...result.state, undo: [...state.undo.slice(-99), { screens: state.screens }], redo: [] } }
  }
  if (action?.type === 'clear_layer' || action?.type === 'restore_layer' || action?.type === 'clear_all') {
    const flags = state.service.layers.filter(l => result.state.service.layers.some(r => r.kind === l.kind && r.cleared !== l.cleared))
    if (!flags.length) return result
    return { ok: true, state: { ...result.state, undo: [...state.undo.slice(-99), clearedFlags(flags)], redo: [] } }
  }
  if (action?.type === 'set_layer_content' || action?.type === 'set_countdown_paused') {
    const kind = action.type === 'set_countdown_paused' ? 'overlay' : action.layer
    const graphic = state.service.layers.find(layer => layer.kind === kind)
    if (graphic) return { ok: true, state: { ...result.state, undo: [...state.undo.slice(-99), { graphic }], redo: [] } }
  }
  if (action?.type === 'fix_spelling') return result
  if (result.state.service.items === state.service.items && result.state.service.groups === state.service.groups) return result
  if (result.state.library !== state.library && result.state.library.length === state.library.length) {
    const identities = result.state.library.map(songIdentity)
    if (new Set(identities).size !== identities.length) return fail('That song is already in the library. Choose This service only.')
  }
  return { ok: true, state: { ...result.state, undo: [...state.undo.slice(-99), checkpoint(state)], redo: [] } }
}

/** All of the edits or none, with one checkpoint for them together. */
function applyEdits(state: ShowState, { from, fromGroup = null, actions }: Extract<Action, { type: 'apply_edits' }>, now: number, by: Author): Applied {
  let next = { ...state, selectedItemId: from, selectedGroupId: fromGroup }
  for (const action of actions) {
    const applied = apply(next, action, now, cannotRead, by)
    if (!applied.ok) return applied
    next = applied.state
  }
  if (next.service.items === state.service.items) return { ok: true, state }
  // A new item is selected, as always. Edits alone leave the operator's selection, and so their next cue, where it is.
  const added = next.selectedItemId !== null && !state.service.items.some((i) => i.id === next.selectedItemId)
  // No item selected means a section is, and edits never take one away.
  const kept = state.selectedItemId === null || next.service.items.some((i) => i.id === state.selectedItemId)
  const { selectedItemId, selectedGroupId } = !added && kept ? state : next
  return { ok: true, state: { ...next, selectedItemId, selectedGroupId, undo: [...state.undo.slice(-99), checkpoint(state)], redo: [] } }
}

type Edit = ItemEditState | { graphic: Layer } | { screens: Screen[] } | { cleared: Partial<Record<LayerKind, boolean>> }

function clearedFlags(layers: Service['layers']): Edit {
  return { cleared: Object.fromEntries(layers.map(l => [l.kind, l.cleared])) }
}

interface ItemEditState {
  library: SongItem[]
  items: Item[]
  groups: Group[]
  selectedItemId: string | null
  selectedGroupId: string | null
  /** The Lower third or Overlay as it was, when a spelling fix changed its words. */
  spelling?: { places: SpellingPlace[]; graphics: Layer[] }
}

function checkpoint(state: ShowState): ItemEditState {
  const { service, library, selectedItemId, selectedGroupId } = state
  return { library, items: service.items, groups: service.groups ?? [], selectedItemId, selectedGroupId }
}

/** A deck's pages carry its title; a rename alone does not change the picture. */
const pictures = (item: MediaItem) => JSON.stringify(retitled(item, '').slides)

const slideIn = (item: Extract<Item, { sections: unknown }>, slideId: string | undefined) =>
  item.sections.flatMap(s => s.slides).find(s => s.id === slideId)

/** A slide as it is drawn: whether its lyrics were reviewed does not show. */
const drawn = (slide: Slide | undefined) => JSON.stringify({ ...slide, unverified: undefined })

/** Would `restored` draw the slide on screen just as `current` does? Edits to its other slides don't matter. */
function samePicture(current: Item, restored: Item | undefined, slideId: string | undefined): boolean {
  if (current.kind === 'media') {
    return restored?.kind === 'media' && pictures(restored) === pictures(current)
  }
  if (current.kind === 'countdown' || current.kind === 'slot' || restored?.kind !== current.kind) return false
  return drawn(slideIn(current, slideId)) === drawn(slideIn(restored, slideId)) && current.style === restored.style && current.background === restored.background
}

const withoutStage = (screens: Screen[]): string => JSON.stringify(screens.map(s => ({ ...s, stage: undefined })))

function travel(state: ShowState, direction: 'undo' | 'redo', now: number): Applied {
  const target = state[direction].at(-1)
  if (!target) return fail('Nothing to ' + direction + '.')
  const other = direction === 'undo' ? 'redo' : 'undo'
  const { service } = state
  if ('screens' in target) {
    // What a Stage screen shows changes live, so it also comes back live.
    if (state.onAir && withoutStage(state.screens) !== withoutStage(target.screens)) return fail('End the show before undoing screen changes.')
    // Macros name Stage screens, so they follow a screen back to its old name.
    const renamed = target.screens.reduce((changed, { id, name }) => {
      const old = state.screens.find(s => s.id === id)?.name
      return old === undefined || old === name ? changed : renameInMacros(changed, old, name)
    }, service)
    return { ok: true, state: syncWorld({
      ...state, service: renamed, screens: target.screens, stageMessage: messageOn(target.screens, state.stageMessage),
      [direction]: state[direction].slice(0, -1),
      [other]: [...state[other], { screens: state.screens }],
    }, state.world, now) }
  }
  if ('graphic' in target) {
    const graphic = service.layers.find(layer => layer.kind === target.graphic.kind)
    if (!graphic) return fail('Layer unavailable.')
    return { ok: true, state: {
      ...state, service: setLayer(service, graphic.kind, () => target.graphic), changedAt: now,
      [direction]: state[direction].slice(0, -1), [other]: [...state[other], { graphic }],
    } }
  }
  if ('cleared' in target) {
    const previous = clearedFlags(service.layers.filter(l => target.cleared[l.kind] !== undefined))
    const layers = service.layers.map(l => ({ ...l, cleared: target.cleared[l.kind] ?? l.cleared }))
    return pauseOnClear({
      ...state, service: { ...service, layers }, changedAt: now,
      [direction]: state[direction].slice(0, -1),
      [other]: [...state[other], previous],
    }, target.cleared.slide === true, now)
  }
  if (target.spelling?.places.some(liveWords(state))) return fail('That is on screen. Take another cue or clear it first.')
  const showing = service.layers.find(l => l.kind === 'slide')?.content
  const current = service.items.find(i => i.id === showing?.itemId)
  const restored = target.items.find(i => i.id === showing?.itemId)
  if (state.onAir && current && !samePicture(current, restored, showing?.slideId)) return fail('That item is on screen. Take another cue first.')
  const live = current && restored ? liveAfterReorder(service.live, current, restored) : service.live
  const spelling = target.spelling
  const reverse = checkpoint(state)
  if (spelling) reverse.spelling = { places: spelling.places, graphics: service.layers.filter((l) => spelling.graphics.some((g) => g.kind === l.kind)) }
  const next = {
    ...state,
    [direction]: state[direction].slice(0, -1),
    [other]: [...state[other], reverse],
    service: {
      ...withGroups(service, target.items, target.groups), live,
      // Only the words go back: opacity and clearing are not part of a spelling fix.
      ...(spelling && { layers: service.layers.map((l) => {
        const was = spelling.graphics.find((g) => g.kind === l.kind)
        return was ? { ...was, opacity: l.opacity, cleared: l.cleared } : l
      }) }),
    },
    selectedItemId: target.selectedItemId,
    selectedGroupId: target.selectedGroupId,
    library: state.library.map((song, index) => target.library[index] ?? song),
    changedAt: now,
  }
  if (current && !restored) {
    next.video = null
    next.service = setLayer({ ...next.service, live: { itemId: null, cueIndex: null } }, 'slide', l => ({ ...l, content: null }))
    return { ok: true, state: next }
  }
  // The slide last shown is not in the restored item: nothing is showing, and a later slide with its id can't take its place.
  if (restored && 'sections' in restored && !slideIn(restored, showing?.slideId)) {
    next.service = setLayer(next.service, 'slide', l => ({ ...l, content: null }))
  }
  return { ok: true, state: followBackground(state, next) }
}

function perform(state: ShowState, action: Action | null, now: number): Applied {
  switch (action?.type) {
    case 'remove_screen': {
      if (state.onAir) return fail('End the show before removing a screen.')
      const screens = state.screens.filter(s => s.id !== action.screenId)
      if (screens.length === state.screens.length) return fail('No such screen.')
      return { ok: true, state: syncWorld({ ...state, screens, stageMessage: messageOn(screens, state.stageMessage) }, state.world, now) }
    }
    case 'rename_screen':
    case 'add_screen': {
      const name = action.name.trim()
      const error = screenNameError(state.screens, name, action.type === 'rename_screen' ? action.screenId : undefined)
      if (error) return fail(error)
      if (action.type === 'rename_screen') {
        if (!state.screens.some(s => s.id === action.screenId)) return fail('No such screen.')
        const old = state.screens.find(s => s.id === action.screenId)?.name ?? name
        const screens = state.screens.map(s => s.id === action.screenId ? { ...s, name } : s)
        return { ok: true, state: { ...state, screens, service: renameInMacros(state.service, old, name) } }
      }
      const target = action.target.type === 'display' ? displayTarget(state, action.target.displayId) : { type: 'window' as const }
      if (typeof target === 'string') return fail(target)
      const screen: Screen = { id: `screen-${state.nextScreen}`, name, layout: action.layout ?? 'full', target }
      return { ok: true, state: { ...state, screens: [...state.screens, screen], nextScreen: state.nextScreen + 1 } }
    }
    case 'set_screen_layout': {
      if (!state.screens.some(s => s.id === action.screenId)) return fail('No such screen.')
      const screens = state.screens.map(s => s.id === action.screenId ? { ...s, layout: action.layout } : s)
      const stoppedStreams = state.stoppedStreams.filter(id => id !== action.screenId)
      return { ok: true, state: { ...state, screens, stoppedStreams, stageMessage: messageOn(screens, state.stageMessage), changedAt: now } }
    }
    case 'set_stage_fields': {
      if (!state.screens.some(s => s.id === action.screenId)) return fail('No such screen.')
      const { next, nextItem, notes, clock, countdown } = action.fields
      const screens = state.screens.map(s => s.id === action.screenId ? { ...s, stage: { next, nextItem, notes, clock, countdown } } : s)
      return { ok: true, state: { ...state, screens } }
    }
    case 'set_stream_fields': {
      if (!state.screens.some(s => s.id === action.screenId)) return fail('No such screen.')
      const { words, background, lowerThird, media, overlay } = action.fields
      const screens = state.screens.map(s => s.id === action.screenId ? { ...s, stream: { words, background, lowerThird, media, overlay } } : s)
      return { ok: true, state: { ...state, screens } }
    }
    case 'set_stream_running': {
      if (!state.screens.some(s => s.id === action.screenId && s.layout === 'stream')) return fail('Choose a Stream screen.')
      const others = state.stoppedStreams.filter(id => id !== action.screenId)
      const outputStatus = { ...state.outputStatus }
      delete outputStatus[action.screenId]
      return { ok: true, state: { ...state, outputStatus, stoppedStreams: action.running ? others : [...others, action.screenId] } }
    }
    case 'set_stage_message': {
      const stageMessage = stageMessageFor(action, state.screens, now)
      return typeof stageMessage === 'string' ? fail(stageMessage) : { ok: true, state: { ...state, stageMessage } }
    }
    case 'clear_stage_message':
      return { ok: true, state: { ...state, stageMessage: null } }
    case 'assign_display': {
      if (!state.screens.some((s) => s.id === action.screenId)) return fail('No such screen.')
      const target = action.displayId === null ? { type: 'window' as const } : displayTarget(state, action.displayId, action.screenId)
      if (typeof target === 'string') return fail(target)
      const screens = state.screens.map((s) => (s.id === action.screenId ? { ...s, target } : s))
      const lostSince = Object.fromEntries(Object.entries(state.lostSince).filter(([id]) => id !== action.screenId))
      const outputStatus = { ...state.outputStatus }
      if (outputStatus[action.screenId] === 'error') delete outputStatus[action.screenId]
      return { ok: true, state: { ...state, screens, outputStatus, lostSince, missing: state.missing.filter(id => id !== action.screenId) } }
    }
    case 'reconnect': {
      const screen = state.screens.find((s) => s.id === action.screenId)
      if (!screen) return fail('No such screen.')
      if (['lost', 'missing'].includes(statusOf(screen, state))) return fail(`Still can't find ${screen.name}'s display.`)
      const outputStatus = { ...state.outputStatus }
      if (outputStatus[action.screenId] === 'error') delete outputStatus[action.screenId]
      return { ok: true, state: { ...state, outputStatus } }
    }
    case 'set_transition': {
      const transition = { kind: action.kind, seconds: action.kind === 'cut' ? 0 : action.seconds ?? 0.4 }
      return { ok: true, state: { ...state, service: { ...state.service, transition } } }
    }
    case 'go_live': {
      if (!state.screens.length) return fail('Add a screen first')
      const live = { ...state, onAir: true, changedAt: now }
      return state.video && !state.video.playing && state.video.queued
        ? applyMedia(live, { type: 'play_video' }, now) : { ok: true, state: live }
    }
    case 'end_show': {
      const stopped = { ...state, onAir: false, outputStatus: {}, stoppedStreams: [], hold: null }
      return state.video?.playing && isAudioCue(state.service, state.video)
        ? applyMedia(stopped, { type: 'pause_video' }, now) : { ok: true, state: stopped }
    }
    case 'select_item':
      if (!state.service.items.some((i) => i.id === action.itemId)) return fail('No such item.')
      return { ok: true, state: { ...state, selectedItemId: action.itemId } }
    case 'select_group':
    case 'add_group':
    case 'rename_group':
    case 'move_group':
    case 'delete_group': {
      const next = applyGroup(state, action)
      return typeof next === 'string' ? fail(next) : { ok: true, state: next }
    }
    case 'add_slot':
      return addItem(state, { kind: 'slot', id: nextId(state, 'slot'), title: action.title.trim() || 'Empty slot' }, action.after)
    case 'go_to_cue': {
      const cue = findCue(state.service, action)
      return cue ? { ok: true, state: goToCue(state, cue, now) } : fail('No such cue.')
    }
    case 'next':
    case 'prev': {
      const cue = stepCue(state.service, startItemId(state), action.type === 'next' ? 1 : -1)
      if (!cue) return fail(action.type === 'next' ? 'End of service' : 'Start of service')
      return { ok: true, state: goToCue(state, cue, now) }
    }
    case 'save_lower_third': {
      const lowerThirds = saveLowerThird(state.lowerThirds, action.content, action.id)
      return typeof lowerThirds === 'string' ? fail(lowerThirds) : { ok: true, state: { ...state, lowerThirds } }
    }
    case 'delete_lower_third':
      if (!state.lowerThirds.some(s => s.id === action.id)) return fail('No such lower third.')
      return { ok: true, state: { ...state, lowerThirds: state.lowerThirds.filter(s => s.id !== action.id) } }
    case 'set_countdown_paused':
    case 'set_layer_content': {
      const graphic = action.type === 'set_countdown_paused'
        ? pauseCountdown(state.service, now, action.paused)
        : graphicFor(action, state.service, now)
      if (typeof graphic === 'string') return fail(graphic)
      return { ok: true, state: { ...state, service: setLayer(state.service, graphic.kind, () => graphic), changedAt: now } }
    }
    case 'set_layer_opacity': {
      // A level change must not restart the cue fade or the media clock.
      const service = setLayer(state.service, action.layer, layer => ({ ...layer, opacity: action.opacity }))
      return { ok: true, state: { ...state, service } }
    }
    case 'clear_layer':
    case 'restore_layer':
      return pauseOnClear(setCleared(state, [action.layer], action.type === 'clear_layer', now), action.type === 'clear_layer' && action.layer === 'slide', now)
    case 'clear_all':
      return pauseOnClear(setCleared(state, ['background', 'slide', 'lowerThird', 'overlay'], true, now), true, now)
    case 'set_hold':
      if (action.hold === 'logo' && !state.logo) return fail('Choose a logo in Settings first.')
      return { ok: true, state: { ...state, hold: action.hold } }
    case 'set_logo': {
      if (state.hold === 'logo' && state.onAir) return fail('Turn Logo off before changing the image.')
      const logo = action.file && { ...action.file, chosenAt: now }
      return { ok: true, state: { ...state, logo, hold: !logo && state.hold === 'logo' ? null : state.hold } }
    }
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
    case 'add_deck':
      return addDeck(state, action)
    case 'add_library_song': {
      const song = state.library.find(entry => entry.id === action.libraryId)
      if (!song) return fail('Song not found.')
      return addItem(state, { ...copySong(song, 'song-' + state.nextItem), libraryId: song.id })
    }
    case 'add_song_from_lyrics':
      return addSong(state, action)
    case 'import_songs':
      return importSongs(state, action)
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
    case 'fix_spelling': {
      const { service, fixed, places, live } = fixSpelling(state, action.fixes)
      if (!fixed) return fail(live ? 'That is on screen. Take another cue or clear it first.' : 'Those words have changed. Check again.')
      const text = `Fixed ${fixed} spelling ${fixed === 1 ? 'mistake' : 'mistakes'}${live ? `. Left ${live} on screen.` : ''}`
      const spelling = { places, graphics: state.service.layers.filter((l) => !service.layers.includes(l)) }
      const undo = [...state.undo.slice(-99), { ...checkpoint(state), spelling }]
      return { ok: true, state: { ...state, service, undo, redo: [], changedAt: now, notice: { id: (state.notice?.id ?? 0) + 1, text, undo: true } } }
    }
    case 'ignore_word': {
      const { ignoredWords = [] } = state.service
      if (ignoredWords.some((w) => wordKey(w) === wordKey(action.word))) return { ok: true, state }
      return { ok: true, state: { ...state, service: { ...state.service, ignoredWords: [...ignoredWords, action.word.trim()] } } }
    }
    case 'mark_lyrics_reviewed': {
      const song = state.service.items.find((i) => i.id === action.itemId)
      if (song?.kind !== 'song') return fail('No such song.')
      const next = reviewed(song, action.slideIds)
      if (!next) return { ok: true, state }
      return { ok: true, state: {
        ...state,
        library: state.library.map((copy) => (copy.id === song.libraryId ? reviewedCopy(copy, next) : copy)),
        service: { ...state.service, items: state.service.items.map((i) => (i === song ? next : i)) },
      } }
    }
    case 'add_scripture': {
      const passage = findPassage(action.reference)
      if (typeof passage === 'string') return fail(passage)
      const { title, slides } = passage
      const added = addNotes(state, { type: 'add_notes', items: [{ title, notes: [], sections: [{ name: title, slides }] }], ...(action.after && { after: action.after }) })
      // Unlike Add in the review sheet, this leaves notes waiting for review where they are.
      return added.ok ? { ok: true, state: { ...added.state, review: state.review } } : added
    }
    case 'edit_lyrics':
    case 'update_slide':
    case 'delete_slide':
    case 'edit_slides':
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
    case 'set_slide_design':
    case 'apply_theme':
    case 'add_slide_from_theme':
    case 'save_theme':
    case 'delete_theme':
      return applyDesign(state, action, now, (item, slide, after) => {
        const id = nextId(state, 'text')
        return addItem(state, { ...item, id, sections: [{ id, name: 'Slide', slides: [{ ...slide, id: `${id}-1` }] }], arrangement: [id] }, after)
      })
    case 'save_macro':
    case 'delete_macro':
    case 'stop_macro':
    case 'arm_macros':
      return applyMacro(state, action)
    case 'save_scheduled':
    case 'delete_scheduled':
    case 'skip_scheduled':
      return applySchedule(state, action, now)
    case 'add_media':
    case 'add_to_bin':
    case 'remove_from_bin':
    case 'add_bin_cue':
    case 'set_slide_background':
    case 'set_item_background':
    case 'set_default_background':
    case 'play_video':
    case 'pause_video':
    case 'seek_video':
    case 'restart_video':
    case 'set_cue_video':
    case 'fade_out_music':
    case 'keep_music':
    case 'stop_music':
      return applyMedia(state, action, now)
    default:
      return fail('Unknown action.')
  }
}

/**
 * Spec 10.5, 10.6: a new or opened service replaces this one, with a fresh undo history. Refused while on air, and
 * with unsaved changes unless the caller says to discard them. Screens, the library and the all-songs style stay.
 */
function replaceService(state: ShowState, action: Extract<Action, { type: 'create_service' | 'open_service' }> | ImportPresentation, now: number, open: OpenFile): Applied {
  if (state.onAir) return fail('End the show before opening another service.')
  if (!action.discard && isDirty(state)) return fail('This service has unsaved changes.')
  const sample = action.type === 'create_service' && action.sample === true
  let opened: Opened = { service: { ...(sample ? sampleService() : emptyService()), name: action.type === 'create_service' && action.name.trim() || 'Untitled service' }, extra: {} }
  // The file the new service belongs to: a service started from a template has none yet, so saving asks where.
  let path = action.type === 'open_service' ? action.path : null
  if (action instanceof ImportPresentation) opened = { service: action.service, extra: {} }
  if (path !== null) {
    const read = open(path)
    if ('error' in read) return { ok: false, error: read.error, detail: read.detail }
    opened = read
    if (action.type === 'open_service' && action.template) {
      opened = { ...read, service: serviceFromTemplate(read.service, basename(path, '.' + EXTENSION)) }
      path = null
    }
  }
  const fresh = initialState(opened.service, state.world, now, state.appStyle, state.screens, state.library, state.lowerThirds, state.themes)
  const first = sample ? stepCue(fresh.service, null, 1) : null
  const base = first ? goToCue(fresh, first, now) : fresh
  // A new service has missed nothing; one opened again may have.
  const reopened = action.type !== 'create_service' && !(action.type === 'open_service' && action.template)
  const next: ShowState = {
    ...base,
    documentId: state.documentId + 1,
    lostSince: state.lostSince,
    nextScreen: state.nextScreen,
    notice: state.notice,
    scheduleLog: endRuns(state.scheduleLog),
    ask: state.ask,
    logo: state.logo,
    templates: state.templates,
    recent: path === null ? state.recent : [path, ...state.recent.filter((p) => p !== path)].slice(0, 10),
    file: { path, saved: action instanceof ImportPresentation ? '' : fileText(base.service, path, opened.extra), extra: opened.extra },
  }
  return { ok: true, state: reopened ? reportMissed(next, now) : next }
}

/** Spec 8 and AC 13: the song goes after the selected item (or `after`) and becomes the selected item. */
function addSong(state: ShowState, action: Extract<Action, { type: 'add_song_from_lyrics' }>): Applied {
  const id = `song-${state.nextItem}`
  const song = songFromLyrics(id, action.title, action.lyrics, action.linesPerSlide ?? 2)
  if (typeof song === 'string') return fail(song)
  const entry = catalogSong(state.library, song)
  return addItem({ ...state, library: entry.library }, entry.song, action.after)
}

/** Adds reviewed songs to the library, all or none. The service and what is on screen do not change. */
function importSongs(state: ShowState, action: Extract<Action, { type: 'import_songs' }>): Applied {
  let { library } = state
  for (const { title, lyrics, linesPerSlide, credits } of action.songs) {
    const song = songFromLyrics('import', title, lyrics, linesPerSlide)
    if (typeof song === 'string') return fail(`${title}: ${song}`)
    library = catalogSong(library, { ...song, ...(credits && { credits }) }).library
  }
  const added = library.length - state.library.length
  const known = action.songs.length - added
  const text = [
    ...(added ? [`Added ${added} ${added === 1 ? 'song' : 'songs'} to the song library.`] : []),
    ...(known ? [`${known} ${known === 1 ? 'was' : 'were'} already there.`] : []),
  ].join(' ')
  return { ok: true, state: withNotice({ ...state, library }, text) }
}

/** Spec 9.5 Add: one text item per chosen draft item, after `after`; the first is selected and the toast offers Undo. */
function addNotes(state: ShowState, action: Extract<Action, { type: 'add_notes' }>): Applied {
  let next = state
  let after = (action.after === null ? state.service.items.at(-1)?.id : action.after ?? state.selectedItemId) ?? undefined
  let first: string | null = null
  let slides = 0
  const titles: string[] = []
  for (const input of action.items) {
    const id = nextId(next, 'text')
    const sections = input.sections.flatMap((section, s) => {
      const sectionId = `${id}-s${s + 1}`
      const made = section.slides.flatMap((slide, n) => {
        const lines = slideText(slide.lines)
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

/** A finished PDF deck (issue 15): one media item with a cue per page, selected, and the toast offers Undo. */
function addDeck(state: ShowState, action: Extract<Action, { type: 'add_deck' }>): Applied {
  if (!action.pages.length) return fail('Choose at least one page to add.')
  const id = nextId(state, 'media')
  const title = action.title.trim() || 'Slides'
  const added = addItem(state, {
    kind: 'media', id, title, loop: false,
    slides: action.pages.map(({ page, file }, i) => ({
      id: `${id}-${i + 1}`, content: { type: 'media', media: { ...file, name: pageName(title, page) } }, edited: false, page,
    })),
  }, action.after ?? state.service.items.at(-1)?.id)
  if (!added.ok) return added
  const text = `Added ${title} · ${action.pages.length} ${action.pages.length === 1 ? 'slide' : 'slides'}`
  return { ok: true, state: { ...added.state, notice: { id: (state.notice?.id ?? 0) + 1, text, undo: true } } }
}

function nextId(state: ShowState, kind: string): string {
  let n = state.service.items.length + 1
  while (!isFreeId(state.service, kind + '-' + n)) n++
  return kind + '-' + n
}

function addItem(state: ShowState, item: Item, after?: string): Applied {
  const id = item.id
  const items = insertAfter(state.service.items, item, after ?? state.selectedItemId)
  return { ok: true, state: { ...state, service: { ...state.service, items }, selectedItemId: id, nextItem: item.kind === 'song' ? state.nextItem + 1 : state.nextItem } }
}

/** The same sections in the same order, leaving out any that only one of the two has. */
function sameOrder(before: Item, after: Item): boolean {
  if (!('arrangement' in before) || !('arrangement' in after)) return false
  const shared = (item: typeof before, other: typeof before) => item.arrangement.filter((id) => other.sections.some((s) => s.id === id))
  return shared(before, after).join('\n') === shared(after, before).join('\n')
}

/**
 * Spec 8.5: a new arrangement changes play order only. The live slide stays live, at its place in the new order
 * nearest to where it was (a repeated section appears more than once); if its section is gone, nothing is live.
 */
function liveAfterReorder(live: Service['live'], before: Item, after: Item): Service['live'] {
  if (live.itemId !== before.id || live.cueIndex === null) return live
  const { cueIndex } = live
  const slideId = cuesOf(before)[cueIndex]?.slide.id
  const placesIn = (item: Item) => cuesOf(item).flatMap((c) => (c.slide.id === slideId ? [c.cueIndex] : []))
  const places = placesIn(after)
  // Same play order, so only slides around it came or went: the second chorus stays the second chorus.
  const same = sameOrder(before, after) ? places[placesIn(before).indexOf(cueIndex)] : undefined
  if (same !== undefined) return { itemId: before.id, cueIndex: same }
  const nearest = places.toSorted((a, b) => Math.abs(a - cueIndex) - Math.abs(b - cueIndex))[0]
  return nearest === undefined ? { itemId: null, cueIndex: null } : { itemId: before.id, cueIndex: nearest }
}

function updateLibrarySong(song: SongItem, before: SongItem, serviceSong: SongItem,
  action: Extract<Action, { type: 'edit_slides' | 'edit_lyrics' | 'rename_item' | 'update_slide' | 'set_arrangement' }>): SongItem {
  if (action.type === 'rename_item') return { ...song, title: serviceSong.title }
  if (action.type === 'edit_slides') return librarySlides(song, before, serviceSong)
  const copy = copySong(serviceSong, song.id)
  if (action.type === 'edit_lyrics') return { ...song, sections: copy.sections, arrangement: copy.arrangement, linesPerSlide: copy.linesPerSlide }
  if (action.type === 'set_arrangement') return { ...song, arrangement: copy.arrangement }
  for (const [i, section] of serviceSong.sections.entries()) {
    const index = section.slides.findIndex(s => s.id === action.slideId)
    const [own, slide] = [song.sections[i]?.slides[index], section.slides[index]]
    if (own && slide) return withSlideLines(song, own.id, slide.content.lines) ?? song
  }
  return song
}

type ItemEdit = Extract<Action, { type: 'edit_lyrics' | 'update_slide' | 'delete_slide' | 'edit_slides' | 'set_arrangement' | 'delete_item' | 'rename_item' | 'move_item' }>

/** Edits of one item. A changed slide that is live reaches the screens at once. */
function editItem(state: ShowState, action: ItemEdit, now: number): Applied {
  const { items } = state.service
  const item = items.find((i) => i.id === action.itemId)
  if (!item) return fail('No such item.')
  if (item.kind === 'song' && 'scope' in action && action.scope === 'library') {
    const source = state.library.find(song => song.id === item.libraryId)
    if (!source) return fail('No library song linked. Choose This service only.')
    if (action.type === 'update_slide' || action.type === 'edit_slides' || action.type === 'set_arrangement') {
      const mismatch = source.sections.length !== item.sections.length ||
        source.sections.some((section, i) => section.name !== item.sections[i]?.name)
      if (mismatch || (action.type !== 'set_arrangement' && (source.linesPerSlide !== item.linesPerSlide || !sameSplit(source, item)))) {
        return fail('The library slides are split differently. Choose This service only or add the library version.')
      }
    }
  }
  const withItem = (next: Item | null, live = state.service.live): ShowState => ({
    ...state,
    library: next?.kind === 'song' && item.kind === 'song' && 'scope' in action && action.scope === 'library'
      ? state.library.map(song => song.id === next.libraryId ? updateLibrarySong(song, item, next, action) : song)
      : state.library,
    service: { ...state.service, items: next ? items.map((i) => (i.id === item.id ? next : i)) : items.filter((i) => i !== item), live },
    changedAt: now,
  })
  switch (action.type) {
    case 'rename_item': {
      const title = action.title.trim()
      if (title === item.title) return { ok: true, state }
      if (!title) return fail('Name the item.')
      return { ok: true, state: withItem(item.kind === 'media' ? retitled(item, title) : { ...item, title }) }
    }
    case 'move_item': {
      if (action.before === item.id) return { ok: true, state }
      const service = moveItem(state.service, item, action.before, action.groupId)
      return typeof service === 'string' ? fail(service) : { ok: true, state: { ...state, service } }
    }
    case 'edit_lyrics': {
      if (item.kind !== 'song') return fail('Only songs have lyrics to edit.')
      const showing = state.service.layers.some(l => l.kind === 'slide' && l.content?.itemId === item.id)
      if (state.onAir && showing) return fail('That item is on screen. Take another cue first.')
      const rebuilt = songFromLyrics(item.id, item.title, action.lyrics, action.linesPerSlide)
      if (typeof rebuilt === 'string') return fail(rebuilt)
      const arrangement = keepArrangement(item, rebuilt) ? item.arrangement.map(id =>
        rebuilt.sections[item.sections.findIndex(section => section.id === id)]?.id ?? id) : rebuilt.arrangement
      const next = { ...item, sections: keepLooks(item.sections, rebuilt.sections), arrangement, linesPerSlide: action.linesPerSlide }
      const updated = followBackground(state, withItem(next, liveAfterReorder(state.service.live, item, next)))
      if (showing && updated.service.live.itemId !== item.id) {
        updated.service = setLayer(updated.service, 'slide', layer => ({ ...layer, content: null }))
      }
      return { ok: true, state: updated }
    }
    case 'update_slide': {
      if (item.kind !== 'song' && item.kind !== 'text') return fail('Only songs have lyrics to edit.')
      const lines = slideText(action.lines)
      if (!lines.length) return fail('A slide needs at least one line.')
      const old = slideIn(item, action.slideId)
      // The library may still need these words, so only an edit kept to this service stops here.
      if (old && action.scope !== 'library' && keepsLines(old.content.lines, action.lines)) return { ok: true, state }
      const next = withSlideLines(item, action.slideId, lines)
      return next ? { ok: true, state: withItem(next) } : fail('No such slide.')
    }
    case 'delete_slide': {
      if (item.kind !== 'song' && item.kind !== 'text') return fail('Only songs and text have slides to delete.')
      // The Check panel only offers Delete for an empty slide. It may have been filled in since.
      if (action.documentId !== undefined && slideIn(item, action.slideId)?.content.lines.some((line) => line.trim())) {
        return fail('Those words have changed. Check again.')
      }
      const next = withoutSlide(item, action.slideId)
      if (!next) return fail('No such slide.')
      const showing = state.service.layers.some((l) => l.kind === 'slide' && l.content?.itemId === item.id)
      if (state.onAir && showing) return fail('That item is on screen. Take another cue first.')
      const updated = withItem(next, liveAfterReorder(state.service.live, item, next))
      const service = setLayer(updated.service, 'slide', (l) =>
        l.kind === 'slide' && l.content?.slideId === action.slideId ? { ...l, content: null } : l)
      return { ok: true, state: followBackground(state, { ...updated, service }) }
    }
    case 'edit_slides': {
      if (item.kind !== 'song' && item.kind !== 'text') return fail('Only songs and text have slides to edit.')
      const next = withSlides(item, action.sections)
      if (typeof next === 'string') return fail(next)
      if (next === item) return { ok: true, state }
      const showing = state.service.layers.find(l => l.kind === 'slide')?.content
      const gone = showing?.itemId === item.id && !slideIn(next, showing.slideId)
      if (gone && state.onAir) return fail('That slide is on screen. Take another slide first.')
      const edited = withItem(next, liveAfterReorder(state.service.live, item, next))
      if (gone) edited.service = setLayer(edited.service, 'slide', l => ({ ...l, content: null }))
      return { ok: true, state: followBackground(state, edited) }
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
      const near = [items[at + 1], items[at - 1]].filter((i) => i !== undefined)
      // The last item of a section leaves its section selected, so what is added next still goes there.
      const beside = near.find((i) => i.groupId === item.groupId) ?? (item.groupId === undefined ? near[0] : undefined)
      const selection = state.selectedItemId !== item.id ? {}
        : { selectedItemId: beside?.id ?? null, selectedGroupId: item.groupId ?? state.selectedGroupId }
      const shown = isLive
        ? setLayer(deleted.service, 'slide', (l) => ({ kind: 'slide', content: null, cleared: l.cleared, opacity: l.opacity }))
        : deleted.service
      // A deleted countdown leaves the Overlay, so a later item can never take over its place on screen.
      const service = setLayer(shown, 'overlay', l => l.kind === 'overlay' && l.content?.type === 'countdown' && l.content.itemId === item.id
        ? { ...l, content: null } : l)
      return { ok: true, state: { ...deleted, service, ...selection, video: isLive ? null : deleted.video } }
    }
  }
}
