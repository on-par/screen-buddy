import type { DisplayInfo, DisplayProvider, Rect } from './displays'

/** Where the output window goes. `covers` means a borderless window over the whole display. */
export interface Placement {
  displayId: string
  bounds: Rect
  covers: boolean
}

export interface OutputWindows {
  open(placement: Placement): { close(): void }
}

const WINDOWED = { width: 960, height: 540 }

/**
 * Picks the output's display when it is not lost: the one it covers, else the first secondary display.
 * With only the operator's (primary) display, the output is a window on it, never covering it.
 */
function placeOutput(displays: DisplayInfo[], primaryId: string, currentId?: string): Placement | null {
  const secondaries = displays.filter((d) => d.id !== primaryId)
  const target = secondaries.find((d) => d.id === currentId) ?? secondaries[0]
  if (target) return { displayId: target.id, bounds: target.bounds, covers: true }

  const primary = displays[0] // only the operator's display is left
  if (!primary) return null
  const { x, y, width, height } = primary.bounds
  return {
    displayId: primary.id,
    bounds: {
      x: x + Math.round((width - WINDOWED.width) / 2),
      y: y + Math.round((height - WINDOWED.height) / 2),
      ...WINDOWED,
    },
    covers: false,
  }
}

/** `lost`: the display it covered is gone, so its window is closed and it waits for that display (spec 14.2). */
export type OutputStatus = 'live' | 'lost' | 'none'

/**
 * Keeps one output window on the right display as displays come and go.
 * An output whose display is unplugged is lost: it is never moved to another display on its own,
 * and comes back only when the same display does.
 * `displayId` pins it to one display, so it starts lost if that display is missing or is the operator's.
 */
export function runOutput(
  displays: DisplayProvider,
  windows: OutputWindows,
  displayId?: string,
): { status(): OutputStatus; stop(): void } {
  let current: { placement: Placement; window: { close(): void } } | undefined
  let lostId = displayId

  const reconcile = (): void => {
    const list = displays.list()
    const primaryId = displays.primaryId()
    const coveredId = current?.placement.covers ? current.placement.displayId : lostId
    if (coveredId !== undefined && !list.some((d) => d.id === coveredId && d.id !== primaryId)) {
      current?.window.close()
      current = undefined
      lostId = coveredId
      return
    }
    lostId = undefined
    const next = placeOutput(list, primaryId, coveredId)
    if (current && next && JSON.stringify(current.placement) === JSON.stringify(next)) return
    current?.window.close()
    current = next ? { placement: next, window: windows.open(next) } : undefined
  }

  reconcile()
  const unsubscribe = displays.onChange(reconcile)
  return {
    status: () => (current ? 'live' : lostId === undefined ? 'none' : 'lost'),
    stop() {
      unsubscribe()
      current?.window.close()
      current = undefined
    },
  }
}
