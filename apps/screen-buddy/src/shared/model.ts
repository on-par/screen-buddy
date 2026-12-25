import type { LyricStyle, ResolvedStyle } from './style'
import type { Hold } from './hold'
import type { StageFields } from './stage'
import type { Group } from './groups'
import type { DesignElement, SlideDesign } from './design'
import type { Macro, MacroInput } from './macro'
import type { ScheduledEvent, ScheduleInput } from './schedule'
import type { Band, StreamFields } from './stream'
import type { DocxParagraph, NotesItemInput, Skipped } from './notes'
import type { SpellingFix } from './check-service'

// Show data shared by the main process, the control window and the outputs (spec 16, the parts that exist so far).
import type { BackgroundSpec, BinMedia, FileRef, MediaAction, MediaItem, MediaSnapshotLayer } from './media'

export interface Rect {
  x: number
  y: number
  width: number
  height: number
}

export interface DisplayInfo {
  scaleFactor?: number
  id: string
  label: string
  bounds: Rect
}

export type LayerKind = 'background' | 'slide' | 'lowerThird' | 'overlay'

export const isOpacity = (value: unknown): value is number =>
  typeof value === 'number' && value >= 0 && value <= 1

export type MediaRef = { type: 'builtin'; id: 'aurora' } | FileRef

export interface Slide {
  id: string
  content: { type: 'text'; lines: string[] }
  edited: boolean
  /** Text, pictures and shapes placed on it (issue 18). Without one, its words are drawn in the lyric style. */
  design?: SlideDesign
  /** A scripture slide's canonical reference, shown as its last line (spec 9.4, 16). */
  reference?: string
  /** A lyric slide the assistant created or edited, until the operator marks it reviewed or puts their own words there. */
  unverified?: true
  /** Media put on this slide: it plays behind the words here instead of the item's own background. */
  background?: BackgroundSpec
}

export interface Section {
  id: string
  name: string
  slides: Slide[]
}

/** Who wrote a song and its CCLI song number, as its import file gave them. */
export interface SongCredits {
  authors?: string | undefined
  copyright?: string | undefined
  ccli?: string | undefined
}

export interface SongItem {
  kind: 'song'
  libraryId?: string
  id: string
  title: string
  credit?: { title: string; subtitle: string }
  credits?: SongCredits
  linesPerSlide: 1 | 2 | 3 | 4
  sections: Section[]
  /** Section ids in the order they are sung; repeats allowed. */
  arrangement: string[]
  themeId: string
  background?: MediaRef | BackgroundSpec
  /** The song's own lyric style (A1): fields it sets win over the service and all-songs styles. */
  style?: LyricStyle
}

export interface TextItem extends Omit<SongItem, 'kind' | 'linesPerSlide' | 'credit' | 'credits'> {
  kind: 'text'
  /** Speaker notes from notes import: shown in Build, never on screens (spec 9.3). */
  notes?: string[]
}

export type CountdownItem = { kind: 'countdown'; id: string; title: string } & (
  | { mode: 'duration'; seconds: number }
  | { mode: 'until'; until: string }
)

/** A place kept for something that changes each week ("Opening song"). It has no cues, so Next passes it by. */
export interface SlotItem {
  kind: 'slot'
  id: string
  title: string
}

/** `groupId`: the named section of the service it is in (issue 14). */
export type Item = (SongItem | TextItem | MediaItem | CountdownItem | SlotItem) & { groupId?: string }

export type Layer =
  | { kind: 'background'; content: BackgroundSpec | null; cleared: boolean; opacity: number }
  | { kind: 'slide'; content: { itemId: string; slideId: string } | null; cleared: boolean; opacity: number }
  | { kind: 'lowerThird'; content: LowerThird | null; cleared: boolean; opacity: number }
  | { kind: 'overlay'; content: Overlay | null; cleared: boolean; opacity: number }

/** Lower third content (spec 13.7): a name and a line under it. */
export interface LowerThird {
  title: string
  subtitle: string
  /** Hides itself this many seconds after it shows; absent, it stays until cleared. */
  hideAfter?: number
}

/** A lower third kept on this Mac for any service. Saving one never puts it on screen. */
export interface SavedLowerThird extends LowerThird {
  id: string
}

export const MAX_HIDE_AFTER = 3600
export const isHideAfter = (value: unknown): value is number =>
  typeof value === 'number' && Number.isInteger(value) && value >= 1 && value <= MAX_HIDE_AFTER

