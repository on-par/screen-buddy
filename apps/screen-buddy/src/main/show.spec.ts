import { describe, expect, it } from 'vitest'
import type { Action, DisplayInfo, Rect, Section, Service, Snapshot } from '../shared/model'
import { BUILT_IN_STYLE } from '../shared/style'
import { FakeDisplays } from './fake-displays'
import { runShow, type OutputWindows, type Placement } from './outputs'
import { amazingGraceService } from './amazing-grace.fixture'

const laptop: DisplayInfo = { id: '1', label: 'Built-in Retina Display', bounds: { x: 0, y: 0, width: 1512, height: 982 } }
const projector: DisplayInfo = { id: '2', label: 'Projector', bounds: { x: 1512, y: 0, width: 1920, height: 1080 } }
const tv: DisplayInfo = { id: '3', label: 'Lobby TV', bounds: { x: 3432, y: 0, width: 3840, height: 2160 } }
const side: DisplayInfo = { id: '4', label: 'Side TV', bounds: { x: 7272, y: 0, width: 1920, height: 1080 } }

const VERSE_1 = ['Amazing grace! How sweet the sound', 'That saved a wretch like me!']
const VERSE_1B = ['I once was lost, but now am found;', 'Was blind, but now I see.']
const VERSE_2 = ["'Twas grace that taught my heart to fear,", 'And grace my fears relieved;']

interface Output {
  placement: Placement
  shown: Snapshot[]
}

/** Records the output windows that are open right now and what each was sent. */
function recorder(): OutputWindows & { opened: Output[] } {
  const opened: Output[] = []
  return {
    opened,
    open(placement) {
      const output: Output = { placement, shown: [] }
      opened.push(output)
      return {
        show: (snapshot) => output.shown.push(snapshot),
        close: () => opened.splice(opened.indexOf(output), 1),
      }
    },
  }
}

/** Control window bounds that sit on display `d`. */
const over = (d: DisplayInfo): Rect => ({ x: d.bounds.x + 36, y: d.bounds.y + 41, width: 1440, height: 900 })

const showing = (output: Output | undefined): string[] =>
  (output?.shown.at(-1)?.layers ?? []).map((l) => {
    if (l.kind === 'slide') return l.lines.join(' / ')
    if (l.kind === 'media') return `media:${l.media.name}`
    if (l.kind === 'lowerThird') return `lowerThird:${l.title} / ${l.subtitle}`
    if (l.kind === 'overlay') return `overlay:${l.overlay.type}`
    return `background:${l.media.type === 'color' ? l.media.value : l.media.ref.type === 'builtin' ? l.media.ref.id : l.media.ref.name}`
  })

function setUp(displays = new FakeDisplays([laptop, projector, tv]), service: Service = amazingGraceService()) {
  const windows = recorder()
  let time = 1_000
  // The control window opens on the laptop. `place` is the OS moving it; `drag` is the operator moving it.
  let controlAt = over(laptop)
  const control = { getBounds: () => controlAt, setBounds: (bounds: Rect) => (controlAt = bounds) }
  const show = runShow(displays, windows, control, service, () => time)
  const place = (bounds: Rect) => (controlAt = bounds)
  const act = (action: unknown) => show.act(action)
  const ok = (...actions: Action[]) => {
    for (const action of actions) expect(act(action)).toEqual({ ok: true })
  }
  const screen = (name: string) => show.view().screens.find((s) => s.name === name)
  const outputOf = (displayId: string | null) => windows.opened.find((o) => o.placement.displayId === displayId)
  const drag = (bounds: Rect) => {
    place(bounds)
    show.controlMoved()
  }
  const controlBounds = () => controlAt
  return { displays, windows, show, act, ok, screen, outputOf, place, drag, controlBounds, tick: (ms: number) => (time += ms) }
}

const addMain: Action = { type: 'add_screen', name: 'Main', target: { type: 'display', displayId: projector.id } }
const addLobby: Action = { type: 'add_screen', name: 'Lobby', target: { type: 'display', displayId: tv.id } }
const addBooth: Action = { type: 'add_screen', name: 'Booth', target: { type: 'window' } }
const cue = (cueIndex: number): Action => ({ type: 'go_to_cue', itemId: 'amazing-grace', cueIndex })

