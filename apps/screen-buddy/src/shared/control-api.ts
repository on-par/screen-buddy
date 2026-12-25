// The LAN control API (ADR-012): the wire shapes the Mac and the iPad and iPhone app agree on. Frozen at v1. Within v1,
// fields, codes, capabilities and frames are only added, and a client ignores what it does not know. The golden files
// in control-fixtures/ are the same contract for the Swift side. Nothing here carries a file path or media URL.
import type { Hold } from './hold'
import type { VideoClock, VideoEnd } from './media'
import type { CueRef, Item, LayerKind, LowerThird, Overlay, SavedLowerThird, Screen, ScreenStatus } from './model'
import type { WatchedScreen } from './watch'

export { WATCH_PORT } from './watch'

/** What a request says in `CONTROL_API_HEADER`. */
export const CONTROL_API_MAJOR = 1
/** What every `/api/v1` response says in the same header. */
export const CONTROL_API_VERSION = '1.1'
export const CONTROL_API_HEADER = 'X-ScreenBuddy-Api'
/** One listener for MCP (`/mcp`) and this API (`/api/v1`). */
export const CONTROL_PORT = 7412
export const CONTROL_SERVICE_TYPE = '_screenbuddy._tcp'

/** `edit` is off when a device pairs; only the operator turns it on, at the Mac. */
export const TOKEN_SCOPES = ['read', 'live', 'edit'] as const
export type TokenScope = (typeof TOKEN_SCOPES)[number]

/**
 * What this version of the app can do for a device. Each one is true once every action it needs exists (catalog.ts).
 * `stream` is always false: only the Mac starts and stops the livestream. Its status is in `screens`.
 */
export const CAPABILITIES = [
  'cues', 'layers', 'hold', 'graphics', 'countdownPause', 'video', 'music', 'stageMessage', 'stream', 'macros', 'slideText',
] as const
export type Capability = (typeof CAPABILITIES)[number]
export type Capabilities = Record<Capability, boolean>

export const CONTROL_ERROR_CODES = [
  'bad_request', 'unsupported_version', 'unauthorized', 'wrong_code', 'pairing_closed', 'missing_scope', 'action_not_allowed',
  'not_found', 'unknown_action', 'method_not_allowed', 'stale_command', 'stale_slide', 'too_large', 'unsupported_media_type',
  'refused', 'rate_limited', 'internal', 'no_picture',
] as const
export type ErrorCode = (typeof CONTROL_ERROR_CODES)[number]

export const CONTROL_ERROR_STATUS: Record<ErrorCode, number> = {
  bad_request: 400,
  unsupported_version: 400,
  unauthorized: 401,
  wrong_code: 401,
  pairing_closed: 403,
  missing_scope: 403,
  action_not_allowed: 403,
  not_found: 404,
  unknown_action: 404,
  method_not_allowed: 405,
  stale_command: 409,
  stale_slide: 409,
  too_large: 413,
  unsupported_media_type: 415,
  refused: 422,
  rate_limited: 429,
  internal: 500,
  no_picture: 503,
}

export const CONTROL_WS_CLOSE_CODES = {
  /** The Mac turned remote control off or is quitting. */
  goingAway: 1001,
  /** The device sent something this version does not take. */
  badRequest: 4400,
  /** The device was removed or ended its session. */
  unauthorized: 4401,
  /** The device stopped answering, or fell too far behind. */
  timeout: 4408,
} as const

/** Whole numbers that only go up, also across restarts. `live` and `service` are the revision that last changed that part. */
export interface Revisions {
  revision: number
  /** Last change of what Next, Prev and the video controls act on, or of the cues Next and Prev would take. */
  liveRevision: number
  /** Last change of anything in `ServiceOutline`. */
  serviceRevision: number
}

// ---- State

interface LayerState {
  cleared: boolean
  opacity: number
}

export type ControlLayer = LayerState & (
  /** `name` is the item's or background's name; null when the layer is empty. */
  | { kind: Extract<LayerKind, 'background' | 'slide'>; name: string | null }
  | { kind: 'lowerThird'; content: LowerThird | null }
  | { kind: 'overlay'; content: Overlay | null }
)

export interface ControlScreen {
  id: string
  name: string
  layout: Screen['layout']
  status: ScreenStatus
  /** Whether it has a snapshot. A Stage screen is always `private`: its picture never leaves the Mac this way. */
  preview: WatchedScreen['state']
  /** The words on it, or "Background only" and the like. */
  label: string
}

interface ControlMedia {
  itemId: string
  slideId: string
  title: string
  duration: number
  clock: VideoClock
  /** Waiting for Go Live. */
  queued: boolean
}

/** The live video or audio cue. `end` is null for audio. */
export interface ControlVideo extends ControlMedia {
  kind: 'video' | 'audio'
  end: VideoEnd | null
}

/** The music bed. `fadeAt`: when its fade out began. */
export interface ControlMusic extends ControlMedia {
  fadeAt: number | null
}

/** Everything that changes during a service. All times are ms since epoch on the Mac's clock; `now` is that clock. */
export interface ControlState extends Revisions {
  now: number
  /** Changes when another service replaces this one. */
  documentId: number
  serviceName: string
  onAir: boolean
  hold: Hold | null
  /** Whether there is a logo to hold on. */
  hasLogo: boolean
  live: CueRef | null
  /** The slide on the Slide layer, which can outlast its place in the arrangement (`live`). */
  onScreen: { itemId: string; slideId: string } | null
  next: CueRef | null
  /** Bottom to top: background, slide, lowerThird, overlay. */
  layers: ControlLayer[]
  screens: ControlScreen[]
  video: ControlVideo | null
  music: ControlMusic | null
  /** The private message on Stage screens; `screenId` null means all of them. */
  stageMessage: { text: string; screenId: string | null; until: number | null } | null
  /** The macro waiting to go on, and its next step in words. */
  macroRun: { macroId: string; name: string; resumeAt: number; next: string } | null
}

