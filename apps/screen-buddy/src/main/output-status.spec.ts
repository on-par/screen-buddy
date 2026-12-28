import { afterEach, expect, it, vi } from 'vitest'
import { amazingGraceService } from './amazing-grace.fixture'
import { FakeDisplays } from './fake-displays'
import { runShow, type OutputWindows } from './outputs'
import { RETRY_MS, STEADY_MS } from './retry'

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

/** Main on the projector, live, its window opening like a real one: ready, closed and failed arrive later. */
function onProjector() {
  vi.useFakeTimers()
  const laptop = { id: '1', label: 'Mac', bounds: { x: 0, y: 0, width: 1280, height: 720 } }
  const projector = { id: '2', label: 'Projector', bounds: { x: 1280, y: 0, width: 1920, height: 1080 } }
  const displays = new FakeDisplays([laptop, projector])
  const signals: ((event: 'ready' | 'closed' | 'failed' | 'crashed') => void)[] = []
  const showing = new Set<number>()
  let words = ''
  const windows: OutputWindows = {
    open(_placement, notify) {
      const nth = signals.push(notify) - 1
      showing.add(nth)
      return { opening: true, show: (snapshot) => {
        words = snapshot.layers.find(l => l.kind === 'slide')?.lines.join(' ') ?? ''
      }, close: () => showing.delete(nth) }
    },
  }
  let { bounds: at } = laptop
  const show = runShow(displays, windows, { getBounds: () => at, setBounds: (bounds) => { at = bounds } }, amazingGraceService())
  show.act({ type: 'add_screen', name: 'Main', target: { type: 'display', displayId: '2' } })
  show.act({ type: 'go_live' })
  return {
    displays, projector, show,
    controlAt: () => displays.displayAt(at),
    dragControlTo(bounds: typeof at) {
      at = bounds
      show.controlMoved()
    },
    signal: (nth: number, event: 'ready' | 'closed' | 'failed' | 'crashed') => signals[nth]?.(event),
    status: () => show.view().screens[0]?.status,
    /** Which of the windows opened so far are still open, by the order they opened in. */
    showing: () => [...showing],
    /** The slide the newest window was last given. */
    words: () => words,
  }
}

it('a display that drops out while its window is opening gets a fresh window when it returns, whatever the old one still says', () => {
  const { displays, projector, show, signal, status, showing } = onProjector()
  vi.advanceTimersByTime(2000)
  displays.unplug(projector.id)
  expect(status()).toBe('lost')
  expect(showing()).toEqual([])

  displays.plug(projector)
  expect(status()).toBe('opening')
  signal(0, 'closed')
  signal(0, 'ready')
  // The old window's three seconds pass; the new one still has time.
  vi.advanceTimersByTime(1500)
  expect(status()).toBe('opening')
  signal(1, 'ready')
  vi.advanceTimersByTime(5000)
  expect(status()).toBe('live')
  expect(showing()).toEqual([1])
  show.stop()
})

it('a loose cable that drops and returns several times leaves exactly one window, live', () => {
  const { displays, projector, show, signal, status, showing } = onProjector()
  signal(0, 'ready')
  for (let i = 0; i < 4; i++) {
    displays.unplug(projector.id)
    displays.plug(projector)
    signal(i, 'closed')
  }
  signal(4, 'ready')
  vi.advanceTimersByTime(5000)
  expect(status()).toBe('live')
  expect(showing()).toEqual([4])
  expect(show.view().banner).toBeNull()
  show.stop()
})

it('an output that failed opens again by itself when its display is replugged', () => {
  const { displays, projector, show, signal, status, showing } = onProjector()
  signal(0, 'failed')
  expect(status()).toBe('error')
  displays.unplug(projector.id)
  expect(status()).toBe('lost')

  displays.plug(projector)
  signal(1, 'ready')
  expect(status()).toBe('live')
  expect(showing()).toEqual([1])
  show.stop()
})

it('a display still missing when the show ends does not open a window when it returns', () => {
  const { displays, projector, show, signal, status, showing } = onProjector()
  signal(0, 'ready')
  displays.unplug(projector.id)
  show.act({ type: 'end_show' })
  displays.plug(projector)
  expect(status()).toBe('ready')
  expect(showing()).toEqual([])
  show.stop()
})

const [soon = 0, later = 0, last = 0] = RETRY_MS

