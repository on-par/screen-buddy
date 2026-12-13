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

app
  .whenReady()
  .then(start)
  .catch((error: unknown) => {
    warn('app-start', error)
    app.exit(1)
  })
