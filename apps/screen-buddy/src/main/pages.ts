import { join } from 'node:path'
import { app, type BrowserWindow } from 'electron'
import { warn } from './warn'

/** Loads a renderer page (`control` or `output`) from the dev server, never in a packaged app, or the built files. */
export function loadPage(win: BrowserWindow, page: 'control' | 'output'): void {
  const devUrl = app.isPackaged ? undefined : process.env['ELECTRON_RENDERER_URL']
  const loading = devUrl
    ? win.loadURL(`${devUrl}/${page}/index.html`)
    : win.loadFile(join(import.meta.dirname, `../renderer/${page}/index.html`))
  loading.catch((error: unknown) => {
    warn(`load-page ${page}`, error)
  })
}

export const securePreferences = {
  contextIsolation: true,
  sandbox: true,
  nodeIntegration: false,
  spellcheck: false,
} as const
