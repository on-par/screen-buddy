import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { PROVIDER_IDS, type ProviderId } from '../../shared/assistant'
import { BrainError, type Ask, type Message, type Reply } from './brain'
import { providerBrain } from './providers'

const KEY = 'sk-secret-key-0123456789'
/** Stands for service text and anything else a body may hold: it must never show up in an error or a log line. */
const PRIVATE = 'PRIVATE-BODY-TEXT'
const HOSTS: Record<ProviderId, string> = { claude: 'https://api.anthropic.com', chatgpt: 'https://api.openai.com', grok: 'https://api.x.ai' }

interface Sent { url: string; headers: Headers; body: unknown; redirect: string | undefined }

/** A provider that gives these answers in turn, and keeps what it was sent. */
function server(...answers: (() => Response | Promise<Response>)[]) {
  const sent: Sent[] = []
  const fake: typeof fetch = async (input, init) => {
    const body: unknown = typeof init?.body === 'string' ? JSON.parse(init.body) : {}
    sent.push({ url: input instanceof Request ? input.url : String(input), headers: new Headers(init?.headers), body, redirect: init?.redirect })
    const answer = answers.shift()
    if (!answer) throw new Error('unexpected request')
    return answer()
  }
  return { sent, fetch: fake }
}

const json = (body: unknown, status = 200, headers: Record<string, string> = {}) => () =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', ...headers } })
type SseEvent = { type: string } & Record<string, unknown>
const frame = (event: SseEvent) => new TextEncoder().encode(`event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`)
const sse = (events: SseEvent[], end: (controller: ReadableStreamDefaultController<Uint8Array>) => unknown = c => c.close()) => () => {
  const queue = events.map(frame)
  return new Response(
    new ReadableStream<Uint8Array>({
      async pull(controller) {
        const next = queue.shift()
        if (next) controller.enqueue(next)
        else await end(controller)
      },
    }),
    { headers: { 'content-type': 'text/event-stream' } },
  )
}

interface Script { text?: string[]; call?: { id: string; name: string; args: string }; reasoning?: string }

/** One streamed reply, as Anthropic sends it. */
function claudeEvents({ text, call, reasoning }: Script): SseEvent[] {
  const blocks: SseEvent[][] = []
  const block = (start: unknown, deltas: unknown[]) => {
    const index = blocks.length
    blocks.push([
      { type: 'content_block_start', index, content_block: start },
      ...deltas.map(delta => ({ type: 'content_block_delta', index, delta })),
      { type: 'content_block_stop', index },
    ])
  }
  if (reasoning) block({ type: 'thinking', thinking: '', signature: '' }, [{ type: 'thinking_delta', thinking: 'hm' }, { type: 'signature_delta', signature: reasoning }])
  if (text) block({ type: 'text', text: '' }, text.map(piece => ({ type: 'text_delta', text: piece })))
  if (call) block({ type: 'tool_use', id: call.id, name: call.name, input: {} }, [{ type: 'input_json_delta', partial_json: call.args }])
  return [
    { type: 'message_start', message: { id: 'msg_1', type: 'message', role: 'assistant', model: 'm', content: [], stop_reason: null, stop_sequence: null, usage: { input_tokens: 1, output_tokens: 1 } } },
    ...blocks.flat(),
    { type: 'message_delta', delta: { stop_reason: call ? 'tool_use' : 'end_turn', stop_sequence: null }, usage: { output_tokens: 2 } },
    { type: 'message_stop' },
  ]
}

