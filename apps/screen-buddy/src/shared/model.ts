// Show data shared by the main process, the control window and the outputs (spec 16, the parts that exist so far).
import type { BackgroundSpec, FileRef, MediaAction, MediaItem, MediaSnapshotLayer } from './media'

export interface Rect {
  x: number
  y: number
  width: number
  height: number
}

export interface DisplayInfo {
  id: string
  label: string
  bounds: Rect
}

export type LayerKind = 'background' | 'slide' | 'lowerThird' | 'overlay'

export type MediaRef = { type: 'builtin'; id: 'aurora' } | FileRef

export interface Slide {
  id: string
  content: { type: 'text'; lines: string[] }
  edited: boolean
}

export interface Section {
  id: string
  name: string
  slides: Slide[]
}

export interface SongItem {
  kind: 'song'
  id: string
  title: string
  credit?: { title: string; subtitle: string }
  linesPerSlide: 1 | 2 | 3 | 4
  sections: Section[]
  /** Section ids in the order they are sung; repeats allowed. */
  arrangement: string[]
  themeId: string
  background?: MediaRef
}

export type Item = SongItem | MediaItem

export type Layer =
  | { kind: 'background'; content: BackgroundSpec | null; cleared: boolean; opacity: number }
  | { kind: 'slide'; content: { itemId: string; slideId: string } | null; cleared: boolean; opacity: number }
  | { kind: 'lowerThird' | 'overlay'; content: null; cleared: boolean; opacity: number }

export interface Service {
  id: string
  name: string
  items: Item[]
  transition: { kind: 'cut'; seconds: number }
  /** Fixed order: background, slide, lowerThird, overlay. */
  layers: Layer[]
  /** The last live cue. */
  live: { itemId: string | null; cueIndex: number | null }
  /** Plays behind every song without its own background (A2). */
  defaultBackground?: BackgroundSpec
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
  layout: 'full'
  target: ScreenTarget
}

/** Spec 14.1, the states this slice has. */
export type ScreenStatus = 'ready' | 'live' | 'lost'

/** One cue: a slide at a position in an item's arrangement. */
export interface CueRef {
  itemId: string
  cueIndex: number
}

/** Everything the operator (or a later API) can ask the show to do. Names follow spec 10.6. */
export type Action =
  | { type: 'add_screen'; name: string; target: { type: 'display'; displayId: string } | { type: 'window' } }
  | { type: 'assign_display'; screenId: string; displayId: string }
  | { type: 'reconnect'; screenId: string }
  | { type: 'go_live' }
  | { type: 'end_show' }
  | { type: 'select_item'; itemId: string }
  | { type: 'go_to_cue'; itemId: string; cueIndex: number }
  | { type: 'next' }
  | { type: 'prev' }
  | { type: 'clear_layer'; layer: LayerKind }
  | { type: 'restore_layer'; layer: LayerKind }
  | { type: 'clear_all' }
  | MediaAction

export type ActionResult = { ok: true } | { ok: false; error: string }

/** What one output (or a preview) draws, bottom to top. Only visible layers are listed. */
export type SnapshotLayer =
  | { kind: 'background'; media: BackgroundSpec['media']; dim: number; opacity: number }
  | { kind: 'slide'; lines: string[]; opacity: number }
  | MediaSnapshotLayer

export interface Snapshot {
  layers: SnapshotLayer[]
  transition: { kind: 'cut' }
  /** When this content takes effect (ms since epoch). */
  at: number
  /** Media URLs to load ahead: the next cue's video (Q-X 5). */
  preload?: string[]
}

/** What an output reports after drawing: the test hook reads it (spec 1.1, Q-F). */
export interface FrameReport {
  layers: { kind: SnapshotLayer['kind']; text?: string; media?: string; video?: string; opacity: number }[]
}
