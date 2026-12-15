import { describe, expect, it } from 'vitest'
import type { Action, DisplayInfo, Snapshot, SnapshotLayer } from '../shared/model'
import { clockFace, overlayText } from '../shared/overlay'
import { blend } from '../shared/transition'
import { FakeDisplays } from './fake-displays'
import { runShow, type Placement } from './outputs'
import { emptyService } from './songs'

const laptop: DisplayInfo = { id: '1', label: 'Built-in', bounds: { x: 0, y: 0, width: 1512, height: 982 } }
const projector: DisplayInfo = { id: '2', label: 'Projector', bounds: { x: 1512, y: 0, width: 1920, height: 1080 } }
const monitor: DisplayInfo = { id: '3', label: 'Stage monitor', bounds: { x: 3432, y: 0, width: 1920, height: 1080 } }

const at = (h: number, m: number) => new Date(2026, 11, 20, h, m).getTime()

/** 9:00 on a Sunday morning, local time. */
const NINE = new Date(2026, 11, 20, 9, 0, 0).getTime()

/** Live on Main (Full, the projector) and Stage (Stage layout, the monitor), with what each output last drew. */
function setUp() {
  let time = NINE
  const outputs = new Map<string, Snapshot>()
  const windows = {
    open: (placement: Placement) => ({
      show: (s: Snapshot) => outputs.set(String(placement.displayId), s),
      close: () => outputs.delete(String(placement.displayId)),
    }),
  }
  const control = { getBounds: () => ({ x: 10, y: 10, width: 1440, height: 900 }), setBounds: () => undefined }
  const show = runShow(new FakeDisplays([laptop, projector, monitor]), windows, control, emptyService(), () => time)
  const ok = (...actions: Action[]) => {
    for (const action of actions) expect(show.act(action)).toEqual({ ok: true })
  }
  ok(
    { type: 'add_screen', name: 'Main', target: { type: 'display', displayId: '2' } },
    { type: 'add_screen', name: 'Stage', layout: 'stage', target: { type: 'display', displayId: '3' } },
    { type: 'go_live' },
  )
  const layer = <K extends SnapshotLayer['kind']>(screen: 'main' | 'stage', kind: K) =>
    outputs.get(screen === 'main' ? '2' : '3')?.layers.find((l): l is Extract<SnapshotLayer, { kind: K }> => l.kind === kind)
  const puck = (kind: 'lowerThird' | 'overlay') => {
    const view = show.view().layers.find(l => l.kind === kind)
    return [view?.name, view?.detail, view?.empty]
  }
  return { show, ok, layer, puck, wait: (ms: number) => (time += ms), now: () => time }
}

const lowerThird = (title: string, subtitle: string): Action =>
  ({ type: 'set_layer_content', layer: 'lowerThird', content: { title, subtitle } })
const start = (itemId: string): Action => ({ type: 'set_layer_content', layer: 'overlay', content: { type: 'countdown', itemId } })

describe('lower third (13.7)', () => {
  it('Show puts the title and subtitle on Full screens, never on Stage, and F3 clears and restores it', () => {
    const { ok, layer, puck } = setUp()
    expect(puck('lowerThird')).toEqual(['Lower third', 'Names, credits', true])

    ok(lowerThird('  Pastor Ana Lee ', ' Lead pastor '))
    expect(layer('main', 'lowerThird')).toMatchObject({ title: 'Pastor Ana Lee', subtitle: 'Lead pastor', opacity: 1 })
    expect(layer('stage', 'lowerThird')).toBeUndefined()
    expect(puck('lowerThird')).toEqual(['Pastor Ana Lee', 'Lead pastor', false])

    ok({ type: 'clear_layer', layer: 'lowerThird' })
    expect(layer('main', 'lowerThird')).toBeUndefined()
    expect(puck('lowerThird')).toEqual(['Pastor Ana Lee', 'Cleared', false])
    ok({ type: 'restore_layer', layer: 'lowerThird' })
    expect(layer('main', 'lowerThird')).toMatchObject({ title: 'Pastor Ana Lee' })
  })

  it('a title alone or a subtitle alone is enough; nothing at all is refused', () => {
    const { ok, show, layer, puck } = setUp()
    ok(lowerThird('', 'Welcome team'))
    expect(puck('lowerThird')).toEqual(['Welcome team', 'Lower third', false])
    ok(lowerThird('Sam', ''))
    expect(layer('main', 'lowerThird')).toMatchObject({ title: 'Sam', subtitle: '' })
    expect(show.act(lowerThird(' ', ' '))).toEqual({ ok: false, error: 'Add a title.' })
    expect(layer('main', 'lowerThird')).toMatchObject({ title: 'Sam' })
  })

  it('showing new words on a cleared lower third brings it back', () => {
    const { ok, layer } = setUp()
    ok(lowerThird('Sam', ''), { type: 'clear_layer', layer: 'lowerThird' }, lowerThird('Jo', 'Worship'))
    expect(layer('main', 'lowerThird')).toMatchObject({ title: 'Jo', subtitle: 'Worship' })
  })
})

