import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Action, DisplayInfo, Snapshot } from '../shared/model'
import { STAGE_PRESETS } from '../shared/stage'
import { FakeDisplays } from './fake-displays'
import { callTool } from './mcp-tools'
import { runShow, type Placement } from './outputs'
import { emptyService } from './songs'

const display = (id: string, label: string, x: number): DisplayInfo => ({ id, label, bounds: { x, y: 0, width: 1920, height: 1080 } })
const [laptop, projector, band, pulpit] = [display('1', 'Mac', 0), display('2', 'Projector', 1920), display('3', 'Band', 3840), display('4', 'Pulpit', 5760)]

/** Live on Main (Full), Band (Stage) and Pulpit (Stage, Sermon view), with what each last drew. */
function setUp({ started = true } = {}) {
  const outputs = new Map<string, Snapshot>()
  const windows = {
    open: ({ displayId }: Placement) => ({
      show: (s: Snapshot) => outputs.set(String(displayId), s),
      close: () => outputs.delete(String(displayId)),
    }),
  }
  const displays = new FakeDisplays([laptop, projector, band, pulpit])
  const control = { getBounds: () => laptop.bounds, setBounds: () => undefined }
  const show = runShow(displays, windows, control, emptyService())
  const ok = (...actions: Action[]) => {
    for (const action of actions) expect(show.act(action)).toEqual({ ok: true })
  }
  ok(
    { type: 'add_notes', items: [{ title: 'Drift', notes: ['Tell the boat story'], sections: [{ name: 'Intro', slides: [{ lines: ['Drift is quiet'] }, { lines: ['Hold fast'] }] }] }] },
    { type: 'add_countdown', title: 'Break', seconds: 300 },
    { type: 'add_song_from_lyrics', title: 'Closing Song', lyrics: 'Sing it out', linesPerSlide: 1 },
    { type: 'add_screen', name: 'Main', target: { type: 'display', displayId: '2' } },
    { type: 'add_screen', name: 'Band', layout: 'stage', target: { type: 'display', displayId: '3' } },
    { type: 'add_screen', name: 'Pulpit', layout: 'stage', target: { type: 'display', displayId: '4' } },
    { type: 'set_stage_fields', screenId: 'screen-3', fields: STAGE_PRESETS.sermon },
    { type: 'select_item', itemId: 'text-1' },
    { type: 'go_live' },
    ...(started ? [{ type: 'next' } as const] : []),
  )
  const on = (screen: 'Main' | 'Band' | 'Pulpit') => outputs.get({ Main: '2', Band: '3', Pulpit: '4' }[screen])
  return { show, ok, on, displays }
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

describe('stage views (issue 17)', () => {
  it('two Stage screens show different parts of one cue while the audience sees only the slide', () => {
    const { on, show } = running
    expect(on('Band')?.stage).toEqual({ current: ['Drift is quiet'], next: ['Hold fast'], clock: true, nextItem: 'Closing Song' })
    expect(on('Pulpit')?.stage).toEqual({ current: ['Drift is quiet'], next: ['Hold fast'], clock: true, notes: ['Tell the boat story'] })
    expect(on('Main')?.stage).toBeUndefined()
    expect(on('Main')?.layers.map((l) => l.kind)).toEqual(['slide'])
    expect(show.view().screens.map((s) => s.snapshot.stage)).toEqual([undefined, on('Band')?.stage, on('Pulpit')?.stage])
  })

  it('follows the live item: no notes on a song, and no next title after the last item', () => {
    const { ok, on } = running
    ok({ type: 'go_to_cue', itemId: 'song-1', cueIndex: 0 }, { type: 'select_item', itemId: 'text-1' })
    expect(on('Pulpit')?.stage).toEqual({ current: ['Sing it out'], next: ['End of service'], clock: true })
    expect(on('Band')?.stage).toEqual({ current: ['Sing it out'], next: ['End of service'], clock: true })
  })

  it('before the first cue, names the item that starts next, like the next slide', () => {
    running.show.stop()
    running = setUp({ started: false })
    const { on } = running
    expect(on('Band')?.stage).toEqual({ current: [], next: ['Drift is quiet'], clock: true, nextItem: 'Drift' })
  })

  it('turns single parts off on one screen only', () => {
    const { ok, on, show } = running
    const start: Action = { type: 'set_layer_content', layer: 'overlay', content: { type: 'countdown', itemId: 'countdown-2' } }
    ok(start, { type: 'set_stage_fields', screenId: 'screen-2', fields: { next: false, nextItem: false, notes: false, clock: false, countdown: false } })
    expect(on('Band')?.stage).toEqual({ current: ['Drift is quiet'], next: null, clock: false })
    expect(on('Band')?.layers.map((l) => l.kind)).toEqual(['slide'])
    expect(on('Pulpit')?.layers.map((l) => l.kind)).toEqual(['slide', 'overlay'])
    ok({ type: 'set_layer_content', layer: 'overlay', content: { type: 'clock', hour24: true } })
    expect(on('Band')?.layers.map((l) => l.kind)).toEqual(['slide', 'overlay'])
    expect(show.act({ type: 'set_stage_fields', screenId: 'nope', fields: STAGE_PRESETS.worship })).toEqual({ ok: false, error: 'No such screen.' })
    expect(show.act({ type: 'set_stage_fields', screenId: 'screen-2', fields: { next: true } })).toEqual({ ok: false, error: 'Unknown action.' })
  })

  it('undoes and redoes a change of parts while live, but not a change of layout', () => {
    const { ok, on, show } = running
    const before = on('Band')?.stage
    ok({ type: 'clear_layer', layer: 'slide' }, { type: 'set_stage_fields', screenId: 'screen-2', fields: STAGE_PRESETS.sermon })
    ok({ type: 'undo' }, { type: 'undo' })
    expect(on('Band')?.stage).toEqual(before)
    ok({ type: 'redo' }, { type: 'redo' })
    expect(show.view().screens[1]?.stage).toEqual(STAGE_PRESETS.sermon)
    ok({ type: 'set_screen_layout', screenId: 'screen-2', layout: 'full' })
    expect(show.act({ type: 'undo' })).toEqual({ ok: false, error: 'End the show before undoing screen changes.' })
  })

  it('comes back with the same view and cue after its display is unplugged', () => {
    const { on, displays } = running
    const before = on('Pulpit')
    displays.unplug('4')
    expect(on('Pulpit')).toBeUndefined()
    displays.plug(pulpit)
    expect(on('Pulpit')).toEqual(before)
  })
})

const send = (text: string, screenId: string | null = null, seconds?: number): Action =>
  ({ type: 'set_stage_message', text, screenId, ...(seconds && { seconds }) })

describe('stage message (issue 17)', () => {
  it('shows on every Stage screen, never on the audience, until dismissed', () => {
    const { ok, on, show } = running
    ok(send('  Five\nminutes '))
    expect([on('Band')?.stage?.message, on('Pulpit')?.stage?.message]).toEqual(['Five minutes', 'Five minutes'])
    expect(JSON.stringify(on('Main'))).not.toContain('Five minutes')
    expect(show.view().stageMessage).toEqual({ text: 'Five minutes', to: 'All Stage screens', until: null })
    vi.advanceTimersByTime(3_600_000)
    expect(on('Band')?.stage?.message).toBe('Five minutes')
    ok({ type: 'clear_stage_message' })
    expect(on('Band')?.stage?.message).toBeUndefined()
    expect(show.view().stageMessage).toBeNull()
  })

  it('can go to one Stage screen, and stays off that screen once it becomes a Full screen', () => {
    const { ok, on, show } = running
    ok(send('Wrap up', 'screen-3'))
    expect([on('Band')?.stage?.message, on('Pulpit')?.stage?.message]).toEqual([undefined, 'Wrap up'])
    expect(show.view().stageMessage?.to).toBe('Pulpit')
    ok({ type: 'set_screen_layout', screenId: 'screen-3', layout: 'full' })
    expect(JSON.stringify(on('Pulpit'))).not.toMatch(/Wrap up|boat story/)
    expect(show.view().stageMessage).toBeNull()
    ok({ type: 'set_screen_layout', screenId: 'screen-3', layout: 'stage' })
    expect(on('Pulpit')?.stage).toBeDefined()
    expect(on('Pulpit')?.stage?.message).toBeUndefined()
  })

  it('for all Stage screens, lasts until the last of them becomes a Full screen', () => {
    const { ok, on, show } = running
    ok(send('Wrap up'), { type: 'set_screen_layout', screenId: 'screen-3', layout: 'full' })
    expect(on('Band')?.stage?.message).toBe('Wrap up')
    ok({ type: 'set_screen_layout', screenId: 'screen-2', layout: 'full' })
    expect(show.view().stageMessage).toBeNull()
  })

  it('goes away with the screen it was for', () => {
    const { ok, show } = running
    ok(send('For everyone'), { type: 'end_show' }, { type: 'remove_screen', screenId: 'screen-2' })
    expect(show.view().stageMessage?.text).toBe('For everyone')
    ok(send('Wrap up', 'screen-3'))
    expect(show.view().stageMessage?.text).toBe('Wrap up')
    ok({ type: 'remove_screen', screenId: 'screen-3' })
    expect(show.view().stageMessage).toBeNull()
  })

  it('goes away when adding the screen it was for is undone', () => {
    const { ok, show } = running
    ok({ type: 'end_show' }, { type: 'add_screen', name: 'Choir', layout: 'stage', target: { type: 'window' } })
    ok(send('Stand up', 'screen-4'), { type: 'undo' })
    expect(show.view().screens.map((s) => s.name)).not.toContain('Choir')
    expect(show.view().stageMessage).toBeNull()
  })

  it('takes itself down after its time, and an older time limit never removes a newer message', () => {
    const { ok, on } = running
    ok(send('First', null, 10))
    vi.advanceTimersByTime(6_000)
    ok(send('Second', null, 10))
    vi.advanceTimersByTime(6_000)
    expect(on('Band')?.stage?.message).toBe('Second')
    vi.advanceTimersByTime(4_000)
    expect(on('Band')?.stage?.message).toBeUndefined()
  })

  it('is refused when it is empty or has nowhere private to go', () => {
    const { ok, show } = running
    expect(show.act(send(' \n'))).toEqual({ ok: false, error: 'Type a message.' })
    expect(show.act(send('Hi', 'screen-1'))).toEqual({ ok: false, error: 'Choose a Stage screen.' })
    for (const seconds of [-1, 86_401, '10']) {
      expect(show.act({ type: 'set_stage_message', text: 'Hi', screenId: null, seconds })).toEqual({ ok: false, error: 'Unknown action.' })
    }
    ok({ type: 'set_screen_layout', screenId: 'screen-2', layout: 'full' }, { type: 'set_screen_layout', screenId: 'screen-3', layout: 'full' })
    expect(show.act(send('Hi'))).toEqual({ ok: false, error: 'Add a Stage screen first.' })
    expect(show.view().stageMessage).toBeNull()
  })

  it('can be sent and cleared over MCP', async () => {
    const { on, show } = running
    const call = async (tool: string, args: Record<string, unknown>) => await callTool(show, () => Promise.reject(new Error('unused')), tool, args)
    expect((await call('set_stage_message', { text: 'Slow down', seconds: 0 })).isError).toBeUndefined()
    expect(on('Pulpit')?.stage?.message).toBe('Slow down')
    vi.advanceTimersByTime(100_000)
    expect(on('Pulpit')?.stage?.message).toBe('Slow down')
    expect((await call('clear_stage_message', {})).isError).toBeUndefined()
    expect(on('Pulpit')?.stage?.message).toBeUndefined()
    await call('set_stage_message', { text: 'Briefly', seconds: 5 })
    vi.advanceTimersByTime(5_000)
    expect(on('Pulpit')?.stage?.message).toBeUndefined()
  })
})
