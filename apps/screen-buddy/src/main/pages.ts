import { join } from 'node:path'
import { app, type BrowserWindow } from 'electron'
import { warn } from '../shared/warn'

export type Page = 'control' | 'output' | 'audio'

/** Loads a renderer page from the dev server, never in a packaged app, or the built files. */
export function loadPage(win: BrowserWindow, page: Page, hash = ''): void {
  const devUrl = app.isPackaged ? undefined : process.env['ELECTRON_RENDERER_URL']
  const loading = devUrl
    ? win.loadURL(`${devUrl}/${page}/index.html${hash ? `#${hash}` : ''}`)
    : win.loadFile(join(import.meta.dirname, `../renderer/${page}/index.html`), { hash })
  loading.catch((error: unknown) => {
    warn(`load-page ${page}`, error)
  })
}

/** Renderer settings for every window: isolated, sandboxed, no Node, with the page's own preload. */
export const securePreferences = (page: Page) =>
  ({
    preload: join(import.meta.dirname, `../preload/${page}.cjs`),
    contextIsolation: true,
    sandbox: true,
    nodeIntegration: false,
    spellcheck: false,
  }) as const
