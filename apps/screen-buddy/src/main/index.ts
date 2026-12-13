import { app, BrowserWindow } from 'electron'
import { electronDisplays } from './electron-displays'
import { runOutput } from './output'
import { openOutputWindow } from './output-window'
import { loadPage, securePreferences } from './pages'
import { warn } from './warn'

function start(): void {
  const control = new BrowserWindow({
    width: 1100,
    height: 720,
    show: false,
    backgroundColor: '#0d0e12',
    webPreferences: securePreferences,
  })
  control.once('ready-to-show', () => {
    control.show()
  })
  loadPage(control, 'control')

  const stopOutput = runOutput(electronDisplays, { open: openOutputWindow })
  control.on('closed', () => {
    stopOutput()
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