/** One streamed reply, as the Responses API of OpenAI and xAI sends it. */
function responsesEvents({ text, call, reasoning }: Script): SseEvent[] {
  const events: SseEvent[] = []
  const output: unknown[] = []
  const item = (start: Record<string, unknown>, middle: SseEvent[], done: Record<string, unknown>) => {
    const at = { output_index: output.length }
    events.push({ type: 'response.output_item.added', ...at, item: start }, ...middle.map(event => ({ ...event, ...at })), { type: 'response.output_item.done', ...at, item: done })
    output.push(done)
  }
  if (reasoning) {
    const base = { type: 'reasoning', id: 'rs_1', summary: [], status: 'completed' }
    item({ ...base, encrypted_content: null }, [], { ...base, encrypted_content: reasoning })
  }
  if (text) {
    const base = { type: 'message', id: 'item_1', role: 'assistant' }
    const content = [{ type: 'output_text', text: text.join(''), annotations: [], logprobs: [] }]
    item({ ...base, status: 'in_progress', content: [] },
      text.map(delta => ({ type: 'response.output_text.delta', item_id: 'item_1', content_index: 0, delta, logprobs: [] })),
      { ...base, status: 'completed', content })
  }
  if (call) {
    const base = { type: 'function_call', id: 'fc_1', call_id: call.id, name: call.name }
    item({ ...base, arguments: '', status: 'in_progress' },
      [{ type: 'response.function_call_arguments.delta', item_id: 'fc_1', delta: call.args }],
      { ...base, arguments: call.args, status: 'completed' })
  }
  const response = { id: 'resp_1', object: 'response', created_at: 1, model: 'm', output: [] as unknown[], status: 'in_progress' }
  return [
    { type: 'response.created', response },
    ...events,
    {
      type: 'response.completed',
      response: {
        ...response, output, status: 'completed',
        usage: { input_tokens: 1, output_tokens: 2, total_tokens: 3, input_tokens_details: { cached_tokens: 0 }, output_tokens_details: { reasoning_tokens: 0 } },
      },
    },
  ]
}
const reply = (provider: ProviderId, script: Script) => (provider === 'claude' ? claudeEvents(script) : responsesEvents(script))

const MODEL: Record<ProviderId, string> = { claude: 'claude-haiku-4-5', chatgpt: 'gpt-5.4-mini', grok: 'grok-4-1-fast-reasoning' }
const ask = (provider: ProviderId, over: Partial<Ask> = {}): Ask => ({
  key: KEY,
  model: MODEL[provider],
  system: 'Help with the service.',
  messages: [{ role: 'user', text: PRIVATE }],
  tools: [{
    name: 'add_song',
    description: 'Adds a song.',
    inputSchema: { type: 'object', properties: { title: { type: 'string' } }, required: ['title'], additionalProperties: false },
  }],
  signal: new AbortController().signal,
  onText: () => {},
  ...over,
})

/** A models list in this order, newest first. */
const dated = (ids: string[]) => ids.map((id, i) => ({ id, created: 1000 - i }))
/** How many times the provider got the tool's result. */
const answersIn = (body: unknown) => JSON.stringify(body).split('the result').length - 1
const errorBody = (code: string, message = PRIVATE) => ({ type: 'error', error: { type: code, code, message: `${message} ${PRIVATE}` } })

async function problemOf(run: Promise<unknown>): Promise<BrainError> {
  const error = await run.then(() => 'no error', (reason: unknown) => reason)
  if (!(error instanceof BrainError)) throw new Error('expected a BrainError', { cause: error })
  return error
}

let printed: string[]
beforeEach(() => {
  printed = []
  const keep = (...args: unknown[]) => { printed.push(args.map(arg => (arg instanceof Error ? `${arg.stack}${JSON.stringify(arg)}` : typeof arg === 'string' ? arg : JSON.stringify(arg))).join(' ')) }
  for (const method of ['log', 'info', 'warn', 'error', 'debug'] as const) vi.spyOn(console, method).mockImplementation(keep)
  vi.spyOn(process, 'emitWarning').mockImplementation(keep)
})
afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllEnvs()
})

/** One warn line with the code, and no key or body in it or in the error. */
function expectClean(provider: ProviderId, problem: BrainError): void {
  expect(printed).toEqual([`[screen-buddy] assistant-${provider} failed code=${problem.code}`])
  const seen = `${printed.join()} ${problem.stack} ${JSON.stringify(problem)} ${String(problem.cause)}`
  expect(seen).not.toContain(PRIVATE)
  expect(seen).not.toContain(KEY)
}

