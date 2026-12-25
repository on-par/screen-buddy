// The in-app assistant (spec 11): what main tells the control window, and the few things the page may ask for.
// No type here has room for an API key. A key goes one way only, from the Settings field to main.

export const PROVIDERS = {
  claude: { name: 'Claude', company: 'Anthropic', keySite: 'console.anthropic.com' },
  chatgpt: { name: 'ChatGPT', company: 'OpenAI', keySite: 'platform.openai.com' },
  grok: { name: 'Grok', company: 'xAI', keySite: 'console.x.ai' },
} as const
export type ProviderId = keyof typeof PROVIDERS
export const PROVIDER_IDS: ProviderId[] = ['claude', 'chatgpt', 'grok']
export const isProvider = (value: unknown): value is ProviderId => typeof value === 'string' && Object.hasOwn(PROVIDERS, value)

/** Why a request to the provider failed (spec 11.7). */
export type ProblemKind = 'auth' | 'unreachable' | 'provider' | 'limited' | 'offline'

export interface ProviderView {
  id: ProviderId
  state: 'off' | 'connecting' | 'connected' | 'error'
  /** Last four characters of the saved key. */
  ending: string | null
  /** The model the operator chose; null is Default. */
  model: string | null
  models: { id: string; name: string }[]
  /** Why Connect failed, as a sentence. */
  error: string | null
}

/** Spec 10.6: what an action may touch. */
export type Risk = 'read' | 'edit' | 'live'

export type ToolStatus = 'running' | 'waiting' | 'done' | 'failed' | 'refused' | 'denied' | 'expired' | 'stopped' | 'undone' | 'proposed' | 'discarded'

export type ChatEntry =
  | { kind: 'user'; id: string; text: string }
  | { kind: 'assistant'; id: string; text: string; streaming: boolean }
  | {
      kind: 'tool'
      id: string
      action: string
      summary: string
      risk: Risk
      status: ToolStatus
      /** The plain sentence of a failed, refused, denied or expired call. */
      error: string | null
      /** Set while this edit can be undone: pass it to `undo`. */
      undoId: string | null
    }

/** A confirm card (spec 11.5). */
export interface CardView {
  id: string
  /** On air, or an action that starts or ends the show: the card carries the LIVE tag. */
  live: boolean
  /** One plain sentence per action, in the order they run. */
  rows: { action: string; text: string }[]
  /** Milliseconds since epoch, on the Mac's real clock. */
  expiresAt: number
}

/** The assistant's edits, worked out but not made: nothing changes until the operator applies them all. */
export interface ProposalView {
  /** New whenever what the card says changes, so an Apply counts only for what was read. */
  id: string
  /** One plain sentence per edit, with the slides it takes away and the ones it puts in. */
  rows: { action: string; text: string; before: string[]; after: string[] }[]
  /** What the room would see change at once. Empty off air. */
  effects: string[]
  onAir: boolean
  /** Some of it is lyrics nobody has checked. */
  unverified: boolean
}

export type ActorKind = 'assistant' | 'client' | 'operator'
export type ActivityResult = 'proposed' | 'discarded' | 'done' | 'waiting' | 'denied' | 'expired' | 'failed' | 'refused' | 'undone'

/** One Activity row (spec 11.6). Never holds a secret: main redacts before it stores. */
export interface ActivityView {
  id: string
  /** Milliseconds since epoch. */
  at: number
  actor: { kind: ActorKind; name: string }
  action: string
  summary: string
  result: ActivityResult
  errorCode: string | null
  /** The error sentence, if the action did not happen. */
  detail: string | null
  /** The inputs, as short JSON text. */
  inputs: string
  undoable: boolean
}

export interface AssistantView {
  providers: ProviderView[]
  active: ProviderId | null
  /** "Let the assistant press Next and Prev without asking". */
  letStep: boolean
  chat: ChatEntry[]
  /** idle: ready to type. working: a turn is running. waiting: a card needs the operator. */
  status: 'idle' | 'working' | 'waiting'
  /** The last request's problem, until the next one starts. `retryAt` is set while one automatic retry is pending. */
  problem: { kind: ProblemKind; retryAt: number | null } | null
  /** A message the provider did not take: the composer gets it back. A new id means put it in again. */
  unsent: { id: number; text: string } | null
  /** Oldest first; the shortcuts answer the first one. */
  cards: CardView[]
  proposal: ProposalView | null
  /** Newest first. */
  activity: ActivityView[]
}

/** What the page may ask main to do. Only `answer` and `apply` approve anything, and only a click or shortcut sends them. */
export type AssistantCommand =
  | { type: 'send'; text: string }
  | { type: 'stop' }
  /** Try again or Try now after a problem. */
  | { type: 'retry' }
  /** Cancel the pending automatic retry. */
  | { type: 'cancel_retry' }
  | { type: 'new_chat' }
  | { type: 'answer'; cardId: string; allow: boolean }
  | { type: 'apply'; proposalId: string }
  | { type: 'discard'; proposalId: string }
  /** An Activity row id, or a tool row's undoId (they are the same ids). */
  | { type: 'undo'; id: string }
  | { type: 'connect'; provider: ProviderId; key: string }
  | { type: 'disconnect'; provider: ProviderId }
  | { type: 'model'; provider: ProviderId; model: string | null }
  | { type: 'let_step'; on: boolean }

export type CommandResult = { ok: true } | { ok: false; error: string }

/** `window.assistant` in the control window. */
export interface AssistantBridge {
  view(): Promise<AssistantView>
  onView(listener: (view: AssistantView) => void): () => void
  command(command: AssistantCommand): Promise<CommandResult>
  /** The clipboard's text for the key field's Paste button. Only answers while the control window is focused. */
  paste(): Promise<string>
}
