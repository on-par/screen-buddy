import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { activityLog } from './activity'
import { cuesOf } from '../cues'
import { fixtureShow, projector } from './assistant.fixture'
import { toolSpecs } from './catalog'
import { createGate, newTurn, type Outcome, type Row } from './gate'
import { isRecord } from './records'
import { ASSISTANT, recorder, YOU } from './recorder'

/** The id of the item an edit adds. */
const madeId = (outcome: Outcome | undefined) => (outcome?.ok && isRecord(outcome.data) ? String(outcome.data['itemId']) : '')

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
    proposal: () => gate.proposal(),
    apply: () => gate.apply(gate.proposal()?.id ?? ''),
    slideId: () => t.state().service.items.flatMap(cuesOf)[0]?.slide.id,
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
    const file = { type: 'file', path: '/Users/sam/Private/wall.jpg', kind: 'image', name: 'wall.jpg' }
    t.ok({ type: 'add_to_bin', file, duration: null },
      { type: 'set_slide_background', itemId: t.songId(), slideId: t.slideId(), spec: { media: { type: 'media', ref: file }, dim: 0 } }, { type: 'next' })
    t.ok({ type: 'add_media', file: { type: 'file', path: '/Users/sam/Private/clip.mp4', kind: 'video', name: 'clip.mp4' }, duration: 5 })
    const outcomes = await t.run(['get_state'], ['get_service', { includeSlides: true }], ['get_item', { itemId: t.state().service.items.at(-1)?.id }], ['list_screens'], ['list_displays'], ['get_activity'])
    expect(outcomes.every((o) => o.ok)).toBe(true)
    expect(JSON.stringify(outcomes)).not.toContain('/Users/sam')
  })

  it('tells which layers a Stream screen carries', async () => {
    t.ok({ type: 'add_screen', name: 'Online', layout: 'stream', target: { type: 'window' } })
    expect(await t.run(['list_screens'])).toMatchObject([{ ok: true, data: [{ name: 'Online', layout: 'stream', layers: ['slide', 'lowerThird'] }] }])
  })

  it('answers not_found for an item that is not there', async () => {
    expect(await t.run(['get_item', { itemId: 'nope' }])).toMatchObject([{ ok: false, code: 'not_found' }])
    expect(t.rows.get('get_item')).toMatchObject({ status: 'failed', error: 'No such item.' })
    expect(t.results()).toEqual(['failed'])
  })
})

describe('off air', () => {
  it('an undo by the assistant does not offer to undo somebody else\'s edit', async () => {
    t.ok({ type: 'add_text_item', title: 'Mine', text: 'x' }, { type: 'add_text_item', title: 'Mine 2', text: 'y' })
    const done = t.run(['undo'])
    await t.settled()
    expect(t.items()).toContain('Mine 2')
    t.gate.answer(t.card()?.id ?? '', true)
    await done
    expect(t.items()).not.toContain('Mine 2')
    expect(t.record.canUndo(t.rows.get('undo')?.logId ?? '')).toBe(false)
  })

  it('moves cues without asking', async () => {
    await t.run(['next'])
    expect(t.cue()).toBe(0)
  })

  it('reports the show\'s own refusal', async () => {
    expect(await t.run(['delete_item', { itemId: 'nope' }])).toMatchObject([{ ok: false, code: 'not_found' }])
    expect(t.results()).toEqual(['failed'])
    expect(t.proposal()).toBeNull()
  })

  it.each([
    ['add_screen', { name: 'Lobby' }],
    ['set_transition', { kind: 'fade', seconds: 1 }],
  ])('%s is no part of a proposal, so it asks', async (name, input) => {
    const before = t.state()
    const done = t.run([name, input])
    await t.settled()
    expect(t.state()).toBe(before)
    expect(t.card()?.rows).toHaveLength(1)
    t.gate.answer(t.card()?.id ?? '', false)
    await done
  })

  it('asks before a new service, and says when unsaved work goes', async () => {
    t.ok({ type: 'add_text_item', title: 'Unsaved', text: 'x' })
    const done = t.run(['create_service', { name: 'Next week' }])
    await t.settled()
    expect(t.items()).toContain('Unsaved')
    expect(t.card()?.rows[0]?.text).toContain('Unsaved changes')
    t.gate.answer(t.card()?.id ?? '', true)
    await done
    expect(t.items()).toEqual([])
    expect(t.state().service.name).toBe('Next week')
  })
})

