import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { activityLog } from './activity'
import { cuesOf } from '../cues'
import { fixtureShow, projector } from './assistant.fixture'
import { toolSpecs } from './catalog'
import { createGate, newTurn, type Row } from './gate'
import { ASSISTANT, recorder, YOU } from './recorder'

function setUp() {
  const world = fixtureShow()
  const { show } = world
  const log = activityLog(mkdtempSync(join(tmpdir(), 'sb-gate-')))
  const record = recorder(show, log)
  const choices = { letStep: false }
  const gate = createGate({ show, log, recorder: record, letStep: () => choices.letStep, onChange: () => undefined })
  const rows = new Map<string, Row>()
  let turn = newTurn('')
  let abort = new AbortController()
  const run = (...calls: [string, unknown?][]) =>
    gate.run(calls.map(([name, input = {}], i) => ({ id: `c${i}`, name, input })), turn, abort.signal, (call, row) => rows.set(call.name, row))
  const state = () => show.state()
  return {
    ...world, log, record, gate, choices, rows, run, state,
    newTurn: (request = '') => (turn = newTurn(request)),
    stop: () => abort.abort(),
    /** Lets a run reach its card. */
    settled: () => vi.advanceTimersByTimeAsync(0),
    card: () => gate.cards()[0],
    songId: () => state().service.items[0]?.id,
    /** The imported scripture item. */
    reading() {
      const item = state().service.items.find((i) => i.title === 'Reading')
      if (item?.kind !== 'text') throw new Error('no reading')
      return { itemId: item.id, slideId: item.sections[0]?.slides[0]?.id }
    },
    items: () => state().service.items.map((i) => i.title),
    cue: () => state().service.live.cueIndex,
    results: () => log.entries().map((e) => e.result),
  }
}

let t: ReturnType<typeof setUp>
beforeEach(() => {
  vi.useFakeTimers()
  t = setUp()
})
afterEach(() => {
  t.gate.stop()
  t.log.flush()
  vi.useRealTimers()
})

describe('the allow-list', () => {
  it.each(['read_keys', 'set_settings', 'add_client', 'connect_provider', 'quit', 'add_media', 'set_default_background', 'constructor', '__proto__', ''])('refuses %j and changes nothing', async (name) => {
    const before = t.state()
    const [outcome] = await t.run([name, { type: 'delete_item' }])
    expect(outcome).toMatchObject({ ok: false, code: 'invalid' })
    expect(t.state().service).toBe(before.service)
    expect(t.results()).toEqual(['refused'])
  })

  it('says a planned action is unavailable', async () => {
    expect(await t.run(['switch_look', { key: '1' }])).toMatchObject([{ ok: false, code: 'unavailable' }])
  })

  it('offers no tool that reaches keys, settings, clients or files', () => {
    expect(toolSpecs.map((s) => s.name).filter((n) => /key|token|setting|client|provider|media|quit|mcp/.test(n))).toEqual([])
    expect(toolSpecs.every((s) => s.inputSchema['type'] === 'object')).toBe(true)
  })

  it.each([
    ['a missing field', 'add_text_item', { title: 'A' }],
    ['a field it does not know', 'next', { force: true }],
    ['a value out of range', 'add_countdown', { title: 'A', seconds: -1 }],
    ['no object at all', 'go_to_cue', 'song-1'],
  ])('refuses %s', async (_, name, input) => {
    expect(await t.run([name, input])).toMatchObject([{ ok: false, code: 'invalid' }])
  })

  it('opens only services from the recent list, by name', async () => {
    expect(await t.run(['open_service', { path: '/etc/passwd' }])).toMatchObject([{ ok: false, code: 'not_found' }])
  })
})

