import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Action, DisplayInfo, Screen, Snapshot } from '../shared/model'
import { STREAM_DEFAULT, type StreamFields } from '../shared/stream'
import { FakeDisplays } from './fake-displays'
import { callTool } from './mcp-tools'
import { runShow, type Placement } from './outputs'
import { ImportPresentation } from './show'
import { emptyService } from './songs'

const display = (id: string, label: string, x: number): DisplayInfo => ({ id, label, bounds: { x, y: 0, width: 1920, height: 1080 } })
const [laptop, projector, band, switcher] = [display('1', 'Mac', 0), display('2', 'Projector', 1920), display('3', 'Band', 3840), display('4', 'Switcher', 5760)]
const STREAM = 'screen-3'
const stream = (isRunning: boolean): Action => ({ type: 'set_stream_running', screenId: STREAM, running: isRunning })

/** Live on Main (Full), Band (Stage) and Online (Stream), with what each last drew. */
function setUp() {
  const outputs = new Map<string, Snapshot>()
  const events = new Map<string, (event: 'ready' | 'closed' | 'failed') => void>()
  const windows = {
    open: ({ displayId }: Placement, notify: (event: 'ready' | 'closed' | 'failed') => void) => {
      events.set(String(displayId), notify)
      return {
        show: (s: Snapshot) => outputs.set(String(displayId), s),
        close: () => outputs.delete(String(displayId)),
      }
    },
  }
  const displays = new FakeDisplays([laptop, projector, band, switcher])
  const control = { getBounds: () => laptop.bounds, setBounds: () => undefined }
  const show = runShow(displays, windows, control, emptyService())
  const ok = (...actions: Action[]) => {
    for (const action of actions) expect(show.act(action)).toEqual({ ok: true })
  }
  const image = { type: 'file' as const, path: '/photos/map.png', name: 'map.png', kind: 'image' as const }
  expect(show.act(new ImportPresentation({
    ...emptyService(),
    items: [{ kind: 'media', id: 'media-1', title: 'Map', loop: false, slides: [{ id: 'm1', edited: false, content: { type: 'media', media: image } }] }],
  }, true))).toEqual({ ok: true })
  ok(
    { type: 'add_notes', items: [{ title: 'Drift', notes: ['Tell the boat story'], sections: [{ name: 'Intro', slides: [{ lines: ['Drift is quiet'] }] }] }] },
    { type: 'add_song_from_lyrics', title: 'Closing Song', lyrics: 'Sing it out\n\nSing again', linesPerSlide: 1 },
    { type: 'add_screen', name: 'Main', target: { type: 'display', displayId: '2' } },
    { type: 'add_screen', name: 'Band', layout: 'stage', target: { type: 'display', displayId: '3' } },
    { type: 'add_screen', name: 'Online', layout: 'stream', target: { type: 'display', displayId: '4' } },
    { type: 'go_live' },
    { type: 'go_to_cue', itemId: 'song-1', cueIndex: 0 },
  )
  const on = (screen: 'Main' | 'Band' | 'Online') => outputs.get({ Main: '2', Band: '3', Online: '4' }[screen])
  const kinds = (screen: 'Main' | 'Online') => on(screen)?.layers.map((l) => l.kind)
  const words = (screen: 'Main' | 'Online') => on(screen)?.layers.find((l) => l.kind === 'slide')
  const set = (fields: Partial<StreamFields>) => ok({ type: 'set_stream_fields', screenId: STREAM, fields: { ...STREAM_DEFAULT, ...fields } })
  const status = () => show.view().screens.map((s) => s.status)
  return { show, ok, on, kinds, words, set, status, displays, events }
}

let running: ReturnType<typeof setUp>
beforeEach(() => {
  vi.useFakeTimers()
  running = setUp()
})
afterEach(() => {
  running.show.stop()
  vi.useRealTimers()
})

