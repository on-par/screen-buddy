import type { VideoClock } from './media'
import type { CueRef, LayerKind, ScreenStatus, Snapshot } from './model'

// What the main process sends the control window: everything it renders, already worked out.

export interface CueView {
  cueIndex: number
  number: string
  section: string
  lines: string[]
  thumb: Snapshot
  /** Set on a media cue. */
  media?: 'image' | 'video'
}

export interface LayerView {
  kind: LayerKind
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

export interface ControlView {
  items: { id: string; title: string; cues: CueView[] }[]
  selectedItemId: string | null
  live: CueRef | null
  next: (CueRef & { lines: string[]; section: string; thumb: Snapshot }) | null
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
  /** The live video cue's transport (A3). */
  video: VideoView | null
}

export interface VideoView {
  itemId: string
  slideId: string
  title: string
  url: string
  duration: number
  clock: VideoClock
  sound: boolean
  volume: number
}