describe('adding screens', () => {
  it('adds a screen on a detected display and one as a window on this Mac (24)', () => {
    const { ok, show } = setUp()
    ok(addMain, addBooth)

    expect(show.view().screens.map((s) => [s.name, s.kind, s.status, s.subtitle, s.port])).toEqual([
      ['Main', 'display', 'ready', 'Ready', 'Projector · 1920×1080'],
      ['Booth', 'window', 'ready', 'Ready', 'Window'],
    ])
  })

  it('suggests a free name for the next screen', () => {
    const { ok, show } = setUp()
    expect(show.view().suggestedName).toBe('Screen 1')
    ok({ type: 'add_screen', name: 'screen 2', target: { type: 'window' } })
    expect(show.view().suggestedName).toBe('Screen 3')
    ok({ type: 'add_screen', name: 'Main', target: { type: 'window' } })
    expect(show.view().suggestedName).toBe('Screen 3')
  })

  it('rejects a name that is taken, whatever its case or spaces, and an empty name (24)', () => {
    const { ok, act, show } = setUp()
    ok(addMain)

    expect(act({ type: 'add_screen', name: ' main ', target: { type: 'window' } })).toEqual({
      ok: false,
      error: 'That name is taken.',
    })
    expect(act({ type: 'add_screen', name: '  ', target: { type: 'window' } })).toEqual({ ok: false, error: 'Name the screen.' })
    expect(show.view().screens).toHaveLength(1)
  })

  it('lists every display but the operator display, marking the ones in use (25, 44)', () => {
    const { ok, show } = setUp()
    ok(addMain)

    expect(show.view().displays).toEqual([
      { id: '2', label: 'Projector', size: '1920×1080', usedBy: 'Main' },
      { id: '3', label: 'Lobby TV', size: '3840×2160', usedBy: null },
    ])
  })

  it('will not put a second screen on a display in use, the operator display or a display not connected (25, 44)', () => {
    const { ok, act, show } = setUp()
    ok(addMain)


    expect(act(onDisplay(projector.id))).toEqual({ ok: false, error: 'Used by Main' })
    expect(act(onDisplay(laptop.id))).toEqual({ ok: false, error: 'That is the operator display.' })
    expect(act(onDisplay('99'))).toEqual({ ok: false, error: 'That display is not connected.' })
    expect(show.view().screens).toHaveLength(1)
  })

  it('will not assign a display another screen uses, nor the operator display, nor to a screen that does not exist (25, 44)', () => {
    const { ok, act } = setUp()
    ok(addMain, addLobby)

    expect(act({ type: 'assign_display', screenId: 'screen-2', displayId: projector.id })).toEqual({ ok: false, error: 'Used by Main' })
    expect(act({ type: 'assign_display', screenId: 'screen-2', displayId: laptop.id })).toEqual({
      ok: false,
      error: 'That is the operator display.',
    })
    expect(act({ type: 'assign_display', screenId: 'nope', displayId: projector.id })).toEqual({ ok: false, error: 'No such screen.' })
    ok({ type: 'assign_display', screenId: 'screen-2', displayId: tv.id })
  })
})

const onDisplay = (displayId: string): Action => ({ type: 'add_screen', name: 'Other', target: { type: 'display', displayId } })

const section = (id: string, ...lines: string[]): Section => ({
  id,
  name: id,
  slides: lines.map((line) => ({ id: `${id}-${line}`, content: { type: 'text', lines: [line] }, edited: false })),
})
const song = (id: string, sections: Section[], arrangement = sections.map((s) => s.id)) => ({
  kind: 'song' as const,
  id,
  title: id,
  linesPerSlide: 1 as const,
  sections,
  arrangement,
  themeId: 'deep',
})
const multi = (): Service => ({
  ...amazingGraceService(),
  items: [
    song('first', [section('a', 'a1', 'a2'), section('b', 'b1')], ['a', 'b', 'a']),
    song('empty', []),
    { ...song('last', [section('c', 'c1')]), background: { type: 'builtin', id: 'aurora' } },
  ],
})
const lines = (view: ReturnType<typeof setUp>['show']) =>
  view.view().screens[0]?.label

function liveWithThree() {
  const t = setUp(new FakeDisplays([laptop, projector, tv, side]))
  t.ok(addMain, addLobby, addBooth, cue(1), { type: 'go_live' })
  return t
}

describe('the action door', () => {
  it('answers an action it does not know instead of changing anything', () => {
    const { act, show } = setUp()
    const before = show.view()

    expect(act(JSON.parse('{"type":"format_disk"}'))).toEqual({ ok: false, error: 'Unknown action.' })
    expect(show.view()).toEqual(before)
  })

  it.each([
    null,
    'go_live',
    { type: 'add_screen', target: { type: 'window' } },
    { type: 'add_screen', name: 'Main' },
    { type: 'add_screen', name: 'Main', target: { type: 'stage', displayId: '2' } },
    { type: 'add_screen', name: 'Main', target: { type: 'display' } },
    { type: 'assign_display', screenId: 'screen-1' },
    { type: 'assign_display', displayId: '2' },
    { type: 'reconnect' },
    { type: 'select_item', itemId: 7 },
    { type: 'go_to_cue', itemId: 'amazing-grace', cueIndex: '1' },
    { type: 'go_to_cue', cueIndex: 1 },
    { type: 'clear_layer', layer: 'everything' },
    { type: 'restore_layer' },
  ])('answers a malformed action instead of changing anything: %j', (malformed) => {
    const { act, ok, show, windows } = setUp()
    ok(addMain, cue(0), { type: 'go_live' })
    const before = show.view()

    expect(act(malformed)).toEqual({ ok: false, error: 'Unknown action.' })
    expect(show.view()).toEqual(before)
    expect(act({ type: 'next' })).toEqual({ ok: true })
    expect(windows.opened).toHaveLength(1)
  })
})