describe('the livestream picture (issue 25)', () => {
  it('shows small words over green while the room has the full slide on its background', () => {
    const { on, kinds, words } = running
    expect(kinds('Main')).toEqual(['background', 'slide'])
    expect(on('Main')?.key).toBeUndefined()
    expect(words('Main')).not.toHaveProperty('band')
    expect(on('Online')?.key).toBe('#00FF00')
    expect(on('Online')?.layers).toMatchObject([{
      kind: 'slide', lines: ['Sing it out'], opacity: 1, band: { height: 0.33 },
      style: { size: 3.2, align: 'center', position: { mode: 'lower' }, color: '#FFFFFF', shadow: 'off', outline: { width: 'medium', color: '#000000' } },
    }])
  })

  it('carries a slide design only with full words on the room background', () => {
    const { show, ok, words, set } = running
    const slideId = show.view().items.find((i) => i.id === 'song-1')?.sections[0]?.slides[0]?.id ?? ''
    ok({ type: 'apply_theme', itemId: 'song-1', slideIds: [slideId], themeId: 'theme-1', updateScreen: true })
    expect(words('Main')).toHaveProperty('design')
    set({ words: 'full', background: 'room' })
    expect(words('Online')).toEqual(words('Main'))
    for (const fields of [{ words: 'lowerThird', background: 'room' }, { words: 'full', background: 'green' }, { words: 'full', background: 'black' }] as const) {
      set(fields)
      expect(words('Online')).toMatchObject({ lines: ['Sing it out'] })
      expect(words('Online')).not.toHaveProperty('design')
    }
  })

  it('never carries speaker notes or a stage message', () => {
    const { ok, on } = running
    ok({ type: 'set_stage_fields', screenId: 'screen-2', fields: { next: true, nextItem: true, notes: true, clock: true, countdown: true } },
      { type: 'go_to_cue', itemId: 'text-2', cueIndex: 0 }, { type: 'set_stage_message', text: 'Wrap it up', screenId: null })
    expect(on('Band')?.stage).toMatchObject({ notes: ['Tell the boat story'], message: 'Wrap it up' })
    expect(on('Online')?.stage).toBeUndefined()
    expect(JSON.stringify(on('Online'))).not.toMatch(/boat story|Wrap it up/)
  })

  it('keeps room messages off the stream until they are turned on', () => {
    const { ok, kinds, set } = running
    ok({ type: 'set_layer_content', layer: 'overlay', content: { type: 'message', text: 'Move the blue car', placement: 'chip' } })
    expect(kinds('Main')).toContain('overlay')
    expect(kinds('Online')).toEqual(['slide'])
    set({ overlay: true })
    expect(kinds('Online')).toEqual(['slide', 'overlay'])
  })

  it('moves the small words up to clear a name and a message banner', () => {
    const { ok, words, set } = running
    const bottom = () => {
      const layer = words('Online')
      return layer?.kind === 'slide' && layer.band ? layer.band.top + layer.band.height : null
    }
    expect(bottom()).toBeCloseTo(0.95)
    ok({ type: 'set_layer_content', layer: 'lowerThird', content: { title: 'Sam Reed', subtitle: 'Pastor' } })
    expect(bottom()).toBeCloseTo(0.73)
    ok({ type: 'set_layer_content', layer: 'overlay', content: { type: 'message', text: 'Welcome', placement: 'banner' } })
    expect(bottom()).toBeCloseTo(0.73)
    set({ overlay: true })
    expect(bottom()).toBeCloseTo(0.6)
    set({ overlay: true, lowerThird: false })
    expect(bottom()).toBeCloseTo(0.87)
    ok({ type: 'set_layer_content', layer: 'overlay', content: { type: 'message', text: 'Welcome', placement: 'chip' } })
    expect(bottom()).toBeCloseTo(0.95)
    set({ background: 'room' })
    expect(bottom()).toBeCloseTo(0.73)
    ok({ type: 'set_layer_opacity', layer: 'lowerThird', opacity: 0 })
    expect(bottom()).toBeCloseTo(0.95)
    set({})
    expect(bottom()).toBeCloseTo(0.95)
  })

  it('sends pictures unless they are turned off, and words only when they are on', () => {
    const { ok, kinds, set, words, on } = running
    set({ words: 'full', background: 'black' })
    expect(on('Online')?.key).toBe('#000000')
    expect(words('Online')).toMatchObject({ style: { size: 4.6, position: { mode: 'middle' }, color: '#FFFFFF' } })
    expect(words('Online')).not.toHaveProperty('band')
    set({ words: 'off' })
    expect(kinds('Online')).toEqual([])
    ok({ type: 'go_to_cue', itemId: 'media-1', cueIndex: 0 })
    expect(kinds('Online')).toEqual(['media'])
    set({ media: false })
    expect(kinds('Online')).toEqual([])
    expect(kinds('Main')).toContain('media')
  })

  it('cuts and draws at full strength on a key color, and fades like the room on its own background', () => {
    const { ok, on, set, words } = running
    ok({ type: 'set_transition', kind: 'fade', seconds: 1 }, { type: 'set_layer_opacity', layer: 'slide', opacity: 0.4 },
      { type: 'set_lyric_style', scope: 'service', style: { color: '#FFCC0080' } })
    expect(on('Online')?.transition).toEqual({ kind: 'cut' })
    expect(words('Online')).toMatchObject({ opacity: 1, style: { color: '#FFFFFF' } })
    set({ background: 'room' })
    expect(on('Online')?.key).toBeUndefined()
    expect(on('Online')?.transition).toEqual({ kind: 'fade', seconds: 1 })
    expect(on('Online')?.layers.map((l) => l.kind)).toEqual(['background', 'slide'])
    expect(words('Online')).toMatchObject({ opacity: 0.4, style: { color: '#FFCC0080', shadow: 'soft' }, band: { height: 0.33 } })
    set({})
    ok({ type: 'set_layer_opacity', layer: 'slide', opacity: 0 })
    expect(on('Online')?.layers).toEqual([])
  })

  it('shows the operator what each choice sends', () => {
    const { show, set } = running
    const card = () => show.view().screens[2]
    expect(card()).toMatchObject({ layout: 'stream', stream: STREAM_DEFAULT, carries: ['slide', 'lowerThird'], label: 'Sing it out' })
    set({ words: 'off', media: false, background: 'room', overlay: true, lowerThird: false })
    expect(card()?.carries).toEqual(['background', 'overlay'])
    set({ words: 'off' })
    expect(card()?.carries).toEqual(['slide', 'lowerThird'])
    expect(show.view().screens.map((s) => s.carries.length)).toEqual([4, 2, 2])
  })

  it('refuses incomplete choices and unknown screens', () => {
    const { show } = running
    const bad = [null, {}, { ...STREAM_DEFAULT, words: 'big' }, { ...STREAM_DEFAULT, background: 'pink' }, { ...STREAM_DEFAULT, overlay: 1 }]
    for (const fields of bad) expect(show.act({ type: 'set_stream_fields', screenId: STREAM, fields })).toEqual({ ok: false, error: 'Unknown action.' })
    expect(show.act({ type: 'set_stream_fields', screenId: 'nope', fields: STREAM_DEFAULT })).toEqual({ ok: false, error: 'No such screen.' })
    expect(show.act({ type: 'set_screen_layout', screenId: STREAM, layout: 'wide' })).toEqual({ ok: false, error: 'Unknown action.' })
  })

  it('does not undo a stream change while live, because viewers would see it', () => {
    const { show, ok, set } = running
    set({ words: 'full' })
    expect(show.act({ type: 'undo' })).toEqual({ ok: false, error: 'End the show before undoing screen changes.' })
    ok({ type: 'end_show' }, { type: 'undo' })
    expect(show.view().screens[2]?.stream).toEqual(STREAM_DEFAULT)
  })
})

