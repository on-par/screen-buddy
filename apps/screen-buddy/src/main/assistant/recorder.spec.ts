import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { activityLog } from './activity'
import { fixtureShow } from './assistant.fixture'
import { isUnverified } from '../songs'
import { codeOf, recorder, YOU } from './recorder'

function setUp() {
  const world = fixtureShow()
  const log = activityLog(mkdtempSync(join(tmpdir(), 'sb-recorder-')))
  const record = recorder(world.show, log)
  return { ...world, log, record, client: record.door({ kind: 'client', name: 'MCP client' }), last: () => log.entries().at(-1) }
}

const add = (title: string, lyrics: string) => ({ type: 'add_song_from_lyrics', title, lyrics })

describe('why an action failed, as a code', () => {
  it.each([
    ['No such item.', 'not_found'], ['Song not found.', 'not_found'], ['That item is on screen. Take another cue first.', 'in_use'],
    ['End the show before opening another service.', 'show_live_blocked'], ['Add a screen first', 'unavailable'],
    ['Still can\'t find Main\'s display.', 'unavailable'], ['Layer unavailable.', 'unavailable'], ['Projector is not connected.', 'unavailable'], ['Name the item.', 'invalid'],
    ['There is no such luck, end the show', 'invalid'],
  ])('%s is %s', (error, code) => {
    expect(codeOf(error)).toBe(code)
  })
})

describe('another door to the show', () => {
  it('says what a client did in the same sentence the assistant would use', () => {
    const t = setUp()
    t.client.act({ type: 'clear_layer', layer: 'background' })
    expect(t.last()).toMatchObject({ actor: { kind: 'client', name: 'MCP client' }, action: 'clear_layer', result: 'done', errorCode: null })
    expect(t.last()?.summary).toMatch(/background/i)
    expect(t.last()?.summary).not.toBe('Clear layer')
    expect(t.last()?.inputs).toContain('background')
    expect(t.last()?.inputs).not.toContain('clear_layer')
  })

  it.each([
    ['one the assistant has no word for', { type: 'set_layer_opacity', layer: 'slide', opacity: 0.5 }, 'Set layer opacity'],
    ['one with fields it does not know', { type: 'clear_layer', layer: 'nope' }, 'Clear layer'],
    ['one that can\'t be planned', { type: 'prev' }, 'Prev'],
  ])('names an action by its type: %s', (_, action, summary) => {
    const t = setUp()
    t.client.act(action)
    expect(t.last()?.summary).toBe(summary)
  })

  it('offers no Undo for a macro, which one step back would not undo', () => {
    const t = setUp()
    const lowerThird = { do: 'lower_third', content: { title: 'Ana Lee', subtitle: '' } }
    t.ok({ type: 'save_macro', macro: { name: 'Two', steps: [lowerThird, { do: 'clear', layer: 'background' }] } })
    t.client.act({ type: 'clear_layer', layer: 'slide' })
    expect(t.record.canUndo(t.last()?.id ?? '')).toBe(true)
    expect(t.client.act({ type: 'run_macro', macroId: 'macro-1' }).ok).toBe(true)
    expect(t.record.canUndo(t.last()?.id ?? '')).toBe(false)
  })

  it('logs why a client\'s action failed', () => {
    const t = setUp()
    expect(t.client.act({ type: 'delete_item', itemId: 'nope' }).ok).toBe(false)
    expect(t.last()).toMatchObject({ result: 'failed', errorCode: 'not_found' })
    expect(t.last()?.detail).toBeTruthy()
  })

  it('passes on what is no action, and what it is not asked to log, without a row', () => {
    const t = setUp()
    expect(t.client.act('nonsense').ok).toBe(false)
    expect(t.client.act({ type: 5 }).ok).toBe(false)
    const you = t.record.door(YOU, new Set(['clear_all']))
    you.act({ type: 'next' })
    expect(t.log.entries()).toEqual([])
    you.act({ type: 'clear_all' })
    expect(t.last()).toMatchObject({ actor: { kind: 'operator' }, action: 'clear_all' })
  })

  it('passes on who asks, so lyrics from a client wait for a review and the operator\'s own do not', () => {
    const t = setUp()
    t.client.act(add('Theirs', 'Holy holy'), 'assistant')
    expect(isUnverified(t.show.state().service.items.at(-1))).toBe(true)
    expect(t.last()).toMatchObject({ action: 'add_song_from_lyrics', result: 'done' })
    t.record.door(YOU, new Set(['add_song_from_lyrics'])).act(add('Mine', 'Forever'))
    expect(isUnverified(t.show.state().service.items.at(-1))).toBe(false)
  })

  it('lets a client\'s edit be undone once, and only while it is the latest', () => {
    const t = setUp()
    t.client.act({ type: 'add_text_item', title: 'A', text: 'a' })
    const id = t.last()?.id ?? ''
    t.ok({ type: 'add_text_item', title: 'B', text: 'b' })
    expect(t.record.undo(id).ok).toBe(false)
    expect(t.show.state().service.items).toHaveLength(3)
    t.ok({ type: 'undo' })
    expect(t.record.undo(id)).toEqual({ ok: true })
    t.ok({ type: 'redo' })
    expect(t.record.canUndo(id)).toBe(false)
    expect(t.record.undo('a99').ok).toBe(false)
  })
})