describe('off air', () => {
  it('a cue changes what the cards preview, opens no output, and Next starts at the first cue (26)', () => {
    const { ok, show, windows, screen } = setUp()
    ok(addMain)
    expect(screen('Main')?.label).toBe('Nothing live')

    ok(cue(1))
    expect(screen('Main')?.label).toBe(VERSE_1B.join('\n'))
    expect(show.view().onAir).toBe(false)
    expect(windows.opened).toEqual([])
  })

  it('Next with nothing live goes to the first cue of the selected item, Prev has nowhere to go (31)', () => {
    const { ok, act, show } = setUp()

    expect(act({ type: 'prev' })).toEqual({ ok: false, error: 'Start of service' })
    ok({ type: 'next' })
    expect(show.view().live).toEqual({ itemId: 'amazing-grace', cueIndex: 0 })
  })
})

describe('Go Live and End show', () => {
  it('cannot go live without a screen (55)', () => {
    const { act, show, windows } = setUp()

    expect(act({ type: 'go_live' })).toEqual({ ok: false, error: 'Add a screen first' })
    expect(show.view().onAir).toBe(false)
    expect(windows.opened).toEqual([])
  })

  it('opens one output per screen, covering its display or as a window, showing the current content (27)', () => {
    const { ok, show, windows, outputOf } = setUp()
    ok(addMain, addLobby, addBooth, cue(1), { type: 'go_live' })

    expect(show.view().onAir).toBe(true)
    expect(windows.opened.map((o) => o.placement)).toEqual([
      { screenId: 'screen-1', displayId: '2', bounds: projector.bounds, covers: true },
      { screenId: 'screen-2', displayId: '3', bounds: tv.bounds, covers: true },
      { screenId: 'screen-3', displayId: null, bounds: { x: 276, y: 221, width: 960, height: 540 }, covers: false },
    ])
    for (const output of windows.opened) expect(showing(output)).toEqual(['background:aurora', VERSE_1B.join(' / ')])
    expect(show.view().screens.map((s) => [s.status, s.subtitle])).toEqual([
      ['live', 'Live'],
      ['live', 'Live'],
      ['live', 'Live'],
    ])
    expect(outputOf('2')?.shown).toHaveLength(1)
  })

  it('a second Go Live opens nothing extra (27)', () => {
    const { ok, windows } = setUp()
    ok(addMain, { type: 'go_live' })
    const before = [...windows.opened]

    ok({ type: 'go_live' })
    expect(windows.opened).toEqual(before)
    expect(windows.opened[0]).toBe(before[0])
  })

  it('centres a window screen on the operator display, wherever it is listed', () => {
    const { ok, windows } = setUp(new FakeDisplays([projector, laptop]))
    ok(addBooth, { type: 'go_live' })

    expect(windows.opened.map((o) => o.placement.bounds)).toEqual([{ x: 276, y: 221, width: 960, height: 540 }])
  })

  it('places a window screen at the origin when no operator display is reported', () => {
    const { ok, windows } = setUp(new FakeDisplays([]))
    ok(addBooth, { type: 'go_live' })

    expect(windows.opened.map((o) => o.placement.bounds)).toEqual([{ x: 0, y: 0, width: 960, height: 540 }])
  })

  it('End show closes every output and keeps the layers and the live cue (28)', () => {
    const { ok, show, windows } = setUp()
    ok(addMain, addBooth, cue(2), { type: 'go_live' })
    const layers = show.view().layers

    ok({ type: 'end_show' })
    expect(windows.opened).toEqual([])
    expect(show.view().onAir).toBe(false)
    expect(show.view().live).toEqual({ itemId: 'amazing-grace', cueIndex: 2 })
    expect(show.view().layers).toEqual(layers)
    expect(show.view().screens.map((s) => s.status)).toEqual(['ready', 'ready'])
  })

  it('adding a screen while live opens its output at once', () => {
    const { ok, windows } = setUp()
    ok(addMain, { type: 'go_live' }, addLobby)

    expect(windows.opened.map((o) => o.placement.displayId)).toEqual(['2', '3'])
  })
})

