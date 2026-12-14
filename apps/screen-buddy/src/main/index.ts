import { join } from 'node:path'
import { app, BrowserWindow, ipcMain } from 'electron'
import type { DisplayProvider } from './displays'
import { electronDisplays } from './electron-displays'
import { fileDisplays } from './file-displays'
import { outputWindows } from './output-window'
import { runShow } from './outputs'
import { loadPage, securePreferences } from './pages'
import { emptyService } from './songs'
import { clock, testSeam } from './test-seam'
import { warn } from '../shared/warn'

const seam = testSeam(process.env, app.isPackaged)
// The control window's contents id: the one page allowed to list this Mac's fonts (Beckett Q-U).
let controlContentsId: number | null = null
const mayUse = (contentsId: number | undefined, permission: string): boolean =>
  permission === 'local-fonts' && contentsId !== undefined && contentsId === controlContentsId

function start(): void {
  // A packaged app takes its icon from build/icon.icns; in dev, show the same icon in the Dock.
  if (!app.isPackaged) app.dock?.setIcon(join(import.meta.dirname, '../../build/icon-1024.png'))
  const displays: DisplayProvider = seam.fakeDisplaysPath ? fileDisplays(seam.fakeDisplaysPath) : electronDisplays
  const outputs = outputWindows(seam.fakeDisplaysPath !== null)

  // macOS keeps a window within its screen (enableLargerThanScreen is off), so no display lookup is needed here.
  const control = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 1280,
    minHeight: 800,
    title: 'Screen Buddy',
    show: false,
    backgroundColor: '#0d0e12',
    webPreferences: securePreferences('control'),
  })
  controlContentsId = control.webContents.id
  control.once('ready-to-show', () => control.show())
  // The operator display is the one the control window is on: it opens on the primary display, then follows the window.
  const show = runShow(displays, outputs, control, emptyService(), clock(seam.nowStart))
  // On macOS 'moved' fires all through a drag, so wait for the window to settle before judging where it landed.
  let settle: ReturnType<typeof setTimeout> | undefined
  control.on('moved', () => {
    clearTimeout(settle)
    settle = setTimeout(() => show.controlMoved(), 250)
  })

  // The control window's door to the action layer. A later API door calls the same `show.act`.
  ipcMain.handle('show:view', () => show.view())
  ipcMain.handle('show:act', (_event, action: unknown) => show.act(action))
  if (seam.outputHook) {
    Object.assign(globalThis, { screenBuddyE2E: { outputs: () => outputs.reports() } })
  }
  const unsubscribe = show.onChange(() => {
    if (!control.isDestroyed()) control.webContents.send('show:view', show.view())
  })
  loadPage(control, 'control')

  control.on('closed', () => {
    clearTimeout(settle)
    unsubscribe()
    show.stop()
    app.quit()
  })
}

// The app only shows its own pages: no navigation, no new windows, and no permission grants except local fonts for the control window.
app.on('web-contents-created', (_event, contents) => {
  contents.on('will-navigate', (event) => {
    event.preventDefault()
    console.warn('[screen-buddy] navigate blocked code=NAVIGATION_DENIED')
  })
  contents.setWindowOpenHandler(() => {
    console.warn('[screen-buddy] window-open blocked code=WINDOW_OPEN_DENIED')
    return { action: 'deny' }
  })
  contents.session.setPermissionRequestHandler((requester, permission, callback) => {
    const allowed = mayUse(requester.id, permission)
    if (!allowed) console.warn(`[screen-buddy] permission ${permission} blocked code=PERMISSION_DENIED`)
    callback(allowed)
  })
  // Every other check passes as it did with no handler (Electron's default); local fonts only for the control window.
  contents.session.setPermissionCheckHandler((requester, permission) => permission !== 'local-fonts' || mayUse(requester?.id, permission))
})

app
  .whenReady()
  .then(start)
  .catch((error: unknown) => {
    warn('app-start', error)
    app.exit(1)
  })
