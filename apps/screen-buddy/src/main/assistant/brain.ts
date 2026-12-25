// The port between the assistant's turn loop and a provider. The loop never sees HTTP; a provider never sees the show.
import type { ProblemKind } from '../../shared/assistant'

export interface Model {
  id: string
  name: string
}

export interface ToolSpec {
  name: string
  description: string
  /** JSON Schema of the input object. */
  inputSchema: Record<string, unknown>
}

export interface ToolCall {
  id: string
  name: string
  /** As the model sent it: nothing here is trusted. */
  input: unknown
}

export type Message =
  | { role: 'user'; text: string }
  /** `raw` is the provider's own form of this reply (reasoning signatures and so on), handed back untouched next time. */
  | { role: 'assistant'; text: string; calls: ToolCall[]; raw?: unknown }
  | { role: 'tool'; results: { id: string; name: string; text: string }[] }

export interface Reply {
  text: string
  calls: ToolCall[]
  raw?: unknown
}

export interface Ask {
  key: string
  model: string
  system: string
  messages: Message[]
  tools: ToolSpec[]
  signal: AbortSignal
  /** Reply text as it streams in. */
  onText(delta: string): void
}

export interface Brain {
  /** Tests the key: lists the chat models it can use, best default first in `defaultModel`. Throws BrainError. */
  models(key: string, signal: AbortSignal): Promise<{ models: Model[]; defaultModel: string }>
  /** One model step. Throws BrainError, or the abort reason when `signal` aborts. */
  ask(ask: Ask): Promise<Reply>
}

/** A provider failure, already sorted (spec 11.7). Carries no response body and no key. */
export class BrainError extends Error {
  constructor(
    readonly kind: ProblemKind,
    /** HTTP status or a short network code, for the one warn line. */
    readonly code: string,
    /** Seconds to wait, from the provider's retry-after header, if it said. */
    readonly retryAfter: number | null = null,
  ) {
    super(kind)
    this.name = 'BrainError'
  }
}