describe('cues', () => {
  it('a cue sets the Slide layer and, entering the item, its Background; nothing else (30)', () => {
    const { ok, show } = setUp()
    ok(cue(2))

    expect(show.view().layers.map((l) => [l.name, l.detail, l.empty])).toEqual([
      ['Overlay', 'Clock, bug, countdown', true],
      ['Lower third', 'Names, credits', true],
      ['Amazing Grace', 'Verse 2 · slide 3 of 8', false],
      ['Aurora', 'Built-in · procedural', false],
    ])
  })

  it('shows empty Slide and Background pucks before any cue', () => {
    const { show } = setUp()

    expect(show.view().layers.map((l) => [l.key, l.name, l.detail, l.empty, l.thumb])).toEqual([
      ['F4', 'Overlay', 'Clock, bug, countdown', true, null],
      ['F3', 'Lower third', 'Names, credits', true, null],
      ['F2', 'Slide', 'Lyrics and text', true, null],
      ['F1', 'Background', 'Stills and loops', true, null],
    ])
  })

  it('Next and Prev step through the arrangement and the outputs follow (31)', () => {
    const { ok, show, outputOf } = setUp()
    ok(addMain, { type: 'go_live' }, cue(1), { type: 'next' })
    expect(showing(outputOf('2'))).toEqual(['background:aurora', VERSE_2.join(' / ')])

    ok({ type: 'prev' }, { type: 'prev' })
    expect(show.view().live).toEqual({ itemId: 'amazing-grace', cueIndex: 0 })
    expect(showing(outputOf('2'))).toEqual(['background:aurora', VERSE_1.join(' / ')])
  })

  it('at the end of the service Next changes nothing and says so (31)', () => {
    const { ok, act, show } = setUp()
    ok(cue(7))
    const before = show.view()

    expect(act({ type: 'next' })).toEqual({ ok: false, error: 'End of service' })
    expect(show.view()).toEqual(before)
    expect(before.next).toBeNull()
  })

  it('the Next card shows what Next would send', () => {
    const { ok, show } = setUp()
    ok(cue(1))

    expect(show.view().next).toMatchObject({ cueIndex: 2, section: 'Verse 2', lines: VERSE_2 })
  })

  it('rejects a cue that does not exist', () => {
    const { act } = setUp()

    expect(act({ type: 'go_to_cue', itemId: 'amazing-grace', cueIndex: 8 })).toEqual({ ok: false, error: 'No such cue.' })
    expect(act({ type: 'go_to_cue', itemId: 'nope', cueIndex: 0 })).toEqual({ ok: false, error: 'No such cue.' })
  })

  it('numbers the cues and labels them with their section', () => {
    const { show } = setUp()
    const cues = show.view().items[0]?.cues ?? []

    expect(cues.map((c) => `${c.number} ${c.section}`)).toEqual([
      '01 Verse 1', '02 Verse 1', '03 Verse 2', '04 Verse 2', '05 Verse 3', '06 Verse 3', '07 Verse 4', '08 Verse 4',
    ])
    expect(cues[1]?.lines).toEqual(VERSE_1B)
    expect(cues[1]?.thumb.layers).toEqual([
      { kind: 'background', media: { type: 'media', ref: { type: 'builtin', id: 'aurora' } }, dim: 0, opacity: 1 },
      { kind: 'slide', lines: VERSE_1B, opacity: 1, style: BUILT_IN_STYLE },
    ])
  })
})

describe('cues across items (31)', () => {
  it('follows the arrangement, repeats included, then skips items with no cues', () => {
    const { ok, show } = setUp(undefined, multi())
    ok(addMain, { type: 'next' })
    const seen = [lines(show)]
    for (let i = 0; i < 5; i++) {
      ok({ type: 'next' })
      seen.push(lines(show))
    }

    expect(seen).toEqual(['a1', 'a2', 'b1', 'a1', 'a2', 'c1'])
    expect(show.view().live).toEqual({ itemId: 'last', cueIndex: 0 })
    expect(show.view().layers.find((l) => l.kind === 'slide')).toMatchObject({ name: 'last', detail: 'c · slide 1 of 1' })
  })

  it('Prev from the first cue of an item goes to the last cue of the previous item with cues', () => {
    const { ok, show } = setUp(undefined, multi())
    ok(addMain, { type: 'go_to_cue', itemId: 'last', cueIndex: 0 }, { type: 'prev' })

    expect(show.view().live).toEqual({ itemId: 'first', cueIndex: 4 })
    expect(lines(show)).toBe('a2')
  })

  it('selecting an item does not change the screen, and Next then starts at that item only when nothing is live', () => {
    const { ok, act, show } = setUp(undefined, multi())
    ok(addMain, { type: 'select_item', itemId: 'empty' })
    expect(show.view().selectedItemId).toBe('empty')
    expect(lines(show)).toBe('Nothing live')

    ok({ type: 'next' })
    expect(show.view().live).toEqual({ itemId: 'last', cueIndex: 0 })
    expect(act({ type: 'select_item', itemId: 'nope' })).toEqual({ ok: false, error: 'No such item.' })
  })

  it('the Next card shows a cue of the next item with that item\'s background', () => {
    const { ok, show } = setUp(undefined, multi())
    ok({ type: 'go_to_cue', itemId: 'first', cueIndex: 4 })

    expect(show.view().next).toMatchObject({ itemId: 'last', cueIndex: 0, section: 'c', lines: ['c1'] })
    expect(show.view().next?.thumb.layers.map((l) => l.kind)).toEqual(['background', 'slide'])
  })

  it('skips an arrangement entry whose section no longer exists', () => {
    const service = { ...amazingGraceService(), items: [song('gap', [section('a', 'a1')], ['missing', 'a'])] }
    const { show } = setUp(undefined, service)

    expect(show.view().items[0]?.cues.map((c) => `${c.number} ${c.section}`)).toEqual(['01 a'])
  })

  it("a song with no background of its own and no service default plays the theme's Aurora (A2 §3)", () => {
    const { ok, show } = setUp(undefined, multi())
    expect(show.view().layers.find((l) => l.kind === 'background')?.empty).toBe(true)

    ok({ type: 'go_to_cue', itemId: 'first', cueIndex: 0 })
    expect(show.view().layers.find((l) => l.kind === 'background')).toMatchObject({ empty: false, name: 'Aurora' })
    expect(show.view().items[0]?.cues[0]?.thumb.layers.map((l) => l.kind)).toEqual(['background', 'slide'])
  })

  it('an empty service has no cues and Next has nowhere to go', () => {
    const { act, show } = setUp(undefined, { ...amazingGraceService(), items: [] })

    expect(show.view().items).toEqual([])
    expect(show.view().next).toBeNull()
    expect(act({ type: 'next' })).toEqual({ ok: false, error: 'End of service' })
  })
})

