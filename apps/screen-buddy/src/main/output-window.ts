import { BrowserWindow } from 'electron'
import type { Placement } from './output'
import { loadPage, securePreferences } from './pages'

/** Opens the output window. A covering window follows the borderless recipe in the spec, not native fullscreen. */
export function openOutputWindow({ bounds, covers }: Placement): { close(): void } {
  const win = new BrowserWindow({
    ...bounds,
    show: false,
    backgroundColor: '#000000',
    ...(covers && {
      frame: false,
      focusable: false,
      fullscreenable: false,
      hasShadow: false,
      roundedCorners: false,
      enableLargerThanScreen: true,
    }),
    webPreferences: { ...securePreferences, backgroundThrottling: false },
  })
  if (covers) {
    win.setSimpleFullScreen(true)
    win.setAlwaysOnTop(true, 'screen-saver')
  }
  win.once('ready-to-show', () => {
    win.showInactive()
  })
  loadPage(win, 'output')
  return {
    close: () => {
      if (!win.isDestroyed()) win.close()
    },
  }
}
