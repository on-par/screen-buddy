import { app, BrowserWindow, ipcMain, screen } from 'electron'
import type { Action } from '../shared/model'
import type { DisplayProvider } from './displays'
import { electronDisplays } from './electron-displays'
import { fileDisplays } from './file-displays'
import { outputWindows } from './output-window'
import { runShow } from './outputs'
import { loadPage, securePreferences } from './pages'
import { sampleService } from './sample-service'
import { clock, testSeam } from './test-seam'
import { warn } from './warn'

const seam = testSeam(process.env, app.isPackaged)

function start(): void {
  const displays: DisplayProvider = seam.fakeDisplaysPath ? fileDisplays(seam.fakeDisplaysPath) : electronDisplays
  const outputs = outputWindows(seam.fakeDisplaysPath !== null)
  const show = runShow(displays, outputs, sampleService(), clock(seam.nowStart))

  // The control window's door to the action layer. A later API door calls the same `show.act`.
  ipcMain.handle('show:view', () => show.view())
  ipcMain.handle('show:act', (_event, action: Action) => show.act(action))
  if (seam.outputHook) {
    Object.assign(globalThis, { screenBuddyE2E: { outputs: () => outputs.reports() } })
  }

  const workArea = screen.getPrimaryDisplay().workAreaSize
  const control = new BrowserWindow({
    width: Math.min(1440, workArea.width),
    height: Math.min(900, workArea.height),
    minWidth: 1280,
    minHeight: 800,
    title: 'Screen Buddy',
    show: false,
    backgroundColor: '#0d0e12',
    webPreferences: securePreferences('control'),
  })
  control.once('ready-to-show', () => control.show())
  const unsubscribe = show.onChange(() => {
    if (!control.isDestroyed()) control.webContents.send('show:view', show.view())
  })
  loadPage(control, 'control')

  control.on('closed', () => {
    unsubscribe()
    show.stop()
    app.quit()
  })
}

// The app only shows its own pages: no navigation, new windows or permission grants.
app.on('web-contents-created', (_event, contents) => {
  contents.on('will-navigate', (event) => {
    event.preventDefault()
    console.warn('[screen-buddy] navigate blocked code=NAVIGATION_DENIED')
  })
  contents.setWindowOpenHandler(() => {
    console.warn('[screen-buddy] window-open blocked code=WINDOW_OPEN_DENIED')
    return { action: 'deny' }
  })
  contents.session.setPermissionRequestHandler((_contents, permission, callback) => {
    console.warn(`[screen-buddy] permission ${permission} blocked code=PERMISSION_DENIED`)
    callback(false)
  })
})

app
  .whenReady()
  .then(start)
  .catch((error: unknown) => {
    warn('app-start', error)
    app.exit(1)
  })
