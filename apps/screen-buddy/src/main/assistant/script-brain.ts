// The scripted fake provider for e2e runs (spec 1.1): plays replies and tool calls from a JSON file, no network.
import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { setTimeout as sleep } from 'node:timers/promises'
import type { ProblemKind } from '../../shared/assistant'
import { warn } from '../../shared/warn'
import { BrainError, type Brain, type Message, type ToolCall } from './brain'
import type { Crypt } from './vault'

interface Step {
  text?: string
  calls?: { name: string; input: unknown }[]
  error?: ProblemKind
  retryAfter?: number
  delayMs?: number
}
interface Script {
  models: { ok: boolean }
  steps: Step[]
}

const MODELS = [{ id: 'script-fast', name: 'Script Fast' }, { id: 'script-large', name: 'Script Large' }]
const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null
const LAST = '$last.'

/** The JSON object inside the latest tool result's text. */
function lastResult(messages: Message[]): unknown {
  const text = messages.findLast(message => message.role === 'tool')?.results.at(-1)?.text ?? ''
  try {
    return JSON.parse(text.slice(text.indexOf('{'), text.lastIndexOf('}') + 1))
  } catch (error) {
    warn('assistant-script-result', error)
    throw new BrainError('provider', 'SCRIPT_NO_RESULT')
  }
}

function pick(messages: Message[], path: string): unknown {
  let value = lastResult(messages)
  for (const key of path.split('.')) value = isRecord(value) ? value[key] : undefined
  if (value === undefined) throw new BrainError('provider', 'SCRIPT_NO_VALUE')
  return value
}

/** The input with every "$last.<path>" string replaced by the value it points at. */
function filled(input: unknown, messages: Message[]): unknown {
  if (typeof input === 'string') return input.startsWith(LAST) ? pick(messages, input.slice(LAST.length)) : input
  if (Array.isArray(input)) return input.map(value => filled(value, messages))
  if (!isRecord(input)) return input
  return Object.fromEntries(Object.entries(input).map(([key, value]) => [key, filled(value, messages)]))
}

const isScript = (value: unknown): value is Script => isRecord(value) && isRecord(value['models']) && Array.isArray(value['steps'])

/** The script as it is now. A test wrote it, so a mistake in it just throws. */
function read(path: string): { text: string; script: Script } {
  const text = readFileSync(path, 'utf8')
  const script: unknown = JSON.parse(text)
  if (!isScript(script)) throw new Error(`not an assistant script: ${path}`)
  return { text, script }
}

export function scriptBrain(path: string): Brain {
  let played = ''
  let next = 0
  let callCount = 0

  const nextStep = (): Step => {
    const { text, script } = read(path)
    if (text !== played) next = 0
    played = text
    return script.steps[next++] ?? { text: 'Done.' }
  }

  return {
    async models(key) {
      if (key.includes('bad')) throw new BrainError('auth', '401')
      if (!read(path).script.models.ok) throw new BrainError('unreachable', 'SCRIPT')
      return { models: MODELS, defaultModel: 'script-fast' }
    },

    async ask(ask) {
      const { messages, signal } = ask
      signal.throwIfAborted()
      const step = nextStep()
      if (step.delayMs) {
        await sleep(step.delayMs, undefined, { signal }).catch((error: unknown) => {
          // The timer rejects with its own AbortError; the contract is the signal's reason.
          throw signal.aborted ? signal.reason : error
        })
      }
      if (step.error) throw new BrainError(step.error, 'SCRIPT', step.retryAfter ?? null)
      const calls = (step.calls ?? []).map(({ name, input }): ToolCall => ({ id: `script-${++callCount}`, name, input: filled(input, messages) }))
      const text = step.text ?? ''
      if (text) ask.onText(text)
      return { text, calls }
    },
  }
}

const FAKE_KEY = Buffer.alloc(32, 'screen-buddy e2e only')
/** Stands in for the keychain in e2e runs, so a test never touches the Mac's own. Not a secret: the app never uses it otherwise. */
export const scriptCrypt: Crypt = {
  available: async () => true,
  async encrypt(text) {
    const iv = randomBytes(16)
    const cipher = createCipheriv('aes-256-ctr', FAKE_KEY, iv)
    return Buffer.concat([iv, cipher.update(text, 'utf8'), cipher.final()])
  },
  async decrypt(bytes) {
    const decipher = createDecipheriv('aes-256-ctr', FAKE_KEY, bytes.subarray(0, 16))
    return Buffer.concat([decipher.update(bytes.subarray(16)), decipher.final()]).toString('utf8')
  },
}