describe('reading', () => {
  it('never asks, and is logged', async () => {
    t.goLive()
    const [outcome] = await t.run(['get_state'])
    expect(outcome).toMatchObject({ ok: true, data: { onAir: true, screens: [{ name: 'Main', status: 'live' }], live: { cueIndex: 0 } } })
    expect(t.log.entries()).toMatchObject([{ actor: ASSISTANT, action: 'get_state', result: 'done' }])
  })

  it('gives no file path away', async () => {
    t.ok({ type: 'add_media', file: { type: 'file', path: '/Users/sam/Private/clip.mp4', kind: 'video', name: 'clip.mp4' }, duration: 5 })
    const outcomes = await t.run(['get_state'], ['get_service', { includeSlides: true }], ['get_item', { itemId: t.state().service.items.at(-1)?.id }], ['list_screens'], ['list_displays'], ['get_activity'])
    expect(outcomes.every((o) => o.ok)).toBe(true)
    expect(JSON.stringify(outcomes)).not.toContain('/Users/sam')
  })

  it('answers not_found for an item that is not there', async () => {
    expect(await t.run(['get_item', { itemId: 'nope' }])).toMatchObject([{ ok: false, code: 'not_found' }])
  })
})

describe('off air', () => {
  it('applies an edit at once, and Undo on its row takes it back', async () => {
    const before = t.items()
    const [outcome] = await t.run(['add_countdown', { title: 'Starting soon', seconds: 300 }])
    expect(outcome).toMatchObject({ ok: true, data: { itemId: t.state().service.items.at(-1)?.id } })
    expect(t.items()).toEqual([...before, 'Starting soon'])
    const logId = t.rows.get('add_countdown')?.logId ?? ''
    expect(t.record.canUndo(logId)).toBe(true)
    expect(t.record.undo(logId)).toEqual({ ok: true })
    expect(t.items()).toEqual(before)
    expect(t.results()).toEqual(['undone'])
    expect(t.record.undo(logId).ok).toBe(false)
  })

  it('offers Undo only on the latest edit, then on the one before it', async () => {
    await t.run(['add_text_item', { title: 'A', text: 'a' }])
    const first = t.rows.get('add_text_item')?.logId ?? ''
    await t.run(['add_text_item', { title: 'B', text: 'b' }])
    const second = t.rows.get('add_text_item')?.logId ?? ''
    expect([t.record.canUndo(first), t.record.canUndo(second)]).toEqual([false, true])
    t.record.undo(second)
    expect(t.record.canUndo(first)).toBe(true)
  })

  it('an undo by the assistant does not offer to undo somebody else\'s edit', async () => {
    t.ok({ type: 'add_text_item', title: 'Mine', text: 'x' }, { type: 'add_text_item', title: 'Mine 2', text: 'y' })
    await t.run(['undo'])
    expect(t.record.canUndo(t.rows.get('undo')?.logId ?? '')).toBe(false)
  })

  it('moves cues without asking', async () => {
    await t.run(['next'])
    expect(t.cue()).toBe(0)
  })

  it('reports the show\'s own refusal', async () => {
    expect(await t.run(['delete_item', { itemId: 'nope' }])).toMatchObject([{ ok: false, code: 'not_found' }])
    expect(t.results()).toEqual(['failed'])
  })

  it('asks before removing more than one item, the first one included', async () => {
    t.ok({ type: 'add_text_item', title: 'A', text: 'a' }, { type: 'add_text_item', title: 'B', text: 'b' })
    const [, a, b] = t.state().service.items.map((i) => i.id)
    const done = t.run(['delete_item', { itemId: a }], ['delete_item', { itemId: b }])
    await t.settled()
    expect(t.items()).toHaveLength(3)
    expect(t.card()?.rows).toHaveLength(2)
    t.gate.answer(t.card()?.id ?? '', true)
    await done
    expect(t.items()).toHaveLength(1)
  })

  it('asks for a second removal later in the same turn, not in the next turn', async () => {
    t.ok(...['A', 'B', 'C'].map((title) => ({ type: 'add_text_item', title, text: 'x' })))
    const ids = t.state().service.items.map((i) => i.id)
    await t.run(['delete_item', { itemId: ids[1] }])
    expect(t.items()).toHaveLength(3)
    const second = t.run(['delete_item', { itemId: ids[2] }])
    await t.settled()
    expect(t.gate.cards()).toHaveLength(1)
    t.gate.answer(t.card()?.id ?? '', false)
    await second
    t.newTurn()
    await t.run(['delete_item', { itemId: ids[2] }])
    expect(t.items()).toHaveLength(2)
  })

  it('asks before replacing all slides of a song', async () => {
    const itemId = t.state().service.items[0]?.id
    const done = t.run(['edit_lyrics', { itemId, lyrics: 'New words here', linesPerSlide: 1 }])
    await t.settled()
    expect(t.gate.cards()).toHaveLength(1)
    t.gate.answer(t.card()?.id ?? '', false)
    expect(await done).toMatchObject([{ ok: false, code: 'denied' }])
  })

  it('asks before a new service drops unsaved work, and not when there is none', async () => {
    t.ok({ type: 'add_text_item', title: 'Unsaved', text: 'x' })
    const done = t.run(['create_service', { name: 'Next week' }])
    await t.settled()
    expect(t.items()).toContain('Unsaved')
    t.gate.answer(t.card()?.id ?? '', true)
    await done
    expect(t.items()).toEqual([])
    await t.run(['create_service', { name: 'Another' }])
    expect(t.state().service.name).toBe('Another')
  })
})

