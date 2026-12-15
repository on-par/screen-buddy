import { powerMonitor, screen, type Display } from 'electron'
import type { DisplayInfo, DisplayProvider } from './displays'

const toInfo = (display: Display): DisplayInfo => ({
  id: String(display.id),
  label: display.label,
  scaleFactor: display.scaleFactor,
  bounds: display.bounds,
})

/** The real display provider. Use only after the app is ready. */
export const electronDisplays: DisplayProvider = {
  list: () => screen.getAllDisplays().map(toInfo),
  displayAt: (bounds) => String(screen.getDisplayMatching(bounds).id),
  onChange(listener) {
    screen.on('display-added', listener)
    screen.on('display-removed', listener)
    screen.on('display-metrics-changed', listener)
    powerMonitor.on('resume', listener)
    powerMonitor.on('unlock-screen', listener)
    return () => {
      screen.off('display-added', listener)
      screen.off('display-removed', listener)
      screen.off('display-metrics-changed', listener)
      powerMonitor.off('resume', listener)
      powerMonitor.off('unlock-screen', listener)
    }
  },
}