describe('clear', () => {
  it('clearing the Slide hides it on every output and restoring brings it back (33)', () => {
    const { ok, show, windows } = setUp()
    ok(addMain, addLobby, cue(1), { type: 'go_live' }, { type: 'clear_layer', layer: 'slide' })

    for (const output of windows.opened) expect(showing(output)).toEqual(['background:aurora'])
    expect(show.view().layers.find((l) => l.kind === 'slide')).toMatchObject({ cleared: true, detail: 'Cleared' })
    expect(show.view().screens[0]?.label).toBe('Background only')

    ok({ type: 'restore_layer', layer: 'slide' })
    for (const output of windows.opened) expect(showing(output)).toEqual(['background:aurora', VERSE_1B.join(' / ')])
  })

  it('clearing the Background leaves the Slide (33)', () => {
    const { ok, windows, show } = setUp()
    ok(addMain, cue(1), { type: 'go_live' }, { type: 'clear_layer', layer: 'background' })

    expect(showing(windows.opened[0])).toEqual([VERSE_1B.join(' / ')])
    expect(show.view().layers.find((l) => l.kind === 'background')).toMatchObject({ name: 'Aurora', detail: 'Cleared' })
  })

  it('Clear all clears every layer and closes no output (33)', () => {
    const { ok, show, windows } = setUp()
    ok(addMain, cue(1), { type: 'go_live' }, { type: 'clear_all' })

    expect(showing(windows.opened[0])).toEqual([])
    expect(show.view().layers.every((l) => l.cleared)).toBe(true)
    expect(show.view().screens[0]?.label).toBe('Nothing live')
  })

  it('a cue un-clears the Slide; the Background stays cleared within the same item (34)', () => {
    const { ok, windows } = setUp()
    ok(addMain, cue(1), { type: 'go_live' }, { type: 'clear_all' }, cue(2))

    expect(showing(windows.opened[0])).toEqual([VERSE_2.join(' / ')])
  })
})