it('an output whose page crashes opens again by itself, on the cue that is live by then', () => {
  const { show, signal, status, showing, words } = onProjector()
  signal(0, 'ready')
  signal(0, 'crashed')
  expect(status()).toBe('opening')
  show.act({ type: 'next' })
  // The dead window stays as a black cover until the new one draws, so the room never sees the desktop.
  expect(showing()).toEqual([0])
  vi.advanceTimersByTime(soon)
  expect(showing()).toEqual([0, 1])
  expect(words()).toContain('Amazing grace!')
  signal(1, 'ready')
  expect(status()).toBe('live')
  expect(showing()).toEqual([1])
  show.stop()
})

it('an output that keeps crashing waits longer each time, then stops with Try again, which starts over', () => {
  const { show, signal, status, showing } = onProjector()
  for (const [nth, wait] of [soon, later, last].entries()) {
    signal(nth, 'ready')
    signal(nth, 'crashed')
    vi.advanceTimersByTime(wait - 1)
    expect(showing()).toEqual([nth])
    vi.advanceTimersByTime(1)
    expect(showing()).toEqual([nth, nth + 1])
  }
  signal(3, 'crashed')
  vi.advanceTimersByTime(STEADY_MS)
  expect(status()).toBe('error')
  // Black, not the desktop, until Try again.
  expect(showing()).toEqual([2])
  show.act({ type: 'reconnect', screenId: 'screen-1' })
  expect(showing()).toEqual([2, 4])
  signal(4, 'ready')
  expect(showing()).toEqual([4])
  signal(4, 'crashed')
  vi.advanceTimersByTime(soon)
  expect(showing()).toEqual([4, 5])
  show.stop()
  expect(showing()).toEqual([])
})

/** Main crashed until the app gave up: its last dead window covers the projector. */
function gaveUp() {
  const projector = onProjector()
  projector.signal(0, 'ready')
  projector.signal(0, 'crashed')
  for (const [nth, wait] of [soon, later, last].entries()) {
    vi.advanceTimersByTime(wait)
    projector.signal(nth + 1, 'crashed')
  }
  expect([projector.status(), projector.showing()]).toEqual(['error', [0]])
  return projector
}

it.each([
  ['the show ends', ({ show }) => show.act({ type: 'end_show' })],
  ['the display goes', ({ displays, projector }) => displays.unplug(projector.id)],
  ['the display changes size', ({ displays, projector }) => displays.resize(projector.id, { ...projector.bounds, width: 1280 })],
  ['the screen moves to a window', ({ show }) => show.act({ type: 'assign_display', screenId: 'screen-1', displayId: null })],
  ['the app stops', ({ show }) => show.stop()],
] satisfies [string, (on: ReturnType<typeof onProjector>) => unknown][])('the black cover of a screen that gave up goes when %s', (_when, act) => {
  const on = gaveUp()
  act(on)
  expect(on.showing()).not.toContain(0)
  on.show.stop()
  expect(on.showing()).toEqual([])
})

it('the control window stays off a display that is covered', () => {
  const on = gaveUp()
  on.dragControlTo(on.projector.bounds)
  expect(on.controlAt()).toBe('1')
  on.show.stop()
})

it('a replacement window that never comes up is tried again too', () => {
  const { show, signal, status, showing } = onProjector()
  signal(0, 'ready')
  signal(0, 'crashed')
  vi.advanceTimersByTime(soon + 3000)
  expect(status()).toBe('opening')
  vi.advanceTimersByTime(later)
  expect(showing()).toEqual([0, 2])
  signal(2, 'ready')
  expect(status()).toBe('live')
  expect(showing()).toEqual([2])
  show.stop()
})

it('an output that has been up for a while gets every try again', () => {
  const { show, signal, status, showing } = onProjector()
  for (let nth = 0; nth < 6; nth++) {
    signal(nth, 'ready')
    signal(nth, 'crashed')
    vi.advanceTimersByTime(soon)
    expect(showing()).toEqual([nth, nth + 1])
    vi.advanceTimersByTime(1000)
    signal(nth + 1, 'ready')
    vi.advanceTimersByTime(STEADY_MS)
  }
  expect(status()).toBe('live')
  show.stop()
})

it('ending the show, or losing the display, calls off the next try', () => {
  const { displays, projector, show, signal, status, showing } = onProjector()
  signal(0, 'ready')
  signal(0, 'crashed')
  displays.unplug(projector.id)
  expect(showing()).toEqual([])
  vi.advanceTimersByTime(last)
  expect(status()).toBe('lost')
  displays.plug(projector)
  expect(showing()).toEqual([1])
  signal(1, 'ready')
  signal(1, 'crashed')
  show.act({ type: 'end_show' })
  vi.advanceTimersByTime(last)
  expect(status()).toBe('ready')
  expect(showing()).toEqual([])
  show.stop()
})