/** Overlay content (spec 13.7, 16). A countdown keeps when it ends, so every screen counts to the same moment. */
export type Overlay =
  | { type: 'countdown'; itemId?: string; endsAt: number; startedAt?: number; pausedAt?: number; until?: string }
  | { type: 'clock'; hour24: boolean }
  | { type: 'message'; text: string; placement: 'chip' | 'banner' }

export type OverlayInput = Exclude<Overlay, { type: 'countdown' }> | { type: 'countdown'; itemId: string; nextDay?: boolean } | { type: 'countdown'; seconds: number }

/** An overlay as an output draws it: a countdown carries its end and title, the clock its hour format. */
export type OverlayPicture =
  | { type: 'countdown'; endsAt: number; title: string; pausedAt?: number }
  | Extract<Overlay, { type: 'clock' | 'message' }>

export interface Service {
  id: string
  name: string
  items: Item[]
  /** Named sections (Worship, Sermon), in order. `items` is always in play order: ungrouped first, then group by group. */
  groups?: Group[]
  transition: { kind: 'cut' | 'fade'; seconds: number }
  /** Fixed order: background, slide, lowerThird, overlay. */
  layers: Layer[]
  /** The last live cue. */
  live: { itemId: string | null; cueIndex: number | null }
  /** This service's lyric style (A1 "This service"). */
  style?: LyricStyle
  /** Plays behind every song without its own background (A2). */
  defaultBackground?: BackgroundSpec
  /** "Ignore in this service" (spec 12.2): words spell check leaves alone for anyone who opens this service. */
  ignoredWords?: string[]
  /** Actions to run together (issue 20). */
  macros?: Macro[]
  /** Actions that run at a set time (issue 21), only while Auto is on. */
  schedule?: ScheduledEvent[]
  /** Media kept ready for this service, whether or not anything uses it yet. */
  mediaBin?: BinMedia[]
}

export interface DisplayKey {
  id: string
  label: string
  width: number
  height: number
}

export type ScreenTarget = { type: 'display'; displayKey: DisplayKey } | { type: 'window' }

export interface Screen {
  id: string
  name: string
  /** Full for the room, Stage for the people on it, Stream for the livestream. */
  layout: 'full' | 'stage' | 'stream'
  /** What it shows as a Stage screen; Worship when not set. Kept on this Mac with the screen, never in a service. */
  stage?: StageFields
  /** What it shows as a Stream screen; words over a green key when not set. Kept like `stage`. */
  stream?: StreamFields
  target: ScreenTarget
}

export function screenNameError(screens: Pick<Screen, 'id' | 'name'>[], name: string, exceptId?: string): string | null {
  const trimmed = name.trim()
  if (!trimmed) return 'Name the screen.'
  if (screens.some(s => s.id !== exceptId && s.name.toLowerCase() === trimmed.toLowerCase())) return 'That name is taken.'
  return null
}

/** Spec 14.1, the states this slice has. */
export type ScreenStatus = 'stopped' | 'opening' | 'error' | 'missing' | 'ready' | 'live' | 'lost'

/** One cue: a slide at a position in an item's arrangement. */
export interface CueRef {
  itemId: string
  cueIndex: number
}

/** The slides a section should have, in order (`edit_slides`). */
export interface SectionEdit {
  id: string
  /** `copyOf`: the slide in this section that a new slide was made from. It starts with the same design and media. */
  slides: { id?: string; copyOf?: string; lines: string[] }[]
}

/** One song to import, as reviewed. */
export interface SongInput {
  title: string
  lyrics: string
  linesPerSlide: 1 | 2 | 3 | 4
  credits?: SongCredits
}