describe('a display that goes away mid-show', () => {
  it('closes only that output; the card, banner and chip say it is lost (39)', () => {
    const { displays, windows, show, screen, outputOf, tick } = liveWithThree()
    const main = outputOf('2')
    const booth = outputOf(null)
    tick(5_000)

    displays.unplug(tv.id)

    expect(windows.opened.map((o) => o.placement.displayId)).toEqual(['2', null])
    expect(outputOf('2')).toBe(main)
    expect(outputOf(null)).toBe(booth)
    expect(main?.shown).toHaveLength(1)
    expect(screen('Lobby')).toMatchObject({ status: 'lost', subtitle: 'Display unplugged', port: 'Lost', lastSeenAt: 6_000 })
    expect(show.view().lostChip).toBe('1 screen lost')
    expect(show.view().banner).toEqual({
      screenId: 'screen-2',
      title: 'Lobby lost its display.',
      detail: 'Main and Booth are still live. Nothing else changed.',
    })
  })

  it('names three screens that come back together', () => {
    const { ok, displays, show } = liveWithThree()
    ok({ type: 'add_screen', name: 'Side', target: { type: 'display', displayId: side.id } })
    displays.unplug(projector.id)
    displays.unplug(tv.id)
    displays.unplug(side.id)

    displays.plug(projector, tv, side)

    expect(show.view().notice?.text).toBe('Main, Lobby and Side are back.')
  })

  it('names everyone still live, however many (39)', () => {
    const { ok, displays, show } = liveWithThree()
    ok({ type: 'add_screen', name: 'Side', target: { type: 'display', displayId: side.id } })

    displays.unplug(tv.id)

    expect(show.view().banner?.detail).toBe('Main, Booth and Side are still live. Nothing else changed.')
  })

  it('with nobody else live, says only that nothing else changed (39)', () => {
    const { ok, displays, show } = setUp()
    ok(addMain, { type: 'go_live' })

    displays.unplug(projector.id)

    expect(show.view().banner?.detail).toBe('Nothing else changed.')
  })

  it('keeps the time it was lost through later display changes', () => {
    const { displays, screen, tick } = liveWithThree()
    displays.unplug(tv.id)
    tick(1_000)
    displays.unplug(side.id)

    expect(screen('Lobby')?.lastSeenAt).toBe(1_000)
  })

  it('Next, Prev and Clear keep working for the others, and the lost card keeps following (40)', () => {
    const { displays, ok, outputOf, screen } = liveWithThree()
    displays.unplug(tv.id)

    ok({ type: 'next' })
    expect(showing(outputOf('2'))).toEqual(['background:aurora', VERSE_2.join(' / ')])
    expect(screen('Lobby')?.label).toBe(VERSE_2.join('\n'))
    ok({ type: 'clear_layer', layer: 'slide' })
    expect(showing(outputOf(null))).toEqual(['background:aurora'])
  })

  it('comes back on the same display with the current content, and says so (41)', () => {
    const { displays, ok, show, windows, outputOf } = liveWithThree()
    displays.unplug(tv.id)
    ok({ type: 'next' })

    displays.plug(tv)

    expect(windows.opened).toHaveLength(3)
    expect(outputOf('3')?.placement).toEqual({ screenId: 'screen-2', displayId: '3', bounds: tv.bounds, covers: true })
    expect(showing(outputOf('3'))).toEqual(['background:aurora', VERSE_2.join(' / ')])
    expect(show.view().banner).toBeNull()
    expect(show.view().lostChip).toBeNull()
    expect(show.view().notice).toEqual({ id: 1, text: 'Lobby is back.' })
  })

  it('names every screen that comes back in one toast, and each return is a new toast', () => {
    const { displays, show } = liveWithThree()
    displays.unplug(tv.id)
    displays.unplug(projector.id)

    displays.plug(projector, tv)
    expect(show.view().notice).toEqual({ id: 1, text: 'Main and Lobby are back.' })


    displays.unplug(tv.id)
    displays.plug(tv)
    expect(show.view().notice).toEqual({ id: 2, text: 'Lobby is back.' })
  })

  it('matches only a unique free display by name and native dimensions (41, 42, 44)', () => {
    const { displays, windows, screen } = liveWithThree()
    displays.unplug(tv.id)

    displays.plug({ ...tv, id: '6', scaleFactor: 2 })
    expect(windows.opened.map((o) => o.placement.displayId)).toEqual(['2', null])
    expect(screen('Lobby')?.status).toBe('lost')
    displays.plug({ ...tv, id: '7' })
    expect(screen('Lobby')?.status).toBe('live')
    expect(windows.opened.map(o => o.placement.displayId)).toContain('7')
  })

  it('Reconnect with no display says it still cannot find it; once back, Reconnect is quiet (42)', () => {
    const { displays, act, ok } = liveWithThree()
    displays.unplug(tv.id)

    expect(act({ type: 'reconnect', screenId: 'screen-2' })).toEqual({ ok: false, error: "Still can't find Lobby's display." })
    displays.plug(tv)
    ok({ type: 'reconnect', screenId: 'screen-2' })
    expect(act({ type: 'reconnect', screenId: 'nope' })).toEqual({ ok: false, error: 'No such screen.' })
  })

  it('Pick another display rebinds the screen and opens its output there at once (43)', () => {
    const { displays, ok, show, outputOf, screen } = liveWithThree()
    displays.unplug(tv.id)

    ok({ type: 'assign_display', screenId: 'screen-2', displayId: side.id })

    expect(outputOf('4')?.placement).toEqual({ screenId: 'screen-2', displayId: '4', bounds: side.bounds, covers: true })
    expect(showing(outputOf('4'))).toEqual(['background:aurora', VERSE_1B.join(' / ')])
    expect(screen('Lobby')).toMatchObject({ status: 'live', port: 'Side TV · 1920×1080', lastSeenAt: null })
    expect(show.view().banner).toBeNull()
    expect(show.view().notice).toBeNull()
  })

  it('picking a display for one lost screen keeps when the others were lost (43)', () => {
    const { displays, ok, screen, tick } = liveWithThree()
    displays.unplug(tv.id)
    displays.unplug(projector.id)
    tick(1_000)

    ok({ type: 'assign_display', screenId: 'screen-2', displayId: side.id })

    expect(screen('Main')?.lastSeenAt).toBe(1_000)
    expect(screen('Lobby')?.lastSeenAt).toBeNull()
  })

  it('moves a live output to the picked display at once, even a mirrored one with the same bounds (43)', () => {
    const mirror: DisplayInfo = { id: '9', label: 'Mirror', bounds: tv.bounds }
    const { ok, outputOf } = setUp(new FakeDisplays([laptop, projector, tv, mirror]))
    ok(addLobby, { type: 'go_live' })

    ok({ type: 'assign_display', screenId: 'screen-1', displayId: mirror.id })

    expect(outputOf('3')).toBeUndefined()
    expect(outputOf('9')?.placement).toEqual({ screenId: 'screen-1', displayId: '9', bounds: tv.bounds, covers: true })
  })

  it('counts several lost screens in the banner (46)', () => {
    const { ok, displays, show } = liveWithThree()
    ok({ type: 'add_screen', name: 'Side', target: { type: 'display', displayId: side.id } })

    displays.unplug(tv.id)
    displays.unplug(side.id)
    displays.unplug(projector.id)

    expect(show.view().lostChip).toBe('3 screens lost')
    expect(show.view().banner).toEqual({
      screenId: 'screen-1',
      title: '3 screens lost.',
      detail: 'Booth is still live. Nothing else changed.',
    })
  })

  it('a window screen is never lost, whatever happens to the displays (47)', () => {
    const { displays, screen, outputOf } = liveWithThree()

    displays.unplug(projector.id)
    displays.unplug(tv.id)
    displays.unplug(laptop.id)

    expect(screen('Booth')?.status).toBe('live')
    expect(outputOf(null)).toBeDefined()
  })

  it('a display unplugged off air marks its screen lost; no output opens', () => {
    const { ok, displays, show, windows } = setUp()
    ok(addMain)

    displays.unplug(projector.id)

    expect(show.view().banner).toEqual({ screenId: 'screen-1', title: 'Main lost its display.', detail: 'Nothing else changed.' })
    expect(windows.opened).toEqual([])
  })

  it('follows its display when the display changes resolution, and keeps the others', () => {
    const { displays, outputOf } = liveWithThree()
    const lobby = outputOf('3')
    const bounds = { x: 1512, y: 0, width: 1280, height: 720 }

    displays.resize(projector.id, bounds)

    expect(outputOf('2')?.placement.bounds).toEqual(bounds)
    expect(showing(outputOf('2'))).toEqual(['background:aurora', VERSE_1B.join(' / ')])
    expect(outputOf('3')).toBe(lobby)
  })

  it('closes every output and ignores display changes after it stops', () => {
    const { displays, windows, show } = liveWithThree()
    let changes = 0
    show.onChange(() => changes++)

    show.stop()
    displays.unplug(tv.id)

    expect(windows.opened).toEqual([])
    expect(changes).toBe(0)
  })

  it('tells listeners about display changes until they unsubscribe', () => {
    const { displays, show } = liveWithThree()
    let changes = 0
    const off = show.onChange(() => changes++)

    displays.unplug(tv.id)
    off()
    displays.plug(tv)

    expect(changes).toBe(1)
  })
})

