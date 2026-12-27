import type { BackgroundSpec, BinMedia, VideoEnd, VideoClock } from './media'
import type { Item, CueRef, LayerKind, LowerThird, Overlay, SavedLowerThird, Screen, ScreenStatus, Snapshot } from './model'
import type { SlideDesign, Theme } from './design'
import type { Hold } from './hold'
import type { StageFields } from './stage'
import type { Group } from './groups'
import type { StreamFields } from './stream'
import type { LyricStyle } from './style'
import type { NotesDoc } from './notes'
import type { Macro, MacroRecord } from './macro'
import type { Occurrence, ScheduledEvent, ScheduleRecord } from './schedule'

// What the main process sends the control window: everything it renders, already worked out.

export interface CueView {
  cueIndex: number
  slideId: string
  /** Name of the media put on this slide, if any. */
  background?: string
  number: string
  section: string
  lines: string[]
  thumb: Snapshot
  /** Set on a media cue. */
  media?: 'image' | 'video' | 'audio'
  video?: { slideId: string; end: VideoEnd }
  /** Set on an audio cue: whether it keeps playing as a music bed. */
  music?: { slideId: string; on: boolean }
  duration?: number
  /** Lyrics the assistant wrote, not reviewed yet. */
  unverified?: true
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
  /** What Lower third or Overlay holds, to fill its editor. */
  content?: LowerThird | Overlay
}

export interface ScreenView {
  id: string
  name: string
  kind: 'display' | 'window'
  layout: Screen['layout']
  /** What it shows, or would show, as a Stage screen. */
  stage: StageFields
  /** What it sends, or would send, as a Stream screen. */
  stream: StreamFields
  /** The layers this screen carries, bottom to top: a Stage screen takes only Slide and Overlay (AC 17), a Stream screen what it is set to. */
  carries: LayerKind[]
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
  slides: { id: string; lines: string[]; thumb: Snapshot; design?: SlideDesign; background: BackgroundSpec | null; unverified?: true }[]
}

export interface ItemView {
  kind: Item['kind']
  countdown?: string
  id: string
  /** The service section it is in, if any. */
  groupId?: string
  title: string
  cues: CueView[]
  linesPerSlide: 1 | 2 | 3 | 4
  sections: SectionView[]
  /** What plays behind its slides that bring nothing of their own. */
  background: BackgroundSpec | null
  /** Play order: section ids, repeats allowed. */
  arrangement: string[]
  /** The song's own style, if it has one (OWN STYLE badge). */
  style: LyricStyle | null
  /** A text item's speaker notes (spec 9.3): shown in Build, never on screens. */
  notes: string[]
}

/** What a menu item opens in the control window. */
export type MenuTarget = 'media' | 'settings' | 'shortcuts'

/** A question for the operator, shown as a dialog in the control window (13.4, 13.11, 14.6). The answer goes back by id. */
export interface AskView {
  id: number
  title: string
  detail: string
  answers: { id: string; label: string; tone: 'primary' | 'destructive' | 'plain' }[]
}

/** A macro as the control window lists it. */
export interface MacroView extends Macro {
  /** Its steps in words, each with why it can't run now, if so. */
  lines: { text: string; problem?: string }[]
  /** Its trigger in words. */
  when?: string
  triggerProblem?: string
}

/** A scheduled action as the control window lists it. */
export interface ScheduledView extends ScheduledEvent {
  /** What it runs, in words. */
  name: string
  /** "Sundays at 8:30 AM". */
  when: string
  /** The next time it comes up, skipped or not; null when it never will again. */
  next: (Occurrence & { skipped: boolean }) | null
  /** When `next` is skipped: the time after it that is not. */
  following: number | null
  /** Why it can't run as things are. */
  problem?: string
  /** What another scheduled action does to it. */
  conflict?: string
}

/** One file in the media bin. `used`: something in the service shows or plays it. */
export interface MediaView extends BinMedia {
  used: boolean
}

export interface ControlView {
  macros: MacroView[]
  /** The macro waiting to go on, and its next step. */
  macroRun: { macroId: string; name: string; resumeAt: number; next: string } | null
  /** Auto: whether macros and scheduled actions may start by themselves. */
  macrosArmed: boolean
  /** The latest runs, newest first. */
  macroLog: MacroRecord[]
  /** Scheduled actions, soonest first. */
  schedule: ScheduledView[]
  /** How the latest ones went, newest first. */
  scheduleLog: ScheduleRecord[]
  /** Every media file the service has: its bin, then files used without being in the bin, except PDF deck pages. */
  media: MediaView[]
  ask: AskView | null
  songBackground: { name: string; spec: BackgroundSpec } | null
  defaultBackground: { name: string; spec: BackgroundSpec }
  /** The slide on the Slide layer, which can outlast its place in the arrangement (`live`). */
  onScreen: { itemId: string; slideId: string } | null
  /** Changes when another service replaces this one; item ids start over. */
  documentId: number
  canUndo: boolean
  canRedo: boolean
  library: { id: string; title: string; firstLine: string }[]
  /** Names of the saved service templates, in alphabetical order. */
  templates: string[]
  items: ItemView[]
  /** The service's named sections, in order. */
  groups: Group[]
  selectedItemId: string | null
  /** The selected section, while no item is selected: new items go into it. */
  selectedGroupId: string | null
  live: CueRef | null
  /** `group`: the service section Next goes into, when that is another one. */
  next: (CueRef & { lines: string[]; section: string; group?: string; thumb: Snapshot }) | null
  transition: { kind: 'cut' | 'fade'; seconds: number }
  onAir: boolean
  /** What covers the audience screens, if anything (B, L). */
  hold: Hold | null
  logo: { name: string; url: string } | null
  /** Dock order, top to bottom: Overlay, Lower third, Slide, Background. */
  layers: LayerView[]
  screens: ScreenView[]
  /** Displays a screen may use: every connected display except the operator's. */
  displays: DisplayView[]
  /** A free name for the next screen ("Screen 2"). */
  suggestedName: string
  /** The private message on Stage screens now, and where it shows. */
  stageMessage: { text: string; to: string; until: number | null } | null
  lostChip: string | null
  banner: { screenId: string; title: string; detail: string } | null
  /** `undo` offers Undo with it, `saveFailed` Try again and Save As. */
  notice: { id: number; text: string; undo?: boolean; saveFailed?: true } | null
  /** Lower thirds saved on this Mac, ready to show. */
  lowerThirds: SavedLowerThird[]
  /** The looks saved on this Mac for slides (issue 18). */
  themes: Theme[]
  /** Notes waiting in the review sheet (spec 9.5): a new id opens the sheet. */
  review: { id: number; doc: NotesDoc } | null
  /** Lyric style levels above the songs (A1 5): this service's, and all songs' on this Mac. */
  serviceStyle: LyricStyle | null
  appStyle: LyricStyle
  /** The live video cue's transport (A3). */
  mediaCue: { itemId: string; slideId: string; fit: 'fit' | 'fill' } | null
  video: VideoView | null
  music: MusicView | null
}

/** The music bed, playing or waiting for Go Live. */
export interface MusicView {
  itemId: string
  slideId: string
  title: string
  duration: number
  clock: VideoClock
  queued: boolean
  sound: boolean
  volume: number
  fadeAt?: number
}

export interface VideoView {
  end?: VideoEnd
  audioOnly?: boolean
  /** Marked as a music bed, but paused: it becomes the bed when it plays. */
  music?: boolean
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