describe('Go Live and End show', () => {
  it('always ask, off air and on, whatever the settings', async () => {
    t.choices.letStep = true
    t.ok({ type: 'add_screen', name: 'Main', target: { type: 'display', displayId: '2' } })
    const live = t.run(['go_live'])
    await t.settled()
    expect(t.state().onAir).toBe(false)
    expect(t.card()).toMatchObject({ live: true })
    expect(t.card()?.rows[0]?.text).toContain('Main')
    t.gate.answer(t.card()?.id ?? '', true)
    expect(await live).toMatchObject([{ ok: true }])
    expect(t.state().onAir).toBe(true)

    const end = t.run(['end_show'])
    await t.settled()
    expect(t.state().onAir).toBe(true)
    t.gate.answer(t.card()?.id ?? '', true)
    await end
    expect(t.state().onAir).toBe(false)
  })

  it('fails without a card when there is nothing to go live on', async () => {
    expect(await t.run(['go_live'])).toMatchObject([{ ok: false, code: 'unavailable' }])
  })

  it('no input can approve it', async () => {
    t.ok({ type: 'add_screen', name: 'Main', target: { type: 'window' } })
    const outcomes = await t.run(['go_live', { confirmed: true }], ['allow', { cardId: 'card-1' }], ['answer', { allow: true }])
    expect(outcomes.map((o) => !o.ok && o.code)).toEqual(['invalid', 'invalid', 'invalid'])
    expect(t.state().onAir).toBe(false)
  })
})