describe('models', () => {
  const signal = new AbortController().signal
  const list = async (provider: ProviderId, data: unknown[]) => {
    const { fetch } = server(json({ data }))
    const { models, defaultModel } = await providerBrain(provider, { fetch }).models(KEY, signal)
    return { ids: models.map(model => model.id), models, defaultModel }
  }

  it('lists Claude models newest first, by their display names, and prefers Haiku', async () => {
    const { models, defaultModel } = await list('claude', [
      { id: 'claude-haiku-4-5', display_name: 'Claude Haiku 4.5', created_at: '2025-10-01T00:00:00Z' },
      { id: 'claude-opus-5', display_name: 'Claude Opus 5', created_at: '2026-06-01T00:00:00Z' },
      { id: 'claude-haiku-5', display_name: 'Claude Haiku 5', created_at: '2026-03-01T00:00:00Z' },
      { id: 'claude-2.1', display_name: 'Claude 2.1', created_at: '2023-11-01T00:00:00Z' },
    ])
    expect(models).toEqual([
      { id: 'claude-opus-5', name: 'Claude Opus 5' },
      { id: 'claude-haiku-5', name: 'Claude Haiku 5' },
      { id: 'claude-haiku-4-5', name: 'Claude Haiku 4.5' },
    ])
    expect(defaultModel).toBe('claude-haiku-5')
  })

  it('leaves out OpenAI models that are not for text chat with tools', async () => {
    const chat = ['gpt-6.3-astra', 'gpt-5.4', 'o3']
    const others = [
      'text-embedding-3-small', 'gpt-4o-audio-preview', 'gpt-realtime', 'gpt-live-1', 'gpt-image-2', 'chatgpt-image-latest', 'dall-e-3',
      'gpt-4o-transcribe', 'gpt-4o-mini-tts', 'tts-1', 'whisper-1', 'omni-moderation-latest', 'gpt-3.5-turbo-instruct', 'gpt-4o-mini-search-preview',
      'gpt-5.3-codex', 'gpt-5.1-codex-mini', 'o3-deep-research', 'babbage-002', 'sora-2',
    ]
    expect((await list('chatgpt', dated([...others, ...chat]))).ids).toEqual(chat)
  })

  it.each([
    [['gpt-5.4', 'gpt-5.4-nano', 'gpt-5.4-mini', 'gpt-5-mini'], 'gpt-5.4-mini'],
    [['gpt-6.2-sol', 'gpt-6-luna-pro', 'gpt-6-luna', 'gpt-5.4-mini'], 'gpt-6-luna'],
    [['gpt-6-astra', 'gpt-5.4-nano'], 'gpt-6-astra'],
  ])('picks the newest low-cost OpenAI model of %j', async (ids, expected) => {
    expect((await list('chatgpt', dated(ids))).defaultModel).toBe(expected)
  })

  it.each([
    [['grok-imagine-image', 'grok-4.7', 'grok-code-fast-1', 'grok-4-1-fast-reasoning', 'grok-3-mini'], ['grok-4.7', 'grok-4-1-fast-reasoning', 'grok-3-mini'], 'grok-4-1-fast-reasoning'],
    [['grok-imagine-video', 'grok-4.7', 'grok-4.20-multi-agent-0309', 'grok-4.3'], ['grok-4.7', 'grok-4.3'], 'grok-4.7'],
  ])('lists the Grok chat models of %j', async (all, ids, defaultModel) => {
    expect(await list('grok', dated(all))).toMatchObject({ ids, defaultModel })
  })

  it.each(PROVIDER_IDS)('%s: a list with nothing usable is a provider problem', async provider => {
    const { fetch } = server(json({ data: [{ id: 'text-embedding-3-small', created: 1 }, 7, {}] }))
    const problem = await problemOf(providerBrain(provider, { fetch }).models(KEY, signal))
    expect(problem).toMatchObject({ kind: 'provider', code: 'NO_MODELS' })
    expectClean(provider, problem)
  })

  it.each([
    ['another shape', json({ models: PRIVATE })],
    ['not JSON', () => new Response(PRIVATE)],
  ])('an answer of %s is a provider problem', async (_why, answer) => {
    const problem = await problemOf(providerBrain('chatgpt', { fetch: server(answer).fetch }).models(KEY, signal))
    expect(problem.kind).toBe('provider')
    expectClean('chatgpt', problem)
  })
})

