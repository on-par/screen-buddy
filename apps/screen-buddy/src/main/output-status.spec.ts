import { afterEach, expect, it, vi } from 'vitest'
import { amazingGraceService } from './amazing-grace.fixture'
import { FakeDisplays } from './fake-displays'
import { runShow, type OutputWindows } from './outputs'

afterEach(() => {
  vi.useRealTimers()
})

function setup() {
  vi.useFakeTimers()
  const bounds = { x: 0, y: 0, width: 1280, height: 720 }
  const displays = new FakeDisplays([
    { id: '1', label: 'Mac', bounds },
    { id: '2', label: 'Projector', bounds: { ...bounds, x: 1280 } },
  ])
  const screens = new Map<string, string>()
  let signal: (event: 'ready' | 'closed' | 'failed') => void
  const windows: OutputWindows = {
    open({ screenId }, notify) {
      if (screenId === 'screen-1') signal = notify
      return {
        opening: screenId === 'screen-1',
        show(snapshot) {
          const slide = snapshot.layers.find(l => l.kind === 'slide')
          screens.set(screenId, slide?.lines.join(' ') ?? '')
        },
        close() { screens.delete(screenId) },
      }
    },
  }
  const show = runShow(displays, windows, { getBounds: () => bounds, setBounds: () => undefined }, amazingGraceService())
  for (const name of ['Main', 'Lobby']) show.act({ type: 'add_screen', name, target: { type: 'window' } })
  show.act({ type: 'go_live' })
  const status = () => show.view().screens.map(screen => screen.status)
  const retry = () => show.act({ type: 'reconnect', screenId: 'screen-1' })
  return { status, show, retry, screens, signal: () => signal }
}

it('a delayed window follows cue changes and becomes live when ready (14.1)', () => {
  const { status, signal, show, screens } = setup()
  expect(status()).toEqual(['opening', 'live'])
  show.act({ type: 'next' })
  signal()('ready')
  vi.advanceTimersByTime(3000)
  expect(status()).toEqual(['live', 'live'])
  expect(screens.get('screen-1')).toContain('Amazing grace!')
  show.stop()
})

it('opening times out at 3 seconds, and Try again uses the latest slide, ignoring late events (14.5)', () => {
  const { status, show, signal, screens, retry } = setup()
  const late = signal()
  vi.advanceTimersByTime(2999)
  expect(status()).toEqual(['opening', 'live'])
  vi.advanceTimersByTime(1)
  expect(status()).toEqual(['error', 'live'])
  show.act({ type: 'next' })
  expect(screens.has('screen-1')).toBe(false)
  expect(screens.get('screen-2')).toContain('Amazing grace!')
  retry()
  late('ready')
  expect(status()).toEqual(['opening', 'live'])
  signal()('ready')
  expect(status()).toEqual(['live', 'live'])
  expect(screens.get('screen-1')).toContain('Amazing grace!')
  show.stop()
})

it('an unavailable output never prevents a second one from going live (14.6)', () => {
  const bounds = { x: 0, y: 0, width: 1280, height: 720 }
  const displays = new FakeDisplays([{ id: '1', label: 'Mac', bounds }])
  const windows: OutputWindows = {
    open({ screenId }) {
      if (screenId === 'screen-1') throw new Error('Unavailable')
      return { show: () => undefined, close: () => undefined }
    },
  }
  const show = runShow(displays, windows, { getBounds: () => bounds, setBounds: () => undefined }, amazingGraceService())
  for (const name of ['Main', 'Lobby']) show.act({ type: 'add_screen', name, target: { type: 'window' } })
  show.act({ type: 'go_live' })
  expect(show.view().screens.map(s => s.status)).toEqual(['error', 'live'])
  show.stop()
})

it.each(['closed', 'failed'] as const)('an output that %s can reopen independently', event => {
  const { status, show, signal, screens, retry } = setup()
  signal()('ready')
  signal()(event)
  expect(status()).toEqual(['error', 'live'])
  expect([...screens.keys()]).toEqual(['screen-2'])
  retry()
  signal()('ready')
  expect(status()).toEqual(['live', 'live'])
  show.stop()
})

it('reassigning an opening window starts a fresh wait for the projector', () => {
  const { status, show, signal } = setup()
  const prior = signal()
  vi.advanceTimersByTime(2000)
  show.act({ type: 'assign_display', screenId: 'screen-1', displayId: '2' })
  prior('failed')
  vi.advanceTimersByTime(1000)
  expect(status()).toEqual(['opening', 'live'])
  show.act({ type: 'assign_display', screenId: 'screen-1', displayId: '2' })
  expect(status()).toEqual(['opening', 'live'])
  signal()('ready')
  expect(status()).toEqual(['live', 'live'])
  show.stop()
})