describe('on air', () => {
  beforeEach(() => t.goLive())

  it.each([
    ['go_to_cue', () => ({ itemId: t.songId(), cueIndex: 2 })],
    ['next', () => ({})],
    ['clear_layer', () => ({ layer: 'slide' })],
    ['clear_all', () => ({})],
    ['set_layer_content', () => ({ content: { type: 'message', text: 'Car lights on', placement: 'chip' } })],
    ['set_transition', () => ({ kind: 'cut' })],
  ])('%s asks, says which screens change, and changes nothing until Allow', async (name, input) => {
    const before = t.state().service
    const done = t.run([name, input()])
    await t.settled()
    expect(t.state().service).toBe(before)
    expect(t.card()).toMatchObject({ live: true, rows: [{ action: name }] })
    if (name !== 'set_transition') expect(t.card()?.rows[0]?.text).toContain('Main')
    expect(t.rows.get(name)?.status).toBe('waiting')
    expect(t.results()).toEqual(['waiting'])
    t.gate.answer(t.card()?.id ?? '', true)
    expect(await done).toMatchObject([{ ok: true }])
    expect(t.state().service).not.toBe(before)
    expect(t.results()).toEqual(['done'])
    expect(t.gate.cards()).toEqual([])
  })

  it('an edit that no screen shows applies at once', async () => {
    await t.run(['add_text_item', { title: 'Welcome', text: 'Hello' }])
    expect(t.items()).toContain('Welcome')
  })

  it('an edit that would reach a live screen asks', async () => {
    const itemId = t.songId()
    const slideId = t.state().service.layers.flatMap((l) => (l.kind === 'slide' ? [l.content?.slideId] : []))[0]
    const done = t.run(['update_slide', { itemId, slideId, lines: ['Oops'] }])
    await t.settled()
    expect(t.gate.cards()).toHaveLength(1)
    t.gate.answer(t.card()?.id ?? '', false)
    await done
  })

  it('an undo that would change a live screen asks', async () => {
    t.ok({ type: 'clear_layer', layer: 'slide' })
    const done = t.run(['undo'])
    await t.settled()
    expect(t.gate.cards()).toHaveLength(1)
    t.stop()
    await done
  })

  it('an edit that changes what follows a video by itself asks', async () => {
    t.ok({ type: 'add_media', file: { type: 'file', path: '/tmp/clip.mp4', kind: 'video', name: 'clip.mp4' }, duration: 5 })
    const clip = t.state().service.items.at(-1)?.id
    t.ok({ type: 'set_cue_video', itemId: clip, slideId: t.state().service.items.flatMap(cuesOf).at(-1)?.slide.id, end: 'advance' }, { type: 'go_to_cue', itemId: clip, cueIndex: 0 })
    const done = t.run(['add_text_item', { title: 'After', text: 'a' }])
    await t.settled()
    expect(t.card()?.rows[0]?.text).toContain('follows this video')
    expect(t.items()).not.toContain('After')
    t.gate.answer(t.card()?.id ?? '', false)
    await done
  })

  it('an undo that would stop the sound asks', async () => {
    t.ok({ type: 'add_media', file: { type: 'file', path: '/tmp/song.mp3', kind: 'audio', name: 'song.mp3' }, duration: 60 })
    const song = t.state().service.items.at(-1)?.id
    t.ok({ type: 'go_to_cue', itemId: song, cueIndex: 0 }, { type: 'clear_layer', layer: 'slide' }, { type: 'restore_layer', layer: 'slide' }, { type: 'play_video' })
    expect(t.state().video?.playing).toBe(true)
    const done = t.run(['undo'])
    await t.settled()
    expect(t.card()?.rows[0]?.text).toContain('playing changes')
    expect(t.state().video?.playing).toBe(true)
    t.gate.answer(t.card()?.id ?? '', false)
    await done
  })

  it('an undo card goes when there is a newer change, so it can only undo the one it was asked about', async () => {
    t.ok({ type: 'clear_layer', layer: 'background' })
    const done = t.run(['undo'])
    await t.settled()
    const { id = '' } = t.card() ?? {}
    t.ok({ type: 'add_text_item', title: 'Mine', text: 'x' })
    expect(t.card()).toBeUndefined()
    expect(t.gate.answer(id, true).ok).toBe(false)
    expect(await done).toMatchObject([{ ok: false, code: 'expired' }])
    expect(t.items()).toContain('Mine')
  })

  it('Go Live names only the screens that can open', async () => {
    t.ok({ type: 'end_show' }, { type: 'add_screen', name: 'Lobby', target: { type: 'display', displayId: '3' } })
    t.displays.unplug('3')
    const done = t.run(['go_live'])
    await t.settled()
    expect(t.card()?.rows[0]?.text).toMatch(/Main/)
    expect(t.card()?.rows[0]?.text).not.toMatch(/Lobby/)
    t.gate.answer(t.card()?.id ?? '', false)
    await done
  })

  it('a display for a screen asks, because the output opens at once', async () => {
    const done = t.run(['add_screen', { name: 'Lobby', displayId: '3' }])
    await t.settled()
    expect(t.card()?.rows[0]?.text).toContain('Lobby')
    t.stop()
    await done
  })

  it('opening notes over the operator\'s window asks', async () => {
    const done = t.run(['import_notes', { name: 'Notes', text: 'Point one' }])
    await t.settled()
    expect(t.state().review).toBeNull()
    t.stop()
    await done
  })

  it('refuses a new service', async () => {
    expect(await t.run(['create_service', { name: 'X' }])).toMatchObject([{ ok: false, code: 'show_live_blocked' }])
  })

  it('Next and Prev skip the card only when the operator chose that, and nothing else does', async () => {
    t.choices.letStep = true
    await t.run(['next'])
    expect(t.cue()).toBe(1)
    await t.run(['prev'])
    expect(t.cue()).toBe(0)
    const done = t.run(['clear_all'])
    await t.settled()
    expect(t.gate.cards()).toHaveLength(1)
    t.stop()
    await done
  })

  it('Deny changes nothing and tells the assistant', async () => {
    const before = t.state().service
    const done = t.run(['next'])
    await t.settled()
    t.gate.answer(t.card()?.id ?? '', false)
    expect(await done).toMatchObject([{ ok: false, code: 'denied' }])
    expect(t.state().service).toBe(before)
    expect(t.results()).toEqual(['denied'])
    expect(t.rows.get('next')?.status).toBe('denied')
  })

  it('expires after 60 seconds, and a late Allow does nothing', async () => {
    const before = t.state().service
    const done = t.run(['next'])
    await t.settled()
    const id = t.card()?.id ?? ''
    await vi.advanceTimersByTimeAsync(59_000)
    expect(t.gate.cards()).toHaveLength(1)
    await vi.advanceTimersByTimeAsync(1_000)
    expect(await done).toMatchObject([{ ok: false, code: 'expired' }])
    vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    expect(t.gate.answer(id, true).ok).toBe(false)
    expect(t.state().service).toBe(before)
    expect(t.results()).toEqual(['expired'])
  })

  it('an Allow after the Mac slept past the minute does not count', async () => {
    const done = t.run(['next'])
    await t.settled()
    vi.setSystemTime(Date.now() + 120_000) // the timer did not run while asleep
    t.gate.answer(t.card()?.id ?? '', true)
    expect(await done).toMatchObject([{ ok: false, code: 'expired' }])
    expect(t.cue()).toBe(0)
  })

  it.each([
    ['the live cue moves', () => t.ok({ type: 'next' })],
    ['a layer is cleared', () => t.ok({ type: 'clear_layer', layer: 'background' })],
    ['layer content changes', () => t.ok({ type: 'set_layer_content', layer: 'overlay', content: { type: 'clock', hour24: true } })],
    ['the show ends', () => t.ok({ type: 'end_show' })],
    ['a screen is added', () => t.ok({ type: 'add_screen', name: 'Lobby', target: { type: 'window' } })],
    ['a display is unplugged', () => t.displays.unplug(projector.id)],
    ['the item it names is edited', () => t.ok({ type: 'rename_item', itemId: t.songId(), title: 'Other' })],
  ])('is cancelled as stale when %s', async (_, change) => {
    const done = t.run(['go_to_cue', { itemId: t.songId(), cueIndex: 3 }])
    await t.settled()
    expect(t.gate.cards()).toHaveLength(1)
    change()
    expect(t.gate.cards()).toEqual([])
    expect(await done).toMatchObject([{ ok: false, code: 'expired' }])
    expect(t.cue()).not.toBe(3)
  })

  it('stays up when something it does not mention changes', async () => {
    const done = t.run(['go_to_cue', { itemId: t.songId(), cueIndex: 3 }])
    await t.settled()
    t.ok({ type: 'add_text_item', title: 'Later', text: 'x' })
    expect(t.gate.cards()).toHaveLength(1)
    t.gate.answer(t.card()?.id ?? '', true)
    await done
    expect(t.cue()).toBe(3)
  })

  it('holds the actions of one turn on one card and runs them in order', async () => {
    const done = t.run(['go_to_cue', { itemId: t.songId(), cueIndex: 2 }], ['next'], ['clear_layer', { layer: 'background' }])
    await t.settled()
    expect(t.gate.cards()).toHaveLength(1)
    expect(t.card()?.rows.map((r) => r.action)).toEqual(['go_to_cue', 'next', 'clear_layer'])
    t.gate.answer(t.card()?.id ?? '', true)
    expect((await done).every((o) => o.ok)).toBe(true)
    expect(t.cue()).toBe(3)
  })

  it('skips the rest of a card when one action fails', async () => {
    const act = t.show.act.bind(t.show)
    const done = t.run(['next'], ['clear_all'])
    await t.settled()
    t.show.act = (action) => (JSON.stringify(action).includes('next') ? { ok: false, error: 'End of service' } : act(action))
    t.gate.answer(t.card()?.id ?? '', true)
    expect(await done).toMatchObject([{ ok: false, code: 'invalid' }, { ok: false, code: 'skipped' }])
    expect(t.state().service.layers.some((l) => l.cleared)).toBe(false)
  })

  it('an edit between two live actions keeps its place: it waits for the first card', async () => {
    const done = t.run(['next'], ['add_text_item', { title: 'After', text: 'x' }])
    await t.settled()
    expect(t.items()).not.toContain('After')
    t.gate.answer(t.card()?.id ?? '', false)
    await done
    expect(t.items()).toContain('After')
  })

  it('Stop takes the card down and answers every call', async () => {
    const done = t.run(['next'], ['get_state'])
    await t.settled()
    t.stop()
    expect(await done).toMatchObject([{ ok: false, code: 'stopped' }, { ok: false, code: 'stopped' }])
    expect(t.gate.cards()).toEqual([])
    expect(t.cue()).toBe(0)
  })
})