/** One slide's words. `stateRevision` is opaque and differs whenever the words do. */
export interface SlideText {
  itemId: string
  slideId: string
  lines: string[]
  stateRevision: string
}

export interface OutlineCue {
  cueIndex: number
  slideId: string
  section: string
  /** To show in a list. */
  lines: string[]
  media: 'image' | 'video' | 'audio' | null
  duration: number | null
  unverified: boolean
  /** What `update_slide_text` starts from. Only on song and text slides. */
  edit?: Pick<SlideText, 'lines' | 'stateRevision'>
}

export interface OutlineItem {
  id: string
  kind: Item['kind']
  title: string
  /** The service section it is in. */
  groupId: string | null
  /** A countdown's length or end, in words. */
  countdown: string | null
  cues: OutlineCue[]
}

/** The service in play order, and what a device can pick from. Asked for again when `serviceRevision` changes. */
export interface ServiceOutline {
  revision: number
  serviceRevision: number
  documentId: number
  name: string
  groups: { id: string; name: string }[]
  items: OutlineItem[]
  /** `problem`: why it can't run now. */
  macros: { id: string; name: string; problem: string | null }[]
  /** Lower thirds saved on the Mac. */
  lowerThirds: SavedLowerThird[]
}

// ---- Requests and replies

/** The only answer an unpaired device gets. */
export interface HelloResponse {
  app: 'Screen Buddy'
  appVersion: string
  api: string
  host: { id: string; name: string }
  /** Whether the Mac is showing a pairing code now. */
  pairing: boolean
  capabilities: Capabilities
}

export interface PairRequest {
  /** The six digits on the Mac. */
  code: string
  deviceName: string
  /** What the device would like. It gets `read` and those the operator allows. One this Mac does not know is ignored. */
  scopes?: string[]
}

export interface PairResponse {
  clientId: string
  /** Sent this once. The Mac keeps only its hash. */
  token: string
  scopes: TokenScope[]
  host: HelloResponse['host']
}

export interface ActionRequest<Args extends Record<string, unknown> = Record<string, unknown>> {
  /** New for each press, the same for each retry of it. */
  commandId: string
  /** The newest `revision` the device had seen. */
  baseRevision: number
  args: Args
}

export interface ActionResponse extends Revisions {
  ok: true
}

/** Reserved: the one edit a device may make. Not in the show's own `Action` until it is built. */
export type UpdateSlideTextArgs = { itemId: string; slideId: string; lines: string[]; stateRevision: string }
export type UpdateSlideTextAction = { type: 'update_slide_text' } & UpdateSlideTextArgs

export interface SlideTextActionResponse extends ActionResponse {
  slide: SlideText
  /** Whether a live audience could see that slide change. */
  onScreen: boolean
}

export interface ErrorResponse {
  ok: false
  code: Exclude<ErrorCode, 'stale_slide'>
  /** A sentence to show. */
  error: string
  /** On `stale_command`: how far the show has moved on. */
  revision?: number
}

/** Someone else changed the slide first. `current` is what it says now. */
export interface StaleSlideErrorResponse {
  ok: false
  code: 'stale_slide'
  error: string
  revision: number
  current: SlideText
}

// ---- Events

interface Frame<Type extends string, Data> {
  v: typeof CONTROL_API_MAJOR
  type: Type
  revision: number
  /** When it was sent (ms since epoch). */
  ts: number
  data: Data
}

export type WsHelloFrame = Frame<'hello', { api: string; clientId: string; scopes: TokenScope[]; capabilities: Capabilities; state: ControlState }>
export type WsStateFrame = Frame<'state', ControlState>
export type WsServiceChangedFrame = Frame<'service.changed', { serviceRevision: number; documentId: number }>
export type WsAccessFrame = Frame<'access', { scopes: TokenScope[] }>
/** `host`: removed at the Mac. `device`: the device ended its own session. */
export type WsRevokedFrame = Frame<'revoked', { reason: 'host' | 'device' }>
export type WsFrame = WsHelloFrame | WsStateFrame | WsServiceChangedFrame | WsAccessFrame | WsRevokedFrame

// ---- Checks for what a device sends. Nothing from the network is trusted before these.

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value)
const isName = (value: unknown, longest: number): value is string => typeof value === 'string' && value.trim() !== '' && value.length <= longest
const SCOPES: readonly unknown[] = TOKEN_SCOPES

export const isTokenScope = (value: unknown): value is TokenScope => SCOPES.includes(value)

export const isPairRequest = (value: unknown): value is PairRequest =>
  isRecord(value) && typeof value['code'] === 'string' && /^\d{6}$/.test(value['code']) && isName(value['deviceName'], 100) &&
  (value['scopes'] === undefined || (Array.isArray(value['scopes']) && value['scopes'].every((scope) => typeof scope === 'string')))

export const isActionRequest = (value: unknown): value is ActionRequest =>
  isRecord(value) && isName(value['commandId'], 100) &&
  typeof value['baseRevision'] === 'number' && Number.isSafeInteger(value['baseRevision']) && value['baseRevision'] >= 0 &&
  isRecord(value['args'])

/** Each line is one line: a line break inside one would count as a change nobody made. */
export const isUpdateSlideTextArgs = (value: unknown): value is UpdateSlideTextArgs =>
  isRecord(value) && isName(value['itemId'], 200) && isName(value['slideId'], 200) && isName(value['stateRevision'], 200) &&
  Array.isArray(value['lines']) && value['lines'].every((line) => typeof line === 'string' && !/[\r\n]/.test(line))
