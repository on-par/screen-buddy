import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { app, BrowserWindow, clipboard, dialog, ipcMain, type WebContents } from 'electron'
import { amazingGraceService } from './amazing-grace.fixture'
import type { DisplayProvider } from './displays'
import { electronDisplays } from './electron-displays'
import { fileDisplays } from './file-displays'
import { outputWindows } from './output-window'
import { runShow } from './outputs'
import { loadPage, securePreferences } from './pages'
import { serviceFile } from './saved'
import { emptyService } from './songs'
import { clock, testSeam } from './test-seam'
import { warn } from '../shared/warn'
import { mayUse as mediaMayUse, registerMediaScheme, startMedia } from './media/media-main'
import { pageMayAct } from './media/media-show'
import { controlMcp } from './mcp'
import { installFileMenu } from './file-menu'

const seam = testSeam(process.env, app.isPackaged)
registerMediaScheme()
// The control window: the one page allowed to list this Mac's fonts (Beckett Q-U).
let controlContents: WebContents | null = null
/** The one permission rule: local fonts for the control window, media and speaker selection for the audio window (ADR-005). */
const mayUse = (contents: WebContents | null, permission: string): boolean =>
  (permission === 'local-fonts' && contents !== null && contents === controlContents) || mediaMayUse(contents, permission)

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
  controlContents = control.webContents
  control.once('ready-to-show', () => control.show())
  // The operator display is the one the control window is on: it opens on the primary display, then follows the window.
  // The service is saved after every change and comes back at the next start (13.11).
  const data = app.getPath('userData')
  // Check before load can set a damaged service aside. A returning operator may have deliberately emptied it.
  const firstRun = !['service.json', 'service.json.bad', 'songs.json', 'workspace.json', 'preferences.json']
    .some(name => existsSync(join(data, name)))
  const file = serviceFile(join(data, 'service.json'))
  const saved = file.load()
  const service = saved?.service ?? (firstRun ? { ...amazingGraceService(), transition: { kind: 'fade' as const, seconds: 0.4 } } : emptyService())
  const show = runShow(displays, outputs, control, service, clock(seam.nowStart), saved?.appStyle, file.screens, file.library)
  if (saved && show.state().library !== file.library) file.save(show.state())
  const offSave = show.onChange(() => file.save(show.state()))
  if (firstRun) show.act({ type: 'next' })
  // On macOS 'moved' fires all through a drag, so wait for the window to settle before judging where it landed.
  let settle: ReturnType<typeof setTimeout> | undefined
  control.on('moved', () => {
    clearTimeout(settle)
    settle = setTimeout(() => show.controlMoved(), 250)
  })

  const mcp = controlMcp(show)
  const isControl = (event: Electron.IpcMainInvokeEvent) =>
    event.sender === controlContents && event.senderFrame === event.sender.mainFrame
  ipcMain.handle('mcp:status', event => isControl(event) ? mcp.status() : { enabled: false, addresses: [] })
  ipcMain.handle('mcp:enable', (event, enabled: unknown, address: unknown) =>
    isControl(event) && typeof enabled === 'boolean' && (address === undefined || typeof address === 'string')
      ? mcp.enable(enabled, address) : { enabled: false, addresses: [] })
  ipcMain.handle('mcp:copy', async (event, field: unknown) => {
    if (!isControl(event)) return false
    const value = mcp.credential(field)
    if (!value) return false
    await clipboard.writeText(value)
    return true
  })
  control.webContents.on('render-process-gone', () => mcp.stop())

  // Both the control window and MCP use the same show actions.
  ipcMain.handle('show:view', () => show.view())
  ipcMain.handle('show:act', (_event, action: unknown) =>
    pageMayAct(action, show.state().service) ? show.act(action) : { ok: false, error: 'Add media with Add media.' },
  )
  const stopMedia = startMedia(control, show)
  if (seam.outputHook) {
    Object.assign(globalThis, { screenBuddyE2E: { outputs: () => outputs.reports() } })
  }
  const unsubscribe = show.onChange(() => {
    if (!control.isDestroyed()) control.webContents.send('show:view', show.view())
  })
  loadPage(control, 'control')
  installFileMenu(control, show)

  // Before-quit runs before Electron can close any output or the hidden audio window.
  let confirming = false
  const confirmLiveQuit = (event: Electron.Event) => {
    if (!show.state().onAir || control.isDestroyed()) return
    event.preventDefault()
    if (confirming) return
    confirming = true
    void dialog.showMessageBox(control, {
      type: 'warning',
      message: "You're live. Quit and black out every screen?",
      buttons: ['Stay', 'Quit'],
      defaultId: 0,
      cancelId: 0,
    }).then(({ response }) => {
      if (response !== 1) return
      show.act({ type: 'end_show' })
      app.quit()
    }).catch((error: unknown) => warn('confirm-quit', error)).finally(() => {
      confirming = false
    })
  }
  app.on('before-quit', confirmLiveQuit)
  control.on('close', confirmLiveQuit)
  control.on('closed', () => {
    app.off('before-quit', confirmLiveQuit)
    clearTimeout(settle)
    unsubscribe()
    mcp.stop()
    stopMedia()
    offSave()
    show.stop()
    app.quit()
  })
}

// The app only shows its own pages: no navigation, no new windows, and no permission grants except those in `mayUse`.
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
    const granted = mayUse(requester, permission)
    if (!granted) console.warn(`[screen-buddy] permission ${permission} blocked code=PERMISSION_DENIED`)
    callback(granted)
  })
  contents.session.setPermissionCheckHandler((requester, permission) => mayUse(requester, permission))
})

app
  .whenReady()
  .then(start)
  .catch((error: unknown) => {
    warn('app-start', error)
    app.exit(1)
  })