describe('countdown overlay', () => {
  it("Start in a Countdown item's card counts down on every screen that carries Overlay, Stage included (37)", () => {
    const { ok, show, layer, puck, wait, now } = setUp()
    ok({ type: 'add_countdown', title: 'Service starts', seconds: 300 })
    const itemId = String(show.view().selectedItemId)
    ok(start(itemId))

    const main = layer('main', 'overlay')
    expect(main?.overlay).toEqual({ type: 'countdown', endsAt: NINE + 300_000, title: 'Service starts' })
    expect(layer('stage', 'overlay')?.overlay).toEqual(main?.overlay)
    expect(puck('overlay')).toEqual(['Service starts', 'Countdown', false])
    wait(1_000)
    expect(main && overlayText(main.overlay, now())).toBe('4:59')
    wait(299_500)
    expect(main && overlayText(main.overlay, now())).toBe('0:00')
  })

  it('a countdown to a time of day ends at that time today, and is refused once that time has passed', () => {
    const { ok, show, layer } = setUp()
    ok({ type: 'add_countdown', title: 'Doors', until: '09:30' })
    const doors = String(show.view().selectedItemId)
    ok({ type: 'add_countdown', title: 'Early', until: '08:45' })
    const early = String(show.view().selectedItemId)

    ok(start(doors))
    expect(layer('main', 'overlay')?.overlay).toMatchObject({ endsAt: new Date(2026, 11, 20, 9, 30).getTime() })
    expect(show.act(start(early))).toEqual({ ok: false, error: 'Early ends at a time that has passed.' })
    expect(show.act(start('nope'))).toEqual({ ok: false, error: 'Choose a countdown.' })
  })

  it('only a Countdown item can be started', () => {
    const { ok, show } = setUp()
    ok({ type: 'add_text_item', title: 'Welcome', text: 'Hello' })
    expect(show.act(start(String(show.view().selectedItemId)))).toEqual({ ok: false, error: 'Choose a countdown.' })
  })

  it('deleting the countdown item takes its overlay off the screens', () => {
    const { ok, show, layer, puck } = setUp()
    ok({ type: 'add_countdown', title: 'Soon', seconds: 60 })
    const itemId = String(show.view().selectedItemId)
    ok(start(itemId), { type: 'delete_item', itemId })
    expect(layer('main', 'overlay')).toBeUndefined()
    expect(puck('overlay')).toEqual(['Overlay', 'Clock, bug, countdown', true])
    ok({ type: 'add_countdown', title: 'Later', seconds: 600 })
    expect(show.view().selectedItemId).toBe(itemId)
    expect(layer('main', 'overlay')).toBeUndefined()
  })
})

describe('clock and message overlays (13.7)', () => {
  it('a clock reads 12 or 24 hour time on every screen that carries Overlay', () => {
    const { ok, layer, puck, now } = setUp()
    ok({ type: 'set_layer_content', layer: 'overlay', content: { type: 'clock', hour24: true } })
    expect(layer('stage', 'overlay')?.overlay).toEqual({ type: 'clock', hour24: true })
    expect(puck('overlay')).toEqual(['Clock', '24 hour', false])
    const overlay = layer('main', 'overlay')?.overlay
    expect(overlay && overlayText(overlay, now())).toBe('09:00')
    ok({ type: 'set_layer_content', layer: 'overlay', content: { type: 'clock', hour24: false } })
    expect(puck('overlay')).toEqual(['Clock', '12 hour', false])
  })

  it('a message is one line, as a top right chip or a bottom banner; an empty one is refused, and F4 clears it', () => {
    const { ok, show, layer, puck } = setUp()
    ok({ type: 'set_layer_content', layer: 'overlay', content: { type: 'message', text: ' Welcome!\nGrab a coffee ', placement: 'chip' } })
    expect(layer('main', 'overlay')?.overlay).toEqual({ type: 'message', text: 'Welcome! Grab a coffee', placement: 'chip' })
    expect(puck('overlay')).toEqual(['Welcome! Grab a coffee', 'Message · top right', false])
    ok({ type: 'set_layer_content', layer: 'overlay', content: { type: 'message', text: 'Parking lot B is full', placement: 'banner' } })
    expect(puck('overlay')).toEqual(['Parking lot B is full', 'Message · bottom banner', false])
    expect(show.act({ type: 'set_layer_content', layer: 'overlay', content: { type: 'message', text: ' \n ', placement: 'chip' } }))
      .toEqual({ ok: false, error: 'Type a message.' })
    ok({ type: 'clear_layer', layer: 'overlay' })
    expect(layer('main', 'overlay')).toBeUndefined()
    expect(layer('stage', 'overlay')).toBeUndefined()
  })

  it('refuses content that does not fit the layer', () => {
    const { show } = setUp()
    const bad: unknown[] = [
      { type: 'set_layer_content', layer: 'slide', content: { title: 'A', subtitle: '' } },
      { type: 'set_layer_content', layer: 'lowerThird', content: { title: 'A' } },
      { type: 'set_layer_content', layer: 'lowerThird', content: 'A' },
      { type: 'set_layer_content', layer: 'overlay', content: { type: 'clock', hour24: 'yes' } },
      { type: 'set_layer_content', layer: 'overlay', content: { type: 'countdown', itemId: 3 } },
      { type: 'set_layer_content', layer: 'overlay', content: { type: 'message', text: 'Hi', placement: 'top' } },
      { type: 'set_layer_content', layer: 'overlay', content: { type: 'message', text: 4, placement: 'chip' } },
      { type: 'set_layer_content', layer: 'overlay', content: { type: 'bug' } },
    ]
    for (const action of bad) expect(show.act(action)).toEqual({ ok: false, error: 'Unknown action.' })
  })
})

