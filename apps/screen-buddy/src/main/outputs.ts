import type { ActionResult, Rect, Service, Snapshot } from '../shared/model'
import type { ControlView } from '../shared/view'
import type { DisplayProvider } from './displays'
import { apply, initialState, statusOf, syncWorld, type ShowState, type World } from './show'
import { snapshotOf } from './snapshot'
import { buildView } from './view'

/** Where a screen's output window goes. `covers` means a borderless window over the whole display. */
export interface Placement {
  screenId: string
  /** The display it covers; null for a window on the operator's Mac. */
  displayId: string | null
  bounds: Rect
  covers: boolean
}

export interface OutputWindow {
  show(snapshot: Snapshot): void
  close(): void
}

export interface OutputWindows {
  open(placement: Placement): OutputWindow
}

export interface Show {
  /** Takes anything: a malformed action is answered, not trusted. */
  act(action: unknown): ActionResult
  view(): ControlView
  /** Calls `listener` after every change. Returns an unsubscribe. */
  onChange(listener: () => void): () => void
  stop(): void
}

const WINDOWED = { width: 960, height: 540 }

/** A "Window on this Mac" screen: a centred window on the operator's display. */
function windowBounds(world: World): Rect {
  const primary = world.displays.find((d) => d.id === world.primaryId)?.bounds ?? { x: 0, y: 0, ...WINDOWED }
  return {
    x: primary.x + Math.round((primary.width - WINDOWED.width) / 2),
    y: primary.y + Math.round((primary.height - WINDOWED.height) / 2),
    ...WINDOWED,
  }
}

/** One placement per screen that is live: on its display, or as a window. */
function placements(state: ShowState): Placement[] {
  return state.screens.flatMap((screen): Placement[] => {
    if (statusOf(screen, state) !== 'live') return []
    if (screen.target.type === 'window') {
      return [{ screenId: screen.id, displayId: null, bounds: windowBounds(state.world), covers: false }]
    }
    const { id } = screen.target.displayKey
    const display = state.world.displays.find((d) => d.id === id)
    return display ? [{ screenId: screen.id, displayId: id, bounds: display.bounds, covers: true }] : []
  })
}

/** An open output stays put unless its display or that display's bounds change. A window stays where it opened. */
const samePlace = (a: Placement, b: Placement): boolean =>
  a.displayId === b.displayId && (a.displayId === null || JSON.stringify(a.bounds) === JSON.stringify(b.bounds))

/**
 * Runs the show: owns the state, applies actions, and keeps exactly one output window per live screen
 * on the right display as displays come and go (spec 13.4, 14.2). Every output gets the current snapshot.
 */
export function runShow(
  displays: DisplayProvider,
  windows: OutputWindows,
  service: Service,
  now: () => number = Date.now,
): Show {
  const world = (): World => ({ displays: displays.list(), primaryId: displays.primaryId() })
  let state = initialState(service, world(), now())
  const open = new Map<string, { placement: Placement; window: OutputWindow; sent: string }>()
  const listeners = new Set<() => void>()

  const render = (): void => {
    const wanted = new Map(placements(state).map((p) => [p.screenId, p]))
    for (const [screenId, output] of open) {
      const placement = wanted.get(screenId)
      if (placement && samePlace(placement, output.placement)) continue
      output.window.close()
      open.delete(screenId)
    }
    const snapshot = snapshotOf(state.service, state.changedAt)
    const sent = JSON.stringify(snapshot)
    for (const [screenId, placement] of wanted) {
      const output = open.get(screenId)
      if (!output) {
        const window = windows.open(placement)
        window.show(snapshot)
        open.set(screenId, { placement, window, sent })
      } else if (output.sent !== sent) {
        output.window.show(snapshot)
        output.sent = sent
      }
    }
    for (const listener of listeners) listener()
  }

  const sync = (): void => {
    state = syncWorld(state, world(), now())
    render()
  }

  const unsubscribe = displays.onChange(sync)
  return {
    act(action) {
      state = syncWorld(state, world(), now()) // a Reconnect looks at the displays as they are now
      const result = apply(state, action, now())
      if (result.ok) state = result.state
      render()
      return result.ok ? { ok: true } : { ok: false, error: result.error }
    },
    view: () => buildView(state),
    onChange(listener) {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    stop() {
      unsubscribe()
      for (const output of open.values()) output.window.close()
    },
  }
}