describe('stopping and losing the stream (issue 25)', () => {
  it('stops only the stream, and starts again on the current cue', () => {
    const { ok, on, status, words, show } = running
    ok(stream(false))
    expect(on('Online')).toBeUndefined()
    expect(status()).toEqual(['live', 'live', 'stopped'])
    expect(show.view().screens[2]?.subtitle).toBe('Stopped')
    ok({ type: 'next' })
    expect(words('Main')).toMatchObject({ lines: ['Sing again'] })
    expect(on('Online')).toBeUndefined()
    ok(stream(true))
    expect(words('Online')).toMatchObject({ lines: ['Sing again'] })
    expect(status()).toEqual(['live', 'live', 'live'])
  })

  it('starts again with the next show, and when the screen changes layout', () => {
    const { ok, status } = running
    ok(stream(false), { type: 'end_show' })
    expect(status()).toEqual(['ready', 'ready', 'ready'])
    ok(stream(false), { type: 'go_live' })
    expect(status()).toEqual(['live', 'live', 'stopped'])
    ok({ type: 'set_screen_layout', screenId: STREAM, layout: 'full' }, { type: 'set_screen_layout', screenId: STREAM, layout: 'stream' })
    expect(status()).toEqual(['live', 'live', 'live'])
  })

  it('never stops the room or a Stage screen', () => {
    const { show, status } = running
    for (const screenId of ['screen-1', 'screen-2', 'nope']) {
      expect(show.act({ type: 'set_stream_running', screenId, running: false })).toEqual({ ok: false, error: 'Choose a Stream screen.' })
    }
    expect(status()).toEqual(['live', 'live', 'live'])
  })

  it('losing the switcher leaves the room and Stage on their cue, and it returns with the current one', () => {
    const { ok, on, displays, status, words, show } = running
    displays.unplug('4')
    expect(status()).toEqual(['live', 'live', 'lost'])
    expect(show.state().service.live.cueIndex).toBe(0)
    expect(words('Main')).toMatchObject({ lines: ['Sing it out'] })
    ok({ type: 'next' })
    displays.plug(switcher)
    expect(status()).toEqual(['live', 'live', 'live'])
    expect(on('Online')?.key).toBe('#00FF00')
    expect(words('Online')).toMatchObject({ lines: ['Sing again'] })
  })

  it('a stopped stream stays stopped when the switcher is unplugged, without raising an alarm', () => {
    const { ok, displays, on, status, show } = running
    ok(stream(false))
    displays.unplug('4')
    expect(status()).toEqual(['live', 'live', 'stopped'])
    expect(show.view().banner).toBeNull()
    ok(stream(true))
    expect(status()).toEqual(['live', 'live', 'lost'])
    displays.plug(switcher)
    expect(status()).toEqual(['live', 'live', 'live'])
    expect(on('Online')?.key).toBe('#00FF00')
  })

  it('stopping a lost stream does not say it is back', () => {
    const { ok, displays, status, show } = running
    displays.unplug('4')
    ok(stream(false), { type: 'next' })
    expect(status()).toEqual(['live', 'live', 'stopped'])
    expect(show.view().notice?.text).not.toContain('is back')
  })

  it('stopping and starting a lost stream keeps when it was last seen, and says when it is back', () => {
    const { ok, displays, status, show } = running
    displays.unplug('4')
    const seen = show.view().screens[2]?.lastSeenAt
    expect(seen).toEqual(expect.any(Number))
    vi.advanceTimersByTime(60_000)
    ok(stream(false), stream(true))
    expect(status()).toEqual(['live', 'live', 'lost'])
    expect(show.view().screens[2]?.lastSeenAt).toBe(seen)
    displays.plug(switcher)
    expect(show.view().notice?.text).toBe('Online is back.')
  })

  it('stopping and starting a stream whose display was never found still asks for a display', () => {
    const { id, label, bounds: { width, height } } = switcher
    const screen: Screen = { id: STREAM, name: 'Online', layout: 'stream', target: { type: 'display', displayKey: { id, label, width, height } } }
    const windows = { open: () => ({ show: () => undefined, close: () => undefined }) }
    const control = { getBounds: () => laptop.bounds, setBounds: () => undefined }
    const show = runShow(new FakeDisplays([laptop]), windows, control, emptyService(), Date.now, {}, [screen])
    for (const action of [{ type: 'go_live' }, stream(false), stream(true)]) expect(show.act(action)).toEqual({ ok: true })
    expect(show.view().screens[0]?.status).toBe('missing')
    expect(show.view().banner?.title).toBe('Online has no display right now.')
    show.stop()
  })

  it('a crashed stream window leaves the others live, and stop then start opens it again', () => {
    const { ok, status, events, words } = running
    vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    events.get('4')?.('failed')
    expect(status()).toEqual(['live', 'live', 'error'])
    ok(stream(false))
    expect(status()).toEqual(['live', 'live', 'stopped'])
    ok(stream(true))
    expect(status()).toEqual(['live', 'live', 'live'])
    expect(words('Online')).toMatchObject({ lines: ['Sing it out'] })
    vi.restoreAllMocks()
  })

  it('stops and starts over MCP', async () => {
    const { show, status } = running
    const run = async (args: Record<string, unknown>) => callTool(show, () => Promise.reject(new Error('unused')), 'set_stream_running', args)
    expect((await run({ screenId: STREAM, running: false })).isError).toBeUndefined()
    expect(status()).toEqual(['live', 'live', 'stopped'])
    expect((await run({ screenId: 'screen-1', running: false })).isError).toBe(true)
  })
})