describe('Stage screens (4.4, AC 17, 38)', () => {
  it('carry only Slide and Overlay: background and lower third stay off them', () => {
    const { ok, layer, show } = setUp()
    ok({ type: 'add_song_from_lyrics', title: 'Welcome', lyrics: 'Hello', linesPerSlide: 1 }, { type: 'next' }, lowerThird('Sam', ''),
      { type: 'set_layer_content', layer: 'overlay', content: { type: 'clock', hour24: false } })
    expect(layer('main', 'background')).toBeDefined()
    expect(layer('main', 'lowerThird')).toBeDefined()
    expect(layer('stage', 'background')).toBeUndefined()
    expect(layer('stage', 'lowerThird')).toBeUndefined()
    expect(layer('stage', 'slide')?.lines).toEqual(['Hello'])
    expect(show.view().screens.find(s => s.name === 'Stage')?.snapshot.layers.map(l => l.kind)).toEqual(['slide', 'overlay'])
    expect(show.view().screens.map(s => [s.name, s.carries])).toEqual([
      ['Main', ['background', 'slide', 'lowerThird', 'overlay']],
      ['Stage', ['slide', 'overlay']],
    ])
  })

  it('show the current slide and the next one, and "End of service" on the last slide (38)', () => {
    const { ok, show } = setUp()
    ok({ type: 'add_text_item', title: 'Welcome', text: 'Hello\n\nGoodbye' }, { type: 'next' })
    const stage = () => show.view().screens.find(s => s.name === 'Stage')?.snapshot.stage
    expect(stage()).toMatchObject({ current: ['Hello'], next: ['Goodbye'] })
    ok({ type: 'next' })
    expect(stage()).toMatchObject({ current: ['Goodbye'], next: ['End of service'] })
  })
})

describe('fades', () => {
  it('a lower third and an overlay fade in with the transition, and a ticking countdown does not fade again', () => {
    const { ok, show } = setUp()
    ok({ type: 'set_transition', kind: 'fade', seconds: 0.4 }, { type: 'add_countdown', title: 'Soon', seconds: 60 })
    const before = show.view().screens[0]?.snapshot
    ok(lowerThird('Sam', ''), start(String(show.view().selectedItemId)))
    const after = show.view().screens[0]?.snapshot
    if (!before || !after) throw new Error('Expected Main')
    expect(blend(before, after, after.at + 200).layers.map(l => [l.kind, l.opacity])).toEqual([['lowerThird', 0.5], ['overlay', 0.5]])
    expect(blend(after, after, after.at + 100)).toEqual(after)
  })
})

describe('what an overlay reads', () => {
  it('a 12 hour clock says AM and PM, a 24 hour clock pads the hour', () => {
    expect(clockFace(at(0, 5), false)).toBe('12:05 AM')
    expect(clockFace(at(9, 41), false)).toBe('9:41 AM')
    expect(clockFace(at(12, 0), false)).toBe('12:00 PM')
    expect(clockFace(at(23, 59), false)).toBe('11:59 PM')
    expect(clockFace(at(7, 3), true)).toBe('07:03')
    expect(clockFace(at(18, 30), true)).toBe('18:30')
  })

  it('a message reads its text', () => {
    expect(overlayText({ type: 'message', text: 'Hi', placement: 'chip' }, 0)).toBe('Hi')
  })
})