describe('the operator display is the one the control window is on', () => {
  it('a drag onto a live output\'s display snaps the window back; the output keeps running, with a toast each time', () => {
    const { drag, controlBounds, show, screen, outputOf } = liveWithThree()
    const main = outputOf('2')
    let changes = 0
    show.onChange(() => changes++)

    drag(over(projector))
    expect(controlBounds()).toEqual(over(laptop))
    expect(show.view().notice).toEqual({ id: 1, text: 'Main is live on that display.' })
    expect(changes).toBe(1)

    drag(over(projector))
    expect(controlBounds()).toEqual(over(laptop))
    expect(show.view().notice).toEqual({ id: 2, text: 'Main is live on that display.' })
    expect(screen('Main')?.status).toBe('live')
    expect(outputOf('2')).toBe(main)
    expect(main?.shown).toHaveLength(1)
  })

  it('a drag onto a free display makes it the operator display and the place to snap back to', () => {
    const { drag, controlBounds, show, outputOf } = liveWithThree()
    const booth = outputOf(null)

    drag(over(side))
    expect(controlBounds()).toEqual(over(side))
    expect(show.view().displays.map((d) => d.id)).toEqual(['1', '2', '3'])
    expect(show.view().notice).toBeNull()
    expect(outputOf(null)).toBe(booth)

    drag(over(tv))
    expect(controlBounds()).toEqual(over(side))
  })

  it('off air, a drag onto a screen\'s display is allowed and that screen goes lost (44)', () => {
    const { ok, drag, controlBounds, screen } = setUp()
    ok(addMain)

    drag(over(projector))

    expect(controlBounds()).toEqual(over(projector))
    expect(screen('Main')?.status).toBe('lost')
  })

  it('when the operator display goes away, the OS moves the window onto a live display and that output goes lost (44)', () => {
    const { displays, place, show, controlBounds, screen, outputOf, windows } = liveWithThree()

    displays.unplug(laptop.id)
    place(over(projector))
    show.controlMoved()

    expect(controlBounds()).toEqual(over(projector))
    expect(screen('Main')?.status).toBe('lost')
    expect(outputOf('2')).toBeUndefined()
    expect(windows.opened.map((o) => o.placement.displayId)).toEqual(['3', null])
  })

  it('a display change finds the window wherever the OS put it, with no move event', () => {
    const { displays, place, screen } = liveWithThree()

    place(over(projector))
    displays.unplug(laptop.id)

    expect(screen('Main')?.status).toBe('lost')
  })
})

it('a missing projector stays off the operator display and never chooses between two matches (42–45)', () => {
  const { show, ok } = setUp()
  ok(addMain, addBooth)
  const displays = new FakeDisplays([laptop])
  const windows = recorder()
  const control = { getBounds: () => over(laptop), setBounds: () => undefined }
  const restored = runShow(displays, windows, control, amazingGraceService(), Date.now, {}, show.state().screens)
  restored.act({ type: 'go_live' })
  expect(restored.view().screens[0]?.subtitle).toBe('Display not found')
  displays.plug({ ...projector, id: '5' }, { ...projector, id: '6' })
  expect(windows.opened.map(w => w.placement.displayId)).toEqual([null])
  restored.act({ type: 'assign_display', screenId: 'screen-1', displayId: '5' })
  expect(windows.opened.map(w => w.placement.displayId)).toContain('5')
})

it('Stage follows the current and next lyrics without the background (38)', () => {
  const { ok, outputOf, screen } = setUp()
  ok(addMain, { type: 'add_screen', layout: 'stage', name: 'Stage', target: { type: 'window' } }, cue(0), { type: 'go_live' })
  expect(showing(outputOf(null))).toEqual([VERSE_1.join(' / ')])
  expect(screen('Stage')?.snapshot.stage).toMatchObject({ current: VERSE_1, next: VERSE_1B })
  expect(outputOf(null)?.shown.at(-1)?.stage).toEqual(screen('Stage')?.snapshot.stage)
  ok(cue(7))
  expect(outputOf(null)?.shown.at(-1)?.stage?.next).toEqual(['End of service'])
})