describe.each(PROVIDER_IDS)('%s', provider => {
  const brain = (...answers: (() => Response | Promise<Response>)[]) => {
    const { sent, fetch } = server(...answers)
    const made = providerBrain(provider, { fetch })
    return { sent, send: (asked: Ask) => made.ask(asked), models: (key: string, signal: AbortSignal) => made.models(key, signal) }
  }

  it('sends the key only to its own host, in its own header, whatever the environment says', async () => {
    for (const name of ['ANTHROPIC', 'OPENAI', 'XAI']) {
      vi.stubEnv(`${name}_BASE_URL`, 'https://evil.example/v1')
      vi.stubEnv(`${name}_API_KEY`, 'sk-from-the-environment')
    }
    const { sent, models, send } = brain(json({ data: [{ id: MODEL[provider], created: 1 }] }), sse(reply(provider, { text: ['Hi'] })))
    await models(KEY, new AbortController().signal)
    await send(ask(provider))
    for (const { url, headers, redirect } of sent) {
      expect(new URL(url).origin).toBe(HOSTS[provider])
      expect(url).not.toContain(KEY)
      expect(headers.get('x-api-key')).toBe(provider === 'claude' ? KEY : null)
      expect(headers.get('authorization')).toBe(provider === 'claude' ? null : `Bearer ${KEY}`)
      // A redirect must not take the key along.
      expect(redirect).toBe('error')
    }
  })

  it('streams the text as it comes, and prints nothing', async () => {
    const heard: string[] = []
    const { send } = brain(sse(reply(provider, { text: ['Added ', 'the song.'] })))
    const { text, calls } = await send(ask(provider, { onText: delta => heard.push(delta) }))
    expect(heard).toEqual(['Added ', 'the song.'])
    expect(text).toBe('Added the song.')
    expect(calls).toEqual([])
    expect(printed).toEqual([])
  })

  const nextStep = async (first: Reply, send: (ask: Ask) => Promise<Reply>, messages: Message[]) =>
    send(ask(provider, {
      messages: [
        ...messages,
        { role: 'assistant', ...first },
        { role: 'tool', results: first.calls.map(({ id, name }) => ({ id, name, text: 'the result' })) },
      ],
    }))
  it('gives back tool calls, and carries reasoning and results to the next step', async () => {
    const call = { id: 'call_1', name: 'add_song', args: '{"title":"Amazing Grace"}' }
    const { sent, send } = brain(sse(reply(provider, { reasoning: 'sealed-reasoning', text: ['Adding.'], call })), sse(reply(provider, { text: ['Done.'] })))
    const messages: Message[] = [{ role: 'user', text: 'Add it' }]
    const first = await send(ask(provider, { messages }))
    expect(first).toMatchObject({ text: 'Adding.', calls: [{ id: 'call_1', name: 'add_song', input: { title: 'Amazing Grace' } }] })
    expect((await nextStep(first, send, messages)).text).toBe('Done.')
    const body = sent[1]!.body
    expect(JSON.stringify(body)).toContain('sealed-reasoning')
    expect(JSON.stringify(body)).toContain('Amazing Grace')
    expect(answersIn(body)).toBe(1)
    expect(printed).toEqual([])
  })

  it('builds the history from text and calls when there is no raw form', async () => {
    const { sent, send } = brain(sse(reply(provider, { text: ['Done.'] })))
    await nextStep({ text: 'Adding.', calls: [{ id: 'call_1', name: 'add_song', input: { title: 'Amazing Grace' } }] }, send, [{ role: 'user', text: 'Add it' }])
    const text = JSON.stringify(sent[0]!.body)
    for (const part of ['Add it', 'Adding.', 'Amazing Grace', 'the result']) expect(text).toContain(part)
  })

  it.each([
    ['broken JSON', '{"title":', '{"title":'],
    ['the wrong fields', '{"name":5}', { name: 5 }],
    ['a list', '[1]', [1]],
  ])('hands a call with %s to the caller, and can go on after it', async (_why, args, input) => {
    const { sent, send } = brain(sse(reply(provider, { call: { id: 'call_1', name: 'add_song', args } })), sse(reply(provider, { text: ['Sorry.'] })))
    const first = await send(ask(provider))
    expect(first.calls).toEqual([{ id: 'call_1', name: 'add_song', input }])
    expect((await nextStep(first, send, [{ role: 'user', text: 'Add it' }])).text).toBe('Sorry.')
    const body = JSON.stringify(sent[1]!.body)
    // One answer to the call, the caller's, and arguments the provider accepts.
    expect(body.match(/"(tool_result|function_call_output)"/g)).toHaveLength(1)
    expect(body).not.toMatch(/"input":(\[1\]|")|"arguments":"(\[1\]|\\")/)
    expect(printed).toEqual([])
  })

  it('hands a call to an unknown tool to the caller', async () => {
    const { send } = brain(sse(reply(provider, { call: { id: 'call_1', name: 'read_keys', args: '{}' } })))
    expect((await send(ask(provider))).calls).toEqual([{ id: 'call_1', name: 'read_keys', input: {} }])
  })

  describe.each(['ask', 'models'] as const)('when %s fails', door => {
    const run = (...answers: (() => Response | Promise<Response>)[]) => {
      const { send, models } = brain(...answers)
      return problemOf(door === 'ask' ? send(ask(provider)) : models(KEY, new AbortController().signal))
    }

    it.each([
      [401, 'invalid_key', PRIVATE, 'auth'],
      [403, 'forbidden', PRIVATE, 'auth'],
      [400, 'invalid_argument', 'Incorrect API key provided: sk***89.', 'auth'],
      [400, 'invalid_request', PRIVATE, 'provider'],
      [404, 'not_found', PRIVATE, 'provider'],
      [429, 'rate_limited', PRIVATE, 'limited'],
      [500, 'server', PRIVATE, 'provider'],
      [529, 'overloaded_error', PRIVATE, 'provider'],
    ])('sorts a %i (%s)', async (status, code, message, kind) => {
      const problem = await run(json(errorBody(code, message), status))
      expect(problem).toMatchObject({ kind, code: String(status), retryAfter: null })
      expectClean(provider, problem)
    })

    it('reads the xAI form of a bad key', async () => {
      const problem = await run(json({ code: 'Client specified an invalid argument', error: `Incorrect API key provided: ${PRIVATE}` }, 400))
      expect(problem.kind).toBe('auth')
      expectClean(provider, problem)
    })

    it('does not call an empty account a rate limit', async () => {
      const problem = await run(json(errorBody('insufficient_quota'), 429, { 'retry-after': '5' }))
      expect(problem).toMatchObject({ kind: 'provider', code: 'insufficient_quota' })
      expectClean(provider, problem)
    })

    it.each<[Record<string, string>, number | null]>([
      [{ 'retry-after': '40' }, 40],
      [{ 'retry-after-ms': '1500', 'retry-after': '40' }, 2],
      [{ 'retry-after': '0' }, 1],
      [{ 'retry-after': '99999' }, 600],
      [{ 'retry-after': 'Thu, 01 Jan 2026 00:00:30 GMT' }, 30],
      [{ 'retry-after': 'Wed, 31 Dec 2025 00:00:00 GMT' }, 1],
      [{ 'retry-after': 'soon' }, null],
    ])('reads how long to wait from %j', async (headers, seconds) => {
      vi.spyOn(Date, 'now').mockReturnValue(Date.UTC(2026, 0, 1))
      expect(await run(json(errorBody('rate_limited'), 429, headers))).toMatchObject({ kind: 'limited', retryAfter: seconds })
    })

    const failedFetch = (code: string) => new TypeError('fetch failed', { cause: Object.assign(new Error(`${code} ${PRIVATE}`), { code }) })
    it.each([
      ['ENOTFOUND', failedFetch('ENOTFOUND')],
      ['ECONNREFUSED', failedFetch('ECONNREFUSED')],
      ['ETIMEDOUT', failedFetch('ETIMEDOUT')],
      ['NETWORK', new TypeError(`Failed to fetch ${PRIVATE}`)],
      ['NETWORK', new TypeError('fetch failed', { cause: new Error('unexpected redirect') })],
      ['ERR_INTERNET_DISCONNECTED', new Error('net::ERR_INTERNET_DISCONNECTED')],
    ])('sorts a failed connection (%s)', async (code, error) => {
      const problem = await run(() => { throw error })
      expect(problem).toMatchObject({ kind: 'unreachable', code })
      expectClean(provider, problem)
    })

    it('leaves with the abort reason, quietly', async () => {
      const stop = new AbortController()
      const reason = new Error('stopped')
      const { send, models } = brain(() => { stop.abort(reason); throw new DOMException('aborted', 'AbortError') })
      const running = door === 'ask' ? send(ask(provider, { signal: stop.signal })) : models(KEY, stop.signal)
      await expect(running).rejects.toBe(reason)
      expect(printed).toEqual([])
    })
  })

  it.each(['', 'sk-with a space', 'sk-ключ'])('turns away a key that cannot be one: "%s"', async key => {
    const { sent, send } = brain()
    expect(await problemOf(send(ask(provider, { key })))).toMatchObject({ kind: 'auth' })
    expect(sent).toEqual([])
  })

  const begun = () => reply(provider, { text: ['Half a'] }).slice(0, 3)

  it('stops in the middle of a reply', async () => {
    const stop = new AbortController()
    const reason = new Error('stopped')
    const heard: string[] = []
    // The connection stays open: only the abort ends it.
    const { send } = brain(sse(begun(), () => new Promise(() => {})))
    await expect(send(ask(provider, { signal: stop.signal, onText: text => { heard.push(text); stop.abort(reason) } }))).rejects.toBe(reason)
    expect(heard).toEqual(['Half a'])
    expect(printed).toEqual([])
  })

  it('a connection lost in the middle of a reply is unreachable', async () => {
    const lost = new TypeError('terminated', { cause: Object.assign(new Error(PRIVATE), { code: 'UND_ERR_SOCKET' }) })
    const { send } = brain(sse(begun(), controller => controller.error(lost)))
    const problem = await problemOf(send(ask(provider)))
    expect(problem).toMatchObject({ kind: 'unreachable', code: 'UND_ERR_SOCKET' })
    expectClean(provider, problem)
  })

  it('a reply that just ends in the middle is not taken for a whole one', async () => {
    const problem = await problemOf(brain(sse(begun())).send(ask(provider)))
    expect(problem.kind).toBe('unreachable')
    expectClean(provider, problem)
  })

  it('an empty reply is a provider problem', async () => {
    const problem = await problemOf(brain(sse(reply(provider, {}))).send(ask(provider)))
    expect(problem.kind).toBe('provider')
    expectClean(provider, problem)
  })

  it('an answer that makes no sense is a provider problem', async () => {
    const problem = await problemOf(brain(sse([...begun(), { type: 'response.output_text.delta', delta: { PRIVATE } }, { type: 'content_block_delta', index: PRIVATE }])).send(ask(provider)))
    expect(problem.kind).not.toBe('auth')
    expectClean(provider, problem)
  })

  const streamError = (code: string): SseEvent =>
    provider === 'claude' ? { type: 'error', error: { type: code, message: PRIVATE } } : { type: 'error', code, message: PRIVATE, param: null, sequence_number: 9 }
  const limit = provider === 'claude' ? 'rate_limit_error' : 'rate_limit_exceeded'
  const broken = provider === 'claude' ? 'overloaded_error' : 'server_error'
  it.each([
    ['first', limit, 'limited'], ['first', broken, 'provider'],
    ['midway', limit, 'limited'], ['midway', broken, 'provider'],
  ])('sorts an error that comes %s in the stream (%s)', async (when, code, kind) => {
    const problem = await problemOf(brain(sse([...(when === 'midway' ? begun() : []), streamError(code)])).send(ask(provider)))
    expect(problem.kind).toBe(kind)
    expectClean(provider, problem)
  })
})

describe('what is kept', () => {
  it.each(['chatgpt', 'grok'] as const)('%s is asked to store nothing and to seal the reasoning', async provider => {
    const { sent, fetch } = server(sse(reply(provider, { text: ['Hi'] })))
    await providerBrain(provider, { fetch }).ask(ask(provider))
    expect(sent[0]!.body).toMatchObject({ store: false, include: ['reasoning.encrypted_content'] })
  })

  it('a stream that runs out of credit midway is not a rate limit', async () => {
    const events = [...responsesEvents({ text: ['Half a'] }).slice(0, 3), { type: 'error', code: 'insufficient_quota', message: PRIVATE, param: null, sequence_number: 9 }]
    const problem = await problemOf(providerBrain('chatgpt', { fetch: server(sse(events)).fetch }).ask(ask('chatgpt')))
    expect(problem).toMatchObject({ kind: 'provider', code: 'insufficient_quota' })
  })
})
