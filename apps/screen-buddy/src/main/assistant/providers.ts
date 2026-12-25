// The three providers behind the Brain port (spec 1.1, 11.3, 11.7), through the Vercel AI SDK, each called directly.
// Nothing from a request or a response leaves this file in an error or a log line: only a status or a short code does.
import { createAnthropic } from '@ai-sdk/anthropic'
import { createOpenAI } from '@ai-sdk/openai'
import { createXai } from '@ai-sdk/xai'
import { APICallError, jsonSchema, streamText, tool, type LanguageModel, type ModelMessage, type ToolSet } from 'ai'
import type { ProviderId } from '../../shared/assistant'
import { warn } from '../../shared/warn'
import { BrainError, type Ask, type Brain, type Message, type Model, type Reply, type ToolSpec } from './brain'

const MAX_OUTPUT_TOKENS = 8192

interface Connection {
  apiKey: string
  baseURL: string
  fetch: typeof fetch
}

interface Provider {
  /** Always passed on: without it the SDK reads ANTHROPIC_BASE_URL or OPENAI_BASE_URL, which could send the key elsewhere. */
  baseURL: string
  /** Path and query of the models list. */
  list: string
  headers(key: string): Record<string, string>
  model(connection: Connection, id: string): LanguageModel
  /** Text chat models that can call tools. The lists do not say, so their names have to. */
  usable(id: string): boolean
  /** The fast, low-cost family. */
  fast: RegExp
}

const bearer = (key: string) => ({ authorization: `Bearer ${key}` })
const NOT_OPENAI_CHAT =
  /audio|realtime|live|image|transcribe|translate|tts|whisper|embedding|moderation|instruct|search|codex|deep-research|^gpt-5-chat|^o1-(mini|preview)/
const NOT_GROK_CHAT = /image|imagine|video|voice|audio|tts|stt|embedding|code|build|multi-agent/

const SPECS: Record<ProviderId, Provider> = {
  claude: {
    baseURL: 'https://api.anthropic.com/v1',
    list: '/models?limit=100',
    headers: key => ({ 'x-api-key': key, 'anthropic-version': '2023-06-01' }),
    model: (connection, id) => createAnthropic(connection)(id),
    usable: id => /^claude-(?!2|instant)/.test(id),
    fast: /haiku/,
  },
  chatgpt: {
    baseURL: 'https://api.openai.com/v1',
    list: '/models',
    headers: bearer,
    model: (connection, id) => createOpenAI(connection).responses(id),
    usable: id => /^(gpt-|o\d)/.test(id) && !NOT_OPENAI_CHAT.test(id),
    // Since GPT-6 the low-cost tier is called luna; mini is its name in the generations before.
    fast: /^gpt-.*-(mini|luna)(-\d{4}-\d\d-\d\d)?$/,
  },
  grok: {
    baseURL: 'https://api.x.ai/v1',
    list: '/models',
    headers: bearer,
    model: (connection, id) => createXai(connection).responses(id),
    usable: id => id.startsWith('grok-') && !NOT_GROK_CHAT.test(id),
    fast: /-(fast|mini)(-|$)/,
  },
}

// Nothing is kept at the provider. The SDK then asks for the reasoning in encrypted form, which `raw` carries to the next step.
const PROVIDER_OPTIONS = { openai: { store: false }, xai: { store: false } }

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

// ---- Errors ----

const clamped = (seconds: number) => (Number.isNaN(seconds) ? null : Math.min(600, Math.max(1, Math.ceil(seconds))))

/** Seconds to wait, 1 to 600, or null if the provider did not say. */
function retryAfter(headers: Headers): number | null {
  const ms = headers.get('retry-after-ms')
  if (ms && !Number.isNaN(Number(ms))) return clamped(Number(ms) / 1000)
  const after = headers.get('retry-after')
  if (!after) return null
  return clamped(Number.isNaN(Number(after)) ? (Date.parse(after) - Date.now()) / 1000 : Number(after))
}

