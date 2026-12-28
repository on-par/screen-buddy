import { BrowserWindow, ipcMain, webContents } from 'electron'
import type { FrameReport, Snapshot } from '../shared/model'
import type { OutputWindows, Placement } from './outputs'
import type { Picture } from './watch-pictures'
import { warn } from '../shared/warn'
import { loadPage, securePreferences } from './pages'

export interface OutputReport {
  screenId: string
  displayId: string | null
  bounds: { x: number; y: number; width: number; height: number }
  frame: FrameReport | null
}

/**
 * Opens output windows. A display output follows the borderless recipe of spec 1.1 (Q-E), not native fullscreen;
 * a window screen is a normal framed window. No output ever takes focus or keys.
 * `small` (test seam only): every output is a small framed window tagged with its fake display id.
 * `headless` (test seam only): outputs open and draw but are never shown.
 */
export function outputWindows(small: boolean, headless = false): OutputWindows & {
  reports(): OutputReport[]
  /** What a screen shows now, for watching devices. Null when there is none; never answers if its window is stuck. */
  capture(screenId: string): Promise<Picture | null>
} {
  const reports = new Map<number, OutputReport>()
  ipcMain.on('output:frame', (event, frame: FrameReport) => {
    const report = reports.get(event.sender.id)
    if (report) report.frame = frame
  })

  // The picture each window was last asked for. The request number keeps a late answer from passing as the newer one.
  const capturing = new Map<number, { request: number; done(picture: Picture | null): void }>()
  let request = 0
  ipcMain.on('output:captured', (event, answered: number, jpeg: ArrayBuffer | null, isPrivate: boolean) => {
    const waiting = capturing.get(event.sender.id)
    if (waiting?.request !== answered) return
    capturing.delete(event.sender.id)
    waiting.done(jpeg && { jpeg: Buffer.from(jpeg), isPrivate })
  })

  return {
    reports: () => [...reports.values()],
    capture(screenId) {
      const id = [...reports].find(([, report]) => report.screenId === screenId)?.[0]
      const contents = id === undefined ? undefined : webContents.fromId(id)
      if (!contents) {
        warn(`output-picture ${screenId}`, Object.assign(new Error('No window'), { code: 'NO_WINDOW' }))
        return Promise.resolve(null)
      }
      return new Promise((done) => {
        capturing.set(contents.id, { request: ++request, done })
        contents.send('output:capture', request)
      })
    },
    open(placement: Placement, notify) {
      const covers = placement.covers && !small
      const win = new BrowserWindow({
        ...(small ? { width: 480, height: Math.round((480 * placement.bounds.height) / placement.bounds.width) } : placement.bounds),
        title: 'Screen Buddy Output',
        show: false,
        focusable: false,
        useContentSize: !covers,
        backgroundColor: '#000000',
        ...(covers && {
          frame: false,
          fullscreenable: false,
          hasShadow: false,
          roundedCorners: false,
          enableLargerThanScreen: true,
        }),
        webPreferences: { ...securePreferences('output'), backgroundThrottling: false },
      })
      if (!covers) win.setAspectRatio(16 / 9)
      if (covers) {
        win.setSimpleFullScreen(true)
        win.setAlwaysOnTop(true, 'screen-saver')
      }
      const id = win.webContents.id
      const forget = () => {
        reports.delete(id)
        capturing.get(id)?.done(null)
        capturing.delete(id)
      }
      reports.set(id, { screenId: placement.screenId, displayId: placement.displayId, bounds: placement.bounds, frame: null })
      let latest: Snapshot | null = null
      let loaded = false
      win.webContents.once('did-finish-load', () => {
        loaded = true
        // The window can close while its page loads (a display goes, or the show ends).
        if (latest && !win.isDestroyed()) win.webContents.send('output:snapshot', latest)
      })
      // A loaded page can still have no WebGL context. Wait until the compositor actually draws.
      win.webContents.ipc.once('output:frame', () => {
        if (win.isDestroyed()) return
        if (!headless) win.showInactive()
        notify('ready')
      })
      win.webContents.once('did-fail-load', () => notify('failed'))
      // The window stays, with its black background, until the show closes it.
      win.webContents.once('render-process-gone', () => {
        forget()
        notify('crashed')
      })
      win.once('closed', () => {
        forget()
        notify('closed')
      })
      loadPage(win, 'output', `screen=${placement.screenId}&display=${placement.displayId ?? 'window'}`)
      return {
        opening: true,
        show(snapshot) {
          latest = snapshot
          if (loaded && !win.isDestroyed()) win.webContents.send('output:snapshot', snapshot)
        },
        close() {
          reports.delete(id)
          if (!win.isDestroyed()) win.destroy()
        },
      }
    },
  }
}