describe('words for the screens', () => {
  const long = `${'Please move your car from the north lot. '.repeat(5)}Thank you.`
  it.each([
    ['message', { type: 'message', text: long, placement: 'banner' }],
    ['lower third', { type: 'lower_third', title: 'Sam', subtitle: long }],
  ])('a card shows all of a long %s before Allow', async (_, content) => {
    t.goLive()
    const done = t.run(['set_layer_content', { content }])
    await t.settled()
    expect(t.card()?.rows[0]?.text).toContain(long)
    t.gate.answer(t.card()?.id ?? '', false)
    await done
  })

  it('a countdown\'s title is shown whole when it is added, renamed and started', async () => {
    t.goLive()
    t.ok({ type: 'add_countdown', title: long, seconds: 60 })
    const itemId = t.state().service.items.find((i) => i.kind === 'countdown')?.id
    await t.run(['add_countdown', { title: long, seconds: 60 }], ['rename_item', { itemId, title: `${long} Now.` }])
    expect(t.proposal()?.rows.map((row) => row.text)).toEqual([expect.stringContaining(long), expect.stringContaining(`${long} Now.`)])
    const done = t.run(['set_layer_content', { content: { type: 'countdown', itemId } }])
    await t.settled()
    expect(t.card()?.rows[0]?.text).toContain(long)
    t.gate.answer(t.card()?.id ?? '', false)
    await done
  })
})

it('says that a Stage screen changes when an edit renames the next item it names', async () => {
  t.ok({ type: 'add_screen', name: 'Band', layout: 'stage', target: { type: 'display', displayId: '3' } })
  t.goLive()
  t.ok({ type: 'add_text_item', title: 'Offering', text: 'Thank you' })
  const itemId = t.state().service.items.find((i) => i.title === 'Offering')?.id
  await t.run(['rename_item', { itemId, title: 'Giving' }])
  expect(t.proposal()?.effects).toEqual(['Band changes.'])
})

it('says on the card that music under the slides starts, and asks before it does', async () => {
  t.ok({ type: 'add_media', file: { type: 'file', path: '/media/bed.mp3', kind: 'audio', name: 'bed.mp3' }, duration: 60 })
  const itemId = t.state().selectedItemId
  t.ok({ type: 'set_cue_video', itemId, slideId: `${itemId}-1`, music: true }, { type: 'select_item', itemId: t.songId() })
  t.goLive()
  const run = t.run(['go_to_cue', { itemId, cueIndex: 0 }])
  await t.settled()
  expect(t.card()?.rows[0]?.text).toContain('What is playing changes.')
  expect(t.state().music).toBeNull()
  t.gate.answer(t.card()?.id ?? '', true)
  await run
  expect(t.state().music).toMatchObject({ playing: true })
})