function refused(status: number, body: string, headers: Headers): BrainError {
  const code = String(status)
  // xAI answers 400, not 401, to a key it does not know.
  const badKey = status === 400 && /(invalid|incorrect)[^"]{0,20}api[ _-]?key/i.test(body)
  if (status === 401 || status === 403 || badKey) return new BrainError('auth', code)
  // Out of credit: waiting does not help.
  if (/"(code|type)"\s*:\s*"insufficient_quota"/.test(body)) return new BrainError('provider', 'insufficient_quota')
  if (status === 429) return new BrainError('limited', code, retryAfter(headers))
  return new BrainError('provider', code)
}

/** The error and its causes, outermost first. */
function chain(error: unknown): Error[] {
  const errors: Error[] = []
  for (let at = error; at instanceof Error && !errors.includes(at); at = at.cause) errors.push(at)
  return errors
}

/** The short code of a failed connection, or null if the error is something else. */
function networkCode(error: unknown): string | null {
  const errors = chain(error)
  for (const { code, message } of errors as (Error & { code?: unknown })[]) {
    if (typeof code === 'string' && /^(E[A-Z]+|EAI_AGAIN|UND_ERR_\w+)$/.test(code)) return code
    // Electron's net.fetch puts Chromium's code in the message.
    const chromium = /net::(ERR_[A-Z_]+)/.exec(message)?.[1]
    if (chromium) return chromium
  }
  // fetch reports every connection failure as a TypeError; the SDK wraps some of them in an API call error without a status.
  return errors.some(at => at instanceof TypeError || (APICallError.isInstance(at) && at.statusCode === undefined)) ? 'NETWORK' : null
}

/** Sorts anything the SDK or fetch throws. The SDK's errors hold the whole request and response: none of it is passed on. */
function sorted(error: unknown): BrainError {
  if (error instanceof BrainError) return error
  // A status under 400: the answer began well, then the connection or the content broke.
  if (isRecord(error) && typeof error['statusCode'] === 'number' && error['statusCode'] >= 400) {
    const headers = APICallError.isInstance(error) ? error.responseHeaders : undefined
    const body = typeof error['responseBody'] === 'string' ? error['responseBody'] : JSON.stringify([error['data']])
    return refused(error['statusCode'], body, new Headers(headers))
  }
  const code = networkCode(error)
  return code ? new BrainError('unreachable', code) : new BrainError('provider', 'BAD_RESPONSE')
}

// ---- Messages ----

// `raw` only ever comes from `replayable` below; the port just does not know its type.
const isReplay = (raw: unknown): raw is ModelMessage[] => Array.isArray(raw)
const asInput = (input: unknown) => (isRecord(input) ? input : {})

function toModelMessages(message: Message): ModelMessage[] {
  if (message.role === 'user') return [{ role: 'user', content: message.text }]
  if (message.role === 'tool') {
    const content = message.results.map(({ id, name, text }) =>
      ({ type: 'tool-result' as const, toolCallId: id, toolName: name, output: { type: 'text' as const, value: text } }))
    return [{ role: 'tool', content }]
  }
  if (isReplay(message.raw)) return message.raw
  const content = [
    ...(message.text ? [{ type: 'text' as const, text: message.text }] : []),
    ...message.calls.map(({ id, name, input }) =>
      ({ type: 'tool-call' as const, toolCallId: id, toolName: name, input: asInput(input) })),
  ]
  return content.length ? [{ role: 'assistant', content }] : []
}

/** The reply in the SDK's form, for the next step. */
function replayable(messages: ModelMessage[]): ModelMessage[] {
  return messages.flatMap(message => {
    // The SDK answers a call with bad arguments itself, in a tool message. The caller answers every call, so that one goes.
    if (message.role !== 'assistant') return []
    if (typeof message.content === 'string') return [message]
    // Providers refuse a history in which a call's arguments are not an object.
    const content = message.content.map(part => (part.type === 'tool-call' ? { ...part, input: asInput(part.input) } : part))
    return [{ ...message, content }]
  })
}

// No execute function: the caller runs the tools, so one call to the SDK is one model step.
const toToolSet = (tools: ToolSpec[]): ToolSet =>
  Object.fromEntries(tools.map(({ name, description, inputSchema }) => [name, tool({ description, inputSchema: jsonSchema(inputSchema) })]))

// ---- The brain ----

function toModels(data: unknown): (Model & { created: number })[] {
  if (!isRecord(data) || !Array.isArray(data['data'])) throw new BrainError('provider', 'BAD_RESPONSE')
  return data['data'].flatMap((entry: unknown) => {
    if (!isRecord(entry) || typeof entry['id'] !== 'string') return []
    const { id, display_name: name, created, created_at: createdAt } = entry
    // Seconds since epoch (OpenAI, xAI) or an ISO date (Anthropic).
    const at = typeof created === 'number' ? created * 1000 : typeof createdAt === 'string' ? Date.parse(createdAt) : 0
    return [{ id, name: typeof name === 'string' ? name : id, created: at || 0 }]
  })
}

export function providerBrain(provider: ProviderId, options: { fetch?: typeof fetch } = {}): Brain {
  const spec = SPECS[provider]
  // A redirect could carry the key to another host.
  const send: typeof fetch = (input, init) => (options.fetch ?? globalThis.fetch)(input, { ...init, redirect: 'error' })

  /** Runs one request: an abort leaves as its own reason, any other failure as a BrainError with one warn line. */
  async function guarded<T>(key: string, signal: AbortSignal, request: () => Promise<T>): Promise<T> {
    signal.throwIfAborted()
    try {
      // fetch would fail on it as if the network were down.
      if (!/^[\x21-\x7e]+$/.test(key)) throw new BrainError('auth', 'BAD_KEY')
      return await request()
    } catch (error) {
      signal.throwIfAborted()
      const problem = sorted(error)
      warn(`assistant-${provider}`, problem)
      throw problem
    }
  }

  async function listModels(key: string, signal: AbortSignal): Promise<{ models: Model[]; defaultModel: string }> {
    const response = await send(spec.baseURL + spec.list, { headers: spec.headers(key), signal })
    if (!response.ok) throw refused(response.status, await response.text(), response.headers)
    const models = toModels(await response.json())
      .filter(model => spec.usable(model.id))
      // Same date: the plain name before its dated snapshot.
      .toSorted((a, b) => b.created - a.created || a.id.length - b.id.length)
    const best = models.find(model => spec.fast.test(model.id)) ?? models[0]
    if (!best) throw new BrainError('provider', 'NO_MODELS')
    return { models: models.map(({ id, name }) => ({ id, name })), defaultModel: best.id }
  }

  async function step(ask: Ask): Promise<Reply> {
    const { key, model, system, messages, tools, signal } = ask
    const result = streamText({
      model: spec.model({ apiKey: key, baseURL: spec.baseURL, fetch: send }, model),
      instructions: system,
      messages: messages.flatMap(toModelMessages),
      tools: toToolSet(tools),
      maxRetries: 0,
      maxOutputTokens: MAX_OUTPUT_TOKENS,
      abortSignal: signal,
      providerOptions: PROVIDER_OPTIONS,
      telemetry: { isEnabled: false },
      // By default the SDK prints errors with the whole request and response, and prints warnings that can quote messages.
      // These two turn that off for this call only. Errors still arrive in the stream below.
      onError: () => {},
      onWarning: () => {},
    })
    const reply: Reply = { text: '', calls: [] }
    for await (const part of result.stream) {
      signal.throwIfAborted()
      if (part.type === 'error') throw part.error
      if (part.type === 'text-delta') {
        reply.text += part.text
        ask.onText(part.text)
      }
      if (part.type === 'tool-call') reply.calls.push({ id: part.toolCallId, name: part.toolName, input: part.input })
      if (part.type === 'finish' && part.finishReason === 'error') throw new BrainError('provider', 'FINISH_ERROR')
      // The stream ended before the provider said it was done.
      if (part.type === 'finish' && part.finishReason === 'interrupted') throw new BrainError('unreachable', 'INTERRUPTED')
    }
    signal.throwIfAborted()
    if (!reply.text && !reply.calls.length) throw new BrainError('provider', 'EMPTY_REPLY')
    return { ...reply, raw: replayable(await result.responseMessages) }
  }

  return {
    models: (key, signal) => guarded(key, signal, () => listModels(key, signal)),
    ask: ask => guarded(ask.key, ask.signal, () => step(ask)),
  }
}