describe('20 calls a turn', () => {
  it('runs 20 and refuses the rest, across steps', async () => {
    await t.run(...Array.from({ length: 15 }, (): [string] => ['get_state']))
    const outcomes = await t.run(...Array.from({ length: 10 }, (_, i): [string, unknown] => ['add_text_item', { title: `T${i}`, text: 'x' }]))
    expect(outcomes.filter((o) => o.ok)).toHaveLength(5)
    expect(outcomes.at(-1)).toMatchObject({ ok: false, code: 'rate_limited' })
    expect(t.items()).toHaveLength(6)
    // A model that keeps going can't push the rest out of the log.
    expect(t.results().filter((r) => r === 'refused')).toHaveLength(1)
  })

  it('counts calls held on a card, and refused ones', async () => {
    t.goLive()
    await t.run(...Array.from({ length: 18 }, (): [string] => ['nonsense']))
    const done = t.run(['next'], ['next'], ['next'])
    await t.settled()
    expect(t.card()?.rows).toHaveLength(2)
    t.gate.answer(t.card()?.id ?? '', true)
    expect(await done).toMatchObject([{ ok: true }, { ok: true }, { ok: false, code: 'rate_limited' }])
  })
})

describe('the scripture guard at the action layer', () => {
  const verse = 'For God so loved the world, that he gave his only Son'
  it.each([
    ['add_text_item', { title: 'Reading', text: verse }],
    ['add_text_item', { title: 'Nahum 1:7', text: 'The Lord is good, a refuge in times of trouble' }],
    ['add_song_from_lyrics', { title: 'Reading', lyrics: verse }],
    ['import_notes', { name: 'Reading', text: verse }],
    ['set_layer_content', { content: { type: 'message', text: verse, placement: 'banner' } }],
    ['set_layer_content', { content: { type: 'lower_third', title: 'God is love', subtitle: '1 John 4:8' } }],
    ['add_countdown', { title: verse, seconds: 60 }],
    ['create_service', { name: verse }],
  ])('%s refuses Bible text', async (name, input) => {
    const before = t.state().service
    expect(await t.run([name, input])).toMatchObject([{ ok: false, code: 'scripture_refused' }])
    expect(t.state().service).toBe(before)
    expect(t.state().review).toBeNull()
    expect(t.results()).toEqual(['refused'])
  })

  it('refuses what looks harmless when the operator asked for a passage', async () => {
    t.newTurn('Put Nahum 1:7 on a slide')
    expect(await t.run(['add_text_item', { title: 'Reading', text: 'The Lord is good, a refuge in times of trouble' }])).toMatchObject([{ ok: false, code: 'scripture_refused' }])
  })

  describe('with an imported reading in the service', () => {
    beforeEach(() => t.ok({
      type: 'add_notes',
      items: [{ title: 'Reading', notes: [], sections: [{ name: 'Reading', slides: [{ lines: ['Consider it pure joy, my brothers'], reference: 'James 1:2' }] }] }],
    }))
    it('will not reword it', async () => {
      expect(await t.run(['update_slide', { ...t.reading(), lines: ['Consider it great joy, friends'] }])).toMatchObject([{ ok: false, code: 'scripture_refused' }])
    })

    it('may move it, rename its item and break its lines', async () => {
      const { itemId } = t.reading()
      const outcomes = await t.run(
        ['move_item', { itemId, before: t.state().service.items[0]?.id }],
        ['rename_item', { itemId, title: 'James 1:2' }],
        ['update_slide', { ...t.reading(), lines: ['Consider it pure joy,', 'my brothers'] }],
      )
      expect(outcomes.map((o) => o.ok)).toEqual([true, true, true])
    })
  })

  it('will not present an item\'s own words as a passage', async () => {
    await t.run(['add_text_item', { title: 'Thought', text: 'The Lord is good, a refuge in times of trouble' }])
    expect(await t.run(['rename_item', { itemId: t.state().selectedItemId, title: 'Nahum 1:7' }])).toMatchObject([{ ok: false, code: 'scripture_refused' }])
  })

  it('will not present a song\'s words as a passage, and still renames an item that holds one', async () => {
    expect(await t.run(['rename_item', { itemId: t.songId(), title: 'Psalm 100:1-3' }])).toMatchObject([{ ok: false, code: 'scripture_refused' }])
    t.ok({ type: 'add_text_item', title: 'John 3:16', text: verse })
    expect(await t.run(['rename_item', { itemId: t.state().selectedItemId, title: 'Welcome' }])).toMatchObject([{ ok: true }])
  })

  it('may name a passage', async () => {
    expect(await t.run(['add_text_item', { title: 'Reading', text: 'John 3:16-18' }])).toMatchObject([{ ok: true }])
  })
})

describe('other doors in the log', () => {
  it('logs a client\'s actions with their outcome, and the operator\'s key moments only', () => {
    const client = t.record.door({ kind: 'client', name: 'MCP client' })
    const operator = t.record.door(YOU, new Set(['clear_all']))
    client.act({ type: 'next' })
    client.act({ type: 'go_to_cue', itemId: 'nope', cueIndex: 0 })
    operator.act({ type: 'next' })
    operator.act({ type: 'clear_all' })
    client.act('garbage')
    expect(t.log.entries()).toMatchObject([
      { actor: { kind: 'client' }, action: 'next', result: 'done' },
      { actor: { kind: 'client' }, action: 'go_to_cue', result: 'failed', errorCode: 'not_found' },
      { actor: YOU, action: 'clear_all', result: 'done' },
    ])
  })
})