/** Everything the operator (or a later API) can ask the show to do. Names follow spec 10.6. */
export type Action =
  | { type: 'set_layer_content'; layer: 'lowerThird'; content: LowerThird; opacity?: number }
  | { type: 'set_layer_content'; layer: 'overlay'; content: OverlayInput; opacity?: number }
  | { type: 'save_lower_third'; id?: string; content: LowerThird }
  | { type: 'delete_lower_third'; id: string }
  | { type: 'set_countdown_paused'; paused: boolean }
  | { type: 'add_screen'; layout?: Screen['layout']; name: string; target: { type: 'display'; displayId: string } | { type: 'window' } }
  | { type: 'assign_display'; screenId: string; displayId: string | null }
  | { type: 'remove_screen'; screenId: string }
  | { type: 'rename_screen'; screenId: string; name: string }
  | { type: 'set_screen_layout'; screenId: string; layout: Screen['layout'] }
  | { type: 'set_stage_fields'; screenId: string; fields: StageFields }
  | { type: 'set_stream_fields'; screenId: string; fields: StreamFields }
  /** Stops or starts one Stream screen's output. The other screens carry on, and ending the show clears a stop. */
  | { type: 'set_stream_running'; screenId: string; running: boolean }
  /** A private message for one Stage screen, or all of them (null). It goes away after `seconds`, or stays until dismissed. */
  | { type: 'set_stage_message'; text: string; screenId: string | null; seconds?: number }
  | { type: 'clear_stage_message' }
  | { type: 'reconnect'; screenId: string }
  | { type: 'set_transition'; kind: 'cut' | 'fade'; seconds?: number }
  | { type: 'go_live' }
  | { type: 'end_show' }
  | { type: 'select_item'; itemId: string }
  /** Selects a section of the service: new items go at its end. */
  | { type: 'select_group'; groupId: string }
  /** A new section: empty, after the last one, or with its heading just above the item `from`. */
  | { type: 'add_group'; name: string; from?: string }
  | { type: 'rename_group'; groupId: string; name: string }
  | { type: 'move_group'; groupId: string; before: string | null }
  /** Takes away the heading only. Its items join the section above. */
  | { type: 'delete_group'; groupId: string }
  /** An empty slot. The next item added while it is selected takes its place. */
  | { type: 'add_slot'; title: string; after?: string }
  | { type: 'go_to_cue'; itemId: string; cueIndex: number }
  | { type: 'next' }
  | { type: 'prev' }
  | { type: 'clear_layer'; layer: LayerKind }
  | { type: 'set_layer_opacity'; layer: LayerKind; opacity: number }
  | { type: 'restore_layer'; layer: LayerKind }
  | { type: 'clear_all' }
  /** Covers the audience (Full) screens with Black or the logo; null lets go. The show behind it does not change. */
  | { type: 'set_hold'; hold: Hold | null }
  | { type: 'set_logo'; file: FileRef | null }
  | { type: 'add_library_song'; libraryId: string }
  | { type: 'add_song_from_lyrics'; title: string; lyrics: string; linesPerSlide?: 1 | 2 | 3 | 4; after?: string }
  /** Adds songs to the library only; the service stays as it is. A song already there word for word is left alone. */
  | { type: 'import_songs'; songs: SongInput[] }
  | { type: 'add_countdown'; title: string; seconds?: number; until?: string; after?: string }
  | { type: 'add_text_item'; title: string; text: string; after?: string }
  | { type: 'import_notes'; name: string; text?: string; format?: 'txt' | 'md' | 'pdf' | 'paste'; paragraphs?: DocxParagraph[]; skipped?: Partial<Skipped> }
  | { type: 'close_notes' }
  /** `after` null: the end of the service, or of the selected section. */
  | { type: 'add_notes'; items: NotesItemInput[]; after?: string | null }
  /** Adds a Bible passage, found and split in main (passage.ts), as a text item. Never changes what is live. */
  | { type: 'add_scripture'; reference: string; after?: string }
  | { type: 'edit_lyrics'; scope: 'service' | 'library'; itemId: string; lyrics: string; linesPerSlide: 1 | 2 | 3 | 4 }
  /** Clears the mark on unverified lyrics: these slides, or the whole song. The operator only. */
  | { type: 'mark_lyrics_reviewed'; documentId?: number; itemId: string; slideIds?: string[] }
  /** Several edits of the service as one step: all of them or none, and one Undo. `from` is the item new ones go after. */
  | { type: 'apply_edits'; from: string | null; fromGroup?: string | null; actions: Action[] }
  | { type: 'update_slide'; scope?: 'service' | 'library'; itemId: string; slideId: string; lines: string[] }
  | { type: 'delete_slide'; documentId?: number; itemId: string; slideId: string }
  | { type: 'fix_spelling'; documentId?: number; fixes: SpellingFix[] }
  | { type: 'ignore_word'; word: string }
  /** Replaces the slides of the sections named; other sections stay. A slide without an id is new; a section left empty goes. */
  | { type: 'edit_slides'; scope?: 'service' | 'library'; itemId: string; sections: SectionEdit[] }
  /** A slide's words, design and own background, in one step. Refused for the slide on screen unless `updateScreen`. */
  | { type: 'set_slide_design'; itemId: string; slideId: string; lines: string[]; design: SlideDesign | null; background: BackgroundSpec | null; updateScreen?: boolean }
  /** Copies a theme onto slides (null: back to plain). Their words and filled-in fields stay. */
  | { type: 'apply_theme'; itemId: string; slideIds: string[]; themeId: string | null; updateScreen?: boolean }
  /** Adds a text item with one slide made from a theme. */
  | { type: 'add_slide_from_theme'; themeId: string; words: string; after?: string }
  /** `updateSlides` also changes the slides that still look like the theme did, except the one on screen. */
  | { type: 'save_theme'; id?: string; name: string; elements: DesignElement[]; background: BackgroundSpec | null; updateSlides?: boolean }
  | { type: 'delete_theme'; id: string }
  | { type: 'set_arrangement'; scope?: 'service' | 'library'; itemId: string; sectionIds: string[] }
  | { type: 'rename_item'; scope?: 'service' | 'library'; itemId: string; title: string }
  /** Before another item, or to the end (null) of `groupId`. Without `groupId` it follows the item it goes before; null is no section. */
  | { type: 'move_item'; itemId: string; before: string | null; groupId?: string | null }
  | { type: 'undo' }
  | { type: 'redo' }
  | { type: 'delete_item'; itemId: string }
  | { type: 'set_lyric_style'; scope: StyleScope; itemId?: string; style: LyricStyle }
  | { type: 'reset_lyric_style'; scope: StyleScope; itemId?: string; fields?: (keyof LyricStyle)[] }
  | { type: 'apply_style_to_all_songs'; from: StyleScope; itemId?: string }
  /**
   * Spec 10.6: refused while on air, and with unsaved changes unless `discard` is true.
   * `sample` fills the new service with the sample Sunday and previews its first slide.
   */
  | { type: 'create_service'; name: string; discard?: boolean; sample?: boolean }
  /** `template` starts a new, unsaved service from the file and leaves the file alone. */
  | { type: 'open_service'; path: string; discard?: boolean; template?: boolean }
  /** Adds a macro, or changes the one with `macroId`. Saving never runs it. */
  | { type: 'save_macro'; macroId?: string; macro: MacroInput }
  | { type: 'delete_macro'; macroId: string }
  | { type: 'run_macro'; macroId: string }
  /** Drops the steps a waiting macro has left. */
  | { type: 'stop_macro' }
  /** Auto: lets macros and scheduled actions start by themselves, or stops them all. */
  | { type: 'arm_macros'; armed: boolean }
  /** Adds a scheduled action, or changes the one with `scheduleId`. */
  | { type: 'save_scheduled'; scheduleId?: string; event: ScheduleInput }
  | { type: 'delete_scheduled'; scheduleId: string }
  /** Leaves out one date of a scheduled action, or puts it back. */
  | { type: 'skip_scheduled'; scheduleId: string; date: string; skip: boolean }
  | MediaAction

