import type { BackgroundSpec, VideoClock, VideoEnd } from './media'
import type { Item, CueRef, LayerKind, ScreenStatus, Snapshot } from './model'
import type { LyricStyle } from './style'

// What the main process sends the control window: everything it renders, already worked out.

export interface CueView {
  cueIndex: number
  number: string
  section: string
  lines: string[]
  thumb: Snapshot
  /** Set on a media cue. */
  media?: 'image' | 'video' | 'audio'
  video?: { slideId: string; end: VideoEnd }
  duration?: number
}

export interface LayerView {
  kind: LayerKind
  opacity: number
  key: string
  name: string
  detail: string
  empty: boolean
  cleared: boolean
  thumb: Snapshot | null
}

export interface ScreenView {
  id: string
  name: string
  kind: 'display' | 'window'
  layout: 'full' | 'stage'
  status: ScreenStatus
  subtitle: string
  port: string
  lastSeenAt: number | null
  snapshot: Snapshot
  /** Text of the visible slide, or "Nothing live": what the preview shows, for people and tests. */
  label: string
}

export interface DisplayView {
  id: string
  label: string
  size: string
  /** Name of the screen that uses this display, if any. */
  usedBy: string | null
}

/** A song's sections for the Build view: each slide once, with its thumbnail. */
export interface SectionView {
  id: string
  name: string
  slides: { id: string; lines: string[]; thumb: Snapshot }[]
}

export interface ItemView {
  kind: Item['kind']
  credit?: { title: string; subtitle: string }
  countdown?: string
  id: string
  title: string
  cues: CueView[]
  linesPerSlide: 1 | 2 | 3 | 4
  sections: SectionView[]
  /** Play order: section ids, repeats allowed. */
  arrangement: string[]
  /** The song's own style, if it has one (OWN STYLE badge). */
  style: LyricStyle | null
}

export interface ControlView {
  songBackground: { name: string; spec: BackgroundSpec } | null
  defaultBackground: { name: string; spec: BackgroundSpec }
  onScreenItem: string | null
  canUndo: boolean
  canRedo: boolean
  library: { id: string; title: string; firstLine: string }[]
  items: ItemView[]
  selectedItemId: string | null
  live: CueRef | null
  next: (CueRef & { lines: string[]; section: string; thumb: Snapshot }) | null
  transition: { kind: 'cut' | 'fade'; seconds: number }
  onAir: boolean
  /** Dock order, top to bottom: Overlay, Lower third, Slide, Background. */
  layers: LayerView[]
  screens: ScreenView[]
  /** Displays a screen may use: every connected display except the operator's. */
  displays: DisplayView[]
  /** A free name for the next screen ("Screen 2"). */
  suggestedName: string
  lostChip: string | null
  banner: { screenId: string; title: string; detail: string } | null
  notice: { id: number; text: string } | null
  /** Lyric style levels above the songs (A1 5): this service's, and all songs' on this Mac. */
  serviceStyle: LyricStyle | null
  appStyle: LyricStyle
  /** The live video cue's transport (A3). */
  mediaCue: { itemId: string; slideId: string; fit: 'fit' | 'fill' } | null
  video: VideoView | null
}

export interface VideoView {
  end?: VideoEnd
  audioOnly?: boolean
  queued?: boolean
  itemId: string
  slideId: string
  title: string
  url: string
  duration: number
  clock: VideoClock
  sound: boolean
  volume: number
}