describe('a proposal', () => {
  const song = { title: 'Holy Night', lyrics: 'O holy night the stars are brightly shining\nIt is the night of our dear birth', linesPerSlide: 1 }

  it('changes nothing until Apply, then everything at once, and one Undo takes it all back', async () => {
    const before = t.state()
    const outcomes = await t.run(['add_countdown', { title: 'Starting soon', seconds: 300 }], ['add_text_item', { title: 'Welcome', text: 'Hello' }], ['rename_item', { itemId: t.songId(), title: 'Grace' }])
    expect(outcomes.every((o) => o.ok)).toBe(true)
    expect(t.state()).toBe(before)
    expect(t.gate.cards()).toEqual([])
    expect(t.proposal()?.rows.map((r) => r.action)).toEqual(['add_countdown', 'add_text_item', 'rename_item'])
    expect(t.results()).toEqual(['proposed', 'proposed', 'proposed'])

    expect(t.apply()).toEqual({ ok: true })
    expect(t.items()).toEqual(['Grace', 'Starting soon', 'Welcome'])
    expect(t.proposal()).toBeNull()
    expect(t.results()).toEqual(['done', 'done', 'done', 'done'])
    t.ok({ type: 'undo' })
    expect(t.state().service.items).toEqual(before.service.items)
    t.ok({ type: 'redo' })
    expect(t.items()).toEqual(['Grace', 'Starting soon', 'Welcome'])
  })

  it('can be undone from its row in the log while it is the latest change', async () => {
    const before = t.items()
    await t.run(['add_text_item', { title: 'A', text: 'a' }], ['add_text_item', { title: 'B', text: 'b' }])
    t.apply()
    const row = t.log.entries().at(-1)
    expect(row).toMatchObject({ action: 'apply_changes', result: 'done' })
    expect(t.record.undo(row?.id ?? '')).toEqual({ ok: true })
    expect(t.items()).toEqual(before)
    expect(t.results()).toEqual(['undone', 'undone', 'undone'])
  })

  it('Discard changes nothing and says so in the log', async () => {
    const before = t.state()
    await t.run(['add_text_item', { title: 'A', text: 'a' }])
    expect(t.gate.discard(t.proposal()?.id)).toEqual({ ok: true })
    expect(t.state()).toBe(before)
    expect(t.proposal()).toBeNull()
    expect(t.results()).toEqual(['discarded'])
  })

  it('lets later edits build on earlier ones, also in the next turn', async () => {
    const [added] = await t.run(['add_text_item', { title: 'Draft', text: 'First words' }])
    const itemId = madeId(added)
    t.newTurn()
    const [read] = await t.run(['get_item', { itemId }])
    expect(JSON.stringify(read)).toContain('First words')
    await t.run(['rename_item', { itemId, title: 'Welcome' }], ['move_item', { itemId, before: t.songId() }])
    expect(t.proposal()?.rows).toHaveLength(3)
    t.apply()
    expect(t.items()[0]).toBe('Welcome')
  })

  it('shows the words that go and the words that come', async () => {
    const itemId = t.songId()
    await t.run(['update_slide', { itemId, slideId: t.slideId(), lines: ['New words'] }])
    const [row] = t.proposal()?.rows ?? []
    expect(row?.before).toHaveLength(1)
    expect(row?.before[0]).toContain('Amazing grace')
    expect(row?.after).toEqual(['New words'])
  })

  it('keeps its place when the operator selects something else, and goes in where it was proposed', async () => {
    t.ok({ type: 'add_text_item', title: 'Last', text: 'x' }, { type: 'select_item', itemId: t.songId() })
    await t.run(['add_text_item', { title: 'Middle', text: 'a' }])
    t.ok({ type: 'select_item', itemId: t.state().service.items.at(-1)?.id })
    t.apply()
    expect(t.items().slice(1)).toEqual(['Middle', 'Last'])
  })

  it('survives a change it has nothing to do with', async () => {
    t.ok({ type: 'add_text_item', title: 'Other', text: 'x' })
    await t.run(['rename_item', { itemId: t.songId(), title: 'Grace' }])
    t.ok({ type: 'rename_item', itemId: t.state().selectedItemId, title: 'Changed' }, { type: 'next' })
    t.apply()
    expect(t.items()).toEqual(['Grace', 'Changed'])
  })

  it('leaves the operator on the item they selected, unless it adds one', async () => {
    t.ok({ type: 'add_text_item', title: 'Mine', text: 'x' }, { type: 'select_item', itemId: t.songId() })
    await t.run(['rename_item', { itemId: t.songId(), title: 'Grace' }])
    const mine = t.state().service.items.at(-1)?.id
    t.ok({ type: 'select_item', itemId: mine })
    t.apply()
    expect(t.state().selectedItemId).toBe(mine)
  })

  it('says where a new item goes, refuses a place that is not there, and ends when it goes', async () => {
    expect(await t.run(['add_text_item', { title: 'A', text: 'a', after: 'nope' }])).toMatchObject([{ ok: false, code: 'not_found' }])
    t.ok({ type: 'add_text_item', title: 'Anchor', text: 'x' }, { type: 'select_item', itemId: t.songId() })
    const after = t.state().service.items.at(-1)?.id
    await t.run(['add_text_item', { title: 'A', text: 'a', after }])
    expect(t.proposal()?.rows[0]?.text).toContain('after "Anchor"')
    t.ok({ type: 'delete_item', itemId: after })
    expect(t.proposal()).toBeNull()
  })

  it('shows slides that only change order or repeat', async () => {
    t.ok({ type: 'add_song_from_lyrics', title: 'Three', lyrics: 'one\n\ntwo\n\nthree', linesPerSlide: 1 })
    await t.run(['edit_lyrics', { itemId: t.state().selectedItemId, lyrics: 'three\n\none\n\ntwo\n\ntwo again', linesPerSlide: 1 }])
    expect(t.proposal()?.rows[0]).toMatchObject({ before: ['one', 'two', 'three'], after: ['three', 'one', 'two', 'two again'] })
  })

  it.each([
    ['the item it is about changed', () => t.ok({ type: 'rename_item', itemId: t.songId(), title: 'Mine' })],
    ['the item it is about is gone', () => t.ok({ type: 'delete_item', itemId: t.songId() })],
    ['another service is open', () => t.ok({ type: 'create_service', name: 'New', discard: true })],
  ])('ends when %s', async (_, change) => {
    await t.run(['update_slide', { itemId: t.songId(), slideId: t.slideId(), lines: ['New words'] }])
    const { id = '' } = t.proposal() ?? {}
    change()
    const after = t.state()
    expect(t.proposal()).toBeNull()
    expect(t.gate.apply(id).ok).toBe(false)
    expect(t.state()).toBe(after)
    expect(t.results()).toEqual(['expired'])
  })

  it('ends when a new item takes the id a later edit points to', async () => {
    const [added] = await t.run(['add_text_item', { title: 'Theirs', text: 'a' }])
    const itemId = madeId(added)
    await t.run(['rename_item', { itemId, title: 'Renamed' }])
    t.ok({ type: 'add_text_item', title: 'Mine', text: 'b' })
    expect(t.proposal()).toBeNull()
    expect(t.items()).toContain('Mine')
  })

  it('an Apply counts only for the proposal that was read', async () => {
    await t.run(['add_text_item', { title: 'A', text: 'a' }])
    const { id = '' } = t.proposal() ?? {}
    await t.run(['delete_item', { itemId: t.songId() }])
    expect(t.gate.apply(id).ok).toBe(false)
    expect(t.gate.discard(id).ok).toBe(false)
    expect(t.items()).toHaveLength(1)
    expect(t.apply().ok).toBe(true)
  })

  it('is out of reach for live actions until it is applied', async () => {
    const [added] = await t.run(['add_text_item', { title: 'A', text: 'a' }])
    const itemId = madeId(added)
    expect(await t.run(['go_to_cue', { itemId, cueIndex: 0 }])).toMatchObject([{ ok: false, code: 'not_applied' }])
    t.apply()
    expect(await t.run(['go_to_cue', { itemId, cueIndex: 0 }])).toMatchObject([{ ok: true }])
  })

  it('refuses a verse put in over two proposed slides', async () => {
    const [added] = await t.run(['add_text_item', { title: 'Welcome', text: 'One\n\nTwo' }])
    const itemId = madeId(added)
    expect(await t.run(['update_slide', { itemId, slideId: `${itemId}-1`, lines: ['For God so'] }], ['update_slide', { itemId, slideId: `${itemId}-2`, lines: ['loved the world'] }]))
      .toMatchObject([{ ok: true }, { ok: false, code: 'scripture_refused' }])
  })

  it('marks lyrics the assistant wrote as unverified', async () => {
    await t.run(['add_song_from_lyrics', song], ['update_slide', { itemId: t.songId(), slideId: t.slideId(), lines: ['New words'] }])
    expect(t.proposal()?.unverified).toBe(true)
    t.apply()
    const flags = t.state().service.items.map((i) => (i.kind === 'song' ? i.sections.flatMap((s) => s.slides.map((slide) => slide.unverified === true)) : []))
    expect(flags[0]?.filter(Boolean)).toHaveLength(1)
    expect(flags[1]).toEqual([true, true])
  })

  it('does not doubt a song that comes from the library, or plain text', async () => {
    t.ok({ type: 'add_song_from_lyrics', title: 'Mine', lyrics: 'My own words' })
    await t.run(['add_library_song', { libraryId: t.state().library.at(-1)?.id }], ['add_text_item', { title: 'A', text: 'a' }])
    expect(t.proposal()).toMatchObject({ unverified: false })
  })
})

