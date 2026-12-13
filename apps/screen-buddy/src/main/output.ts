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
 * Picks the output's display: the one it is on if that is still a secondary display, else the first secondary.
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

/** Keeps one output window on the right display as displays come and go. Returns a stop function. */
export function runOutput(displays: DisplayProvider, windows: OutputWindows): () => void {
  let current: { placement: Placement; window: { close(): void } } | undefined

  const reconcile = (): void => {
    const next = placeOutput(displays.list(), displays.primaryId(), current?.placement.displayId)
    if (current && next && JSON.stringify(current.placement) === JSON.stringify(next)) return
    current?.window.close()
    current = next ? { placement: next, window: windows.open(next) } : undefined
  }

  reconcile()
  const unsubscribe = displays.onChange(reconcile)
  return () => {
    unsubscribe()
    current?.window.close()
    current = undefined
  }
}
