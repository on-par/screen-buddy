import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { Ask, Message } from './brain'
import { scriptBrain } from './script-brain'

let folder: string
let path: string
beforeEach(() => {
  folder = mkdtempSync(join(tmpdir(), 'script-'))
  path = join(folder, 'script.json')
})
afterEach(() => rmSync(folder, { recursive: true }))

const script = (steps: unknown[], ok = true) => writeFileSync(path, JSON.stringify({ models: { ok }, steps }))
const ask = (over: Partial<Ask> = {}): Ask => ({
  key: 'k', model: 'm', system: '', messages: [], tools: [], signal: new AbortController().signal, onText: () => {}, ...over,
})
const result = (text: string): Message[] => [{ role: 'tool', results: [{ id: '1', name: 'get_state', text }] }]

describe('connecting', () => {
  it('offers models with a default among them, and turns a bad key away', async () => {
    script([])
    const { signal } = new AbortController()
    const { models, defaultModel } = await scriptBrain(path).models('good-key', signal)
    expect(models.map(model => model.id)).toContain(defaultModel)
    await expect(scriptBrain(path).models('a-bad-key', signal)).rejects.toMatchObject({ kind: 'auth' })
    script([], false)
    await expect(scriptBrain(path).models('good-key', signal)).rejects.toMatchObject({ kind: 'unreachable' })
  })
})

describe('asking', () => {
  it('plays the steps in order, then says it is done', async () => {
    script([{ text: 'One' }, { calls: [{ name: 'next', input: {} }, { name: 'prev', input: {} }] }])
    const brain = scriptBrain(path)
    let heard = ''
    expect(await brain.ask(ask({ onText: text => { heard += text } }))).toEqual({ text: 'One', calls: [] })
    expect(heard).toBe('One')
    const { calls } = await brain.ask(ask())
    expect(calls.map(call => call.name)).toEqual(['next', 'prev'])
    expect(new Set(calls.map(call => call.id)).size).toBe(2)
    expect((await brain.ask(ask())).text).toBe('Done.')
  })

  it('starts over when the script changes', async () => {
    script([{ text: 'One' }, { text: 'Two' }])
    const brain = scriptBrain(path)
    await brain.ask(ask())
    script([{ text: 'New' }])
    expect((await brain.ask(ask())).text).toBe('New')
  })

  it('fails the way the step says', async () => {
    script([{ error: 'limited', retryAfter: 7 }, { error: 'provider' }, { text: 'Back' }])
    const brain = scriptBrain(path)
    await expect(brain.ask(ask())).rejects.toMatchObject({ kind: 'limited', retryAfter: 7 })
    await expect(brain.ask(ask())).rejects.toMatchObject({ kind: 'provider', retryAfter: null })
    expect((await brain.ask(ask())).text).toBe('Back')
  })

  it('picks values out of the latest tool result', async () => {
    script([{ calls: [{ name: 'edit', input: { id: '$last.data.items.1.id', at: ['$last.data.count'], name: 'Welcome' } }] }])
    const messages = [...result('{"data":{}}'), ...result('State: {"data":{"items":[{"id":"a"},{"id":"b"}],"count":2}} (end)')]
    const { calls } = await scriptBrain(path).ask(ask({ messages }))
    expect(calls[0]?.input).toEqual({ id: 'b', at: [2], name: 'Welcome' })
  })

  it('says so when the value is not there', async () => {
    script([{ calls: [{ name: 'edit', input: { id: '$last.data.id' } }] }, { calls: [{ name: 'edit', input: { id: '$last.id' } }] }])
    const brain = scriptBrain(path)
    await expect(brain.ask(ask({ messages: result('{"data":{}}') }))).rejects.toMatchObject({ kind: 'provider' })
    await expect(brain.ask(ask())).rejects.toMatchObject({ kind: 'provider' })
  })

  it('stops waiting when the operator stops', async () => {
    script([{ text: 'Late', delayMs: 60_000 }])
    const stop = new AbortController()
    const asking = scriptBrain(path).ask(ask({ signal: stop.signal }))
    const reason = new Error('stopped')
    stop.abort(reason)
    await expect(asking).rejects.toBe(reason)
  })
})