describe('what the operator can rely on', () => {
  it('a client\'s or your own edit to something else in the list keeps a proposal; the library song it adds must stay', async () => {
    t.ok({ type: 'add_song_from_lyrics', title: 'Mine', lyrics: 'My own words' })
    const libraryId = t.state().library.at(-1)?.id
    await t.run(['add_library_song', { libraryId }])
    t.ok({ type: 'edit_lyrics', scope: 'library', itemId: t.state().selectedItemId, lyrics: 'Other words', linesPerSlide: 1 })
    expect(t.proposal()).toBeNull()
  })

  it('a proposal goes when the item it goes after is deleted', async () => {
    t.ok({ type: 'add_text_item', title: 'Here', text: 'x' })
    await t.run(['add_text_item', { title: 'A', text: 'a' }])
    t.ok({ type: 'delete_item', itemId: t.state().selectedItemId })
    expect(t.proposal()).toBeNull()
  })

  it('a proposal keeps its id while it says the same, and gets a new one when the room would see something else', async () => {
    t.goLive()
    await t.run(['update_slide', { itemId: t.songId(), slideId: t.slideId(), lines: ['New words'] }])
    const { id, effects } = t.proposal() ?? {}
    expect(t.proposal()?.id).toBe(id)
    expect(effects).toHaveLength(1)
    t.ok({ type: 'clear_layer', layer: 'slide' })
    expect(t.proposal()?.id).not.toBe(id)
    expect(t.proposal()?.effects).toEqual([])
    expect(t.gate.apply(id ?? '').ok).toBe(false)
  })

  it('a failed action does not pretend to be done anywhere', async () => {
    const [outcome] = await t.run(['go_to_cue', { itemId: t.songId(), cueIndex: 99 }])
    expect(outcome).toMatchObject({ ok: false, code: 'not_found' })
    expect(t.rows.get('go_to_cue')).toMatchObject({ status: 'failed', risk: 'live' })
    expect(t.log.entries().at(-1)).toMatchObject({ result: 'failed', errorCode: 'not_found', actor: ASSISTANT })
    expect(t.log.entries().at(-1)?.detail).toBeTruthy()
  })

  it('a done action has its row, its log entry and its answer, all the same', async () => {
    const [outcome] = await t.run(['next'])
    const row = t.rows.get('next')
    expect(row).toMatchObject({ status: 'done', risk: 'live', error: null })
    expect(t.log.entries().at(-1)).toMatchObject({ id: row?.logId, summary: row?.summary, result: 'done', errorCode: null, detail: null })
    expect(outcome).toEqual({ ok: true, data: { done: row?.summary } })
  })

  it('off air a sentence says nothing about screens', async () => {
    await t.run(['next'])
    expect(t.rows.get('next')?.summary).not.toMatch(/change/)
  })

  it('a read with a wrong input fails and is logged as a failed read', async () => {
    expect(await t.run(['get_item', { nope: 1 }])).toMatchObject([{ ok: false, code: 'invalid' }])
    expect(t.rows.get('get_item')).toMatchObject({ status: 'failed', risk: 'read' })
    expect(t.results()).toEqual(['failed'])
  })

  it('an unknown name and one that is planned are told apart', async () => {
    await t.run(['switch_look'], ['nonsense'])
    expect([t.rows.get('switch_look')?.status, t.rows.get('nonsense')?.status]).toEqual(['failed', 'refused'])
  })

  it('names the field that is wrong', async () => {
    const [outcome] = await t.run(['add_countdown', { title: 'A', seconds: -1 }])
    expect(outcome?.ok === false && outcome.error).toContain('seconds')
    const [whole] = await t.run(['next', 5])
    expect(whole?.ok === false && whole.error).toMatch(/the input/)
  })

  it('reads what is proposed as proposed, not as part of the show', async () => {
    const [plain] = await t.run(['get_state'])
    expect(plain?.ok && plain.data).not.toHaveProperty('proposedAndNotApplied')
    await t.run(['add_text_item', { title: 'Draft', text: 'a' }])
    const [read] = await t.run(['get_state'])
    const data = read?.ok && isRecord(read.data) ? read.data : {}
    expect(JSON.stringify(data['items'])).not.toContain('Draft')
    expect(JSON.stringify(data['proposedAndNotApplied'])).toContain('Draft')
  })

  it('no item anywhere is not found, also while there is a proposal', async () => {
    await t.run(['add_text_item', { title: 'Draft', text: 'a' }])
    expect(await t.run(['go_to_cue', { itemId: 'nope', cueIndex: 0 }])).toMatchObject([{ ok: false, code: 'not_found' }])
  })

  it('an answer to a card that is gone, or a discard with nothing to discard, changes nothing', () => {
    const lines: string[] = []
    const spy = vi.spyOn(console, 'warn').mockImplementation((line: string) => void lines.push(line))
    expect(t.gate.answer('card-9', true).ok).toBe(false)
    spy.mockRestore()
    expect(lines.join()).toContain('NO_CARD')
    expect(t.gate.discard()).toEqual({ ok: true })
    expect(t.gate.discard('proposal-9').ok).toBe(false)
    expect(t.gate.apply('').ok).toBe(false)
    expect(t.log.entries()).toEqual([])
  })

  it('lyrics that hold scripture may be split again, not reworded', async () => {
    const verse = 'For God so loved the world, that he gave his only Son'
    t.ok({ type: 'add_song_from_lyrics', title: 'Verse', lyrics: verse, linesPerSlide: 2 })
    const itemId = t.state().selectedItemId
    expect(await t.run(['edit_lyrics', { itemId, lyrics: 'God loved everybody and gave a son', linesPerSlide: 1 }])).toMatchObject([{ ok: false, code: 'scripture_refused' }])
    expect(await t.run(['edit_lyrics', { itemId, lyrics: verse.replace(', ', ',\n'), linesPerSlide: 1 }])).toMatchObject([{ ok: true }])
  })

  it('a new service that waits for an answer is dropped when the service changes, and Stop leaves nothing waiting', async () => {
    t.ok({ type: 'add_text_item', title: 'Unsaved', text: 'x' })
    const first = t.run(['create_service', { name: 'Next' }])
    await t.settled()
    expect(t.card()?.live).toBe(false)
    t.ok({ type: 'rename_item', itemId: t.songId(), title: 'More work' })
    expect(await first).toMatchObject([{ ok: false, code: 'expired' }])
    const second = t.run(['create_service', { name: 'Next' }])
    await t.settled()
    t.gate.stop()
    expect(await second).toMatchObject([{ ok: false, code: 'stopped' }])
    expect(t.items()).toContain('Unsaved')
  })

  it('a card about one item goes when that item changes', async () => {
    t.goLive()
    t.ok({ type: 'add_text_item', title: 'Next up', text: 'x' })
    const itemId = t.state().selectedItemId
    const done = t.run(['go_to_cue', { itemId, cueIndex: 0 }])
    await t.settled()
    expect(t.card()?.live).toBe(true)
    t.ok({ type: 'set_arrangement', itemId: t.songId(), sectionIds: t.state().service.items.flatMap((i) => (i.kind === 'song' ? i.arrangement : [])) })
    expect(t.card()).toBeDefined()
    t.ok({ type: 'update_slide', itemId, slideId: `${itemId}-1`, lines: ['y'] })
    expect(t.card()).toBeUndefined()
    await done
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

  it('a proposal that no screen shows says nothing changes on them', async () => {
    await t.run(['add_text_item', { title: 'Welcome', text: 'Hello' }])
    expect(t.proposal()).toMatchObject({ onAir: true, effects: [] })
    expect(t.items()).not.toContain('Welcome')
  })

  it('a proposal that reaches a live screen says which, and waits for Apply', async () => {
    const slideId = t.state().service.layers.flatMap((l) => (l.kind === 'slide' ? [l.content?.slideId] : []))[0]
    await t.run(['update_slide', { itemId: t.songId(), slideId, lines: ['Oops'] }])
    expect(t.proposal()?.effects).toEqual(['Main changes.'])
    expect(JSON.stringify(t.state().service)).not.toContain('Oops')
  })

  it('an undo that would change a live screen asks', async () => {
    t.ok({ type: 'clear_layer', layer: 'slide' })
    const done = t.run(['undo'])
    await t.settled()
    expect(t.gate.cards()).toHaveLength(1)
    t.stop()
    await done
  })

  it('a proposal that changes what follows a video by itself says so', async () => {
    t.ok({ type: 'add_media', file: { type: 'file', path: '/tmp/clip.mp4', kind: 'video', name: 'clip.mp4' }, duration: 5 })
    const clip = t.state().service.items.at(-1)?.id
    t.ok({ type: 'set_cue_video', itemId: clip, slideId: t.state().service.items.flatMap(cuesOf).at(-1)?.slide.id, end: 'advance' }, { type: 'go_to_cue', itemId: clip, cueIndex: 0 })
    await t.run(['add_text_item', { title: 'After', text: 'a' }])
    expect(t.proposal()?.effects.join()).toContain('follows this video')
    expect(t.items()).not.toContain('After')
  })

  it('a new background for the song that follows a video by itself says so', async () => {
    t.ok({ type: 'add_media', file: { type: 'file', path: '/tmp/clip.mp4', kind: 'video', name: 'clip.mp4' }, duration: 5 })
    const clip = t.state().service.items.at(-1)?.id
    const song = t.songId()
    t.ok({ type: 'move_item', itemId: clip, before: song })
    t.ok({ type: 'set_cue_video', itemId: clip, slideId: t.state().service.items.filter((i) => i.id === clip).flatMap(cuesOf)[0]?.slide.id, end: 'advance' }, { type: 'go_to_cue', itemId: clip, cueIndex: 0 })
    await t.run(['set_item_background', { itemId: song, background: '#ff0000' }])
    expect(t.proposal()?.effects.join()).toContain('follows this video')
  })

  it('a change to the song an armed macro brings on after a video says so', async () => {
    t.ok({ type: 'add_media', file: { type: 'file', path: '/tmp/clip.mp4', kind: 'video', name: 'clip.mp4' }, duration: 5 })
    const clip = t.state().service.items.at(-1)?.id
    const song = t.songId()
    t.ok({ type: 'save_macro', macro: { name: 'After', trigger: { on: 'media_ended', itemId: clip }, steps: [{ do: 'show_item', itemId: song }] } },
      { type: 'arm_macros', armed: true }, { type: 'go_to_cue', itemId: clip, cueIndex: 0 })
    await t.run(['set_item_background', { itemId: song, background: '#ff0000' }])
    expect(t.proposal()?.effects.join()).toContain('follows this video')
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
    expect(t.items()).not.toContain('After')
    expect(t.proposal()?.rows).toHaveLength(1)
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
    expect(t.proposal()?.rows).toHaveLength(5)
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
    t.apply()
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

const groupId = (name: string) => t.state().service.groups?.find((g) => g.name === name)?.id
const offering: [string, unknown] = ['add_text_item', { title: 'Offering', text: 'Give' }]
const inSection = (name: string) => t.state().service.items.filter((i) => i.groupId === groupId(name)).map((i) => i.title)

describe('proposals in a service with sections', () => {
  it('a new item goes into the section that was selected, wherever the operator looks meanwhile', async () => {
    t.ok({ type: 'add_group', name: 'Worship' }, { type: 'add_group', name: 'Sermon' })
    t.ok({ type: 'select_group', groupId: groupId('Worship') })
    await t.run(offering)
    expect(t.proposal()?.rows).toMatchObject([{ text: 'Add the text item "Offering" to the section "Worship".' }])
    t.ok({ type: 'select_group', groupId: groupId('Sermon') })
    expect(t.apply()).toEqual({ ok: true })
    expect(inSection('Worship')).toEqual(['Offering'])
  })

  it('the proposal ends when its section is taken away', async () => {
    t.ok({ type: 'add_group', name: 'Worship' })
    await t.run(offering)
    t.ok({ type: 'delete_group', groupId: groupId('Worship') })
    expect(t.proposal()).toBeNull()
  })

  it('says when an item fills the selected empty slot; a countdown goes beside it', async () => {
    t.ok({ type: 'add_slot', title: 'Offering song' })
    await t.run(['add_countdown', { title: 'Timer', seconds: 60 }])
    expect(t.proposal()?.rows).toMatchObject([{ text: 'Add the countdown "Timer" after "Offering song".' }])
    t.gate.discard()
    await t.run(offering)
    expect(t.proposal()?.rows).toMatchObject([{ text: 'Add the text item "Offering" in the empty slot "Offering song".' }])
    t.apply()
    expect(t.items()).toContain('Offering')
    expect(t.items()).not.toContain('Offering song')
  })

  it('applying an edit leaves the operator on the section or item they went to', async () => {
    t.ok({ type: 'add_group', name: 'Worship' }, { type: 'select_item', itemId: t.songId() })
    await t.run(['rename_item', { itemId: t.songId(), title: 'Grace' }])
    t.ok({ type: 'select_group', groupId: groupId('Worship') })
    t.apply()
    expect(t.state()).toMatchObject({ selectedItemId: null, selectedGroupId: groupId('Worship') })
    await t.run(['rename_item', { itemId: t.songId(), title: 'Amazing' }])
    t.ok({ type: 'select_item', itemId: t.songId() })
    t.apply()
    expect(t.state().selectedItemId).toBe(t.songId())
  })
})