/** Where a style edit is written (A1 5, Q-V): a song, the service, or all songs on this Mac. */
export type StyleScope = 'item' | 'service' | 'app'

export type ActionResult = { ok: true } | { ok: false; error: string; detail?: string }

/** What one output (or a preview) draws, bottom to top. Only visible layers are listed. */
export type SnapshotLayer =
  | { kind: 'background'; media: BackgroundSpec['media']; dim: number; opacity: number }
  | { kind: 'slide'; lines: string[]; opacity: number; style: ResolvedStyle; design?: DesignElement[]; band?: Band }
  | { kind: 'lowerThird'; title: string; subtitle: string; opacity: number }
  | { kind: 'overlay'; overlay: OverlayPicture; opacity: number }
  | MediaSnapshotLayer

/** What a Stage screen draws around its layers. `next` is null when that screen does not show the upcoming slide. */
export interface StagePicture {
  opacity?: number
  currentOpacity?: number
  current: string[]
  next: string[] | null
  clock: boolean
  notes?: string[]
  nextItem?: string
  message?: string
}

export interface Snapshot {
  clockOffset?: number
  stage?: StagePicture
  /** A flat color behind everything, for a video switcher to replace. Boxes are then drawn solid. */
  key?: string
  layers: SnapshotLayer[]
  /** The audience sees Black or `logo` instead of `layers` (hold.ts). */
  hold?: Hold
  logo?: MediaSnapshotLayer
  transition: { kind: 'cut' } | { kind: 'fade'; seconds: number }
  /** When this content takes effect (ms since epoch). */
  at: number
  /** Media URLs to load ahead: the next cue's picture or video (Q-X 5). */
  preload?: string[]
}

/** What an output reports after drawing: the test hook reads it (spec 1.1, Q-F). */
export interface FrameReport {
  layers: {
    kind: SnapshotLayer['kind']
    text?: string
    media?: string
    video?: string
    font?: string
    color?: string
    opacity: number
  }[]
  /** The key color behind a Stream screen's picture. */
  key?: string
  /** A Stage screen's own parts, as drawn. */
  stage?: Pick<StagePicture, 'next' | 'notes' | 'nextItem' | 'message'>
}