it('Fade carries the chosen duration to every output and Cut removes it (35)', () => {
  const { ok, act, outputOf } = setUp()
  ok(addMain, { type: 'go_live' }, { type: 'set_transition', kind: 'fade' }, cue(0))
  expect(outputOf('2')?.shown.at(-1)?.transition).toEqual({ kind: 'fade', seconds: 0.4 })
  expect(act({ type: 'set_transition', kind: 'fade', seconds: 2.1 }).ok).toBe(false)
  ok({ type: 'set_transition', kind: 'fade', seconds: 1 }, cue(1))
  expect(outputOf('2')?.shown.at(-1)?.transition).toEqual({ kind: 'fade', seconds: 1 })
  ok({ type: 'set_transition', kind: 'cut' })
  expect(outputOf('2')?.shown.at(-1)?.transition).toEqual({ kind: 'cut' })
})

it('a half-complete fade blends the two slides and leaves an unchanged background alone (35)', async () => {
  const { blend } = await import('../shared/transition')
  const { ok, tick, outputOf } = setUp()
  ok(addMain, { type: 'set_transition', kind: 'fade' }, { type: 'go_live' }, cue(0))
  tick(500)
  ok(cue(1))
  const frames = outputOf('2')?.shown
  const old = frames?.at(-2)
  const next = frames?.at(-1)
  if (!old || !next) throw new Error('Expected two cues')
  expect(blend(old, next, next.at + 200).layers.map(l => l.opacity)).toEqual([1, 0.5, 0.5])
  expect(blend(old, next, next.at + 400)).toEqual(next)
})

it('assigns a lost screen to a window and changes layout without moving the cue (38, 43)', () => {
  const { ok, displays, outputOf, screen } = setUp()
  ok(addMain, cue(1), { type: 'go_live' })
  displays.unplug(projector.id)
  ok({ type: 'assign_display', screenId: 'screen-1', displayId: null },
    { type: 'set_screen_layout', screenId: 'screen-1', layout: 'stage' })
  expect(outputOf(null)?.shown.at(-1)?.stage?.current).toEqual(VERSE_1B)
  expect(screen('Main')?.layout).toBe('stage')
  ok({ type: 'set_screen_layout', screenId: 'screen-1', layout: 'full' })
  expect(showing(outputOf(null))).toEqual(['background:aurora', VERSE_1B.join(' / ')])
})

it('Undo restores cleared layers, and never brings an earlier cue back (33, 13.9)', () => {
  const { ok, outputOf } = setUp()
  ok(addMain, cue(0), { type: 'go_live' }, { type: 'clear_all' }, { type: 'undo' })
  expect(showing(outputOf('2'))).toEqual(['background:aurora', VERSE_1.join(' / ')])
  ok({ type: 'redo' })
  expect(showing(outputOf('2'))).toEqual([])
  ok(cue(1), { type: 'undo' })
  expect(showing(outputOf('2'))).toEqual(['background:aurora', VERSE_1B.join(' / ')])
})

it('Go Live starts the selected fade now and clearing mid-fade never flashes a full-strength cue', async () => {
  const { transitionFrame } = await import('../shared/transition')
  const { ok, tick, outputOf } = setUp()
  ok(addMain, cue(0), { type: 'set_transition', kind: 'fade' })
  tick(1000)
  ok({ type: 'go_live' })
  const first = outputOf('2')?.shown.at(-1)
  if (!first) throw new Error('Expected a live picture')
  expect(first.at).toBe(2000)
  const frame = transitionFrame()
  frame(first, first.at + 500)
  tick(1000)
  ok(cue(1))
  const second = outputOf('2')?.shown.at(-1)
  if (!second) throw new Error('Expected the next cue')
  const before = frame(second, second.at + 100)
  expect(before.layers.map(l => l.opacity)).toEqual([1, 0.75, 0.25])
  tick(100)
  ok({ type: 'clear_all' })
  const cleared = outputOf('2')?.shown.at(-1)
  if (!cleared) throw new Error('Expected clear')
  expect(frame(cleared, cleared.at).layers).toEqual(before.layers)
  expect(frame(cleared, cleared.at + 400).layers).toEqual([])
})

it('undoes screen setup off air without shutting down live outputs (13.9)', () => {
  const { ok, act, screen, outputOf } = setUp()
  ok(addMain, { type: 'undo' })
  expect(screen('Main')).toBeUndefined()
  ok({ type: 'redo' }, { type: 'go_live' })
  expect(act({ type: 'undo' }).ok).toBe(false)
  expect(act({ type: 'remove_screen', screenId: 'screen-1' }).ok).toBe(false)
  expect(outputOf('2')).toBeDefined()
  ok({ type: 'end_show' })
  expect(act({ type: 'remove_screen', screenId: 'screen-1' }).ok).toBe(true)
  expect(screen('Main')).toBeUndefined()
  ok({ type: 'undo' })
  expect(screen('Main')?.status).toBe('ready')
})
