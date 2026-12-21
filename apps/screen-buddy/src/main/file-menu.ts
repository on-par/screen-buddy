import { basename, join } from 'node:path'
import { app, dialog, Menu, type BrowserWindow } from 'electron'
import type { Show } from './outputs'
import { openPresentation, savePresentation } from './presentation'
import { savedText } from './saved'
import { OpenPresentation } from './show'
import { emptyService } from './songs'
import { warn } from '../shared/warn'

const filters = [{ name: 'Screen Buddy presentation', extensions: ['screenbuddy'] }]
type Command = 'open' | 'new' | 'save' | 'saveAs'

/** Finder can send an open-file event before Electron has created its first window. */
let pending: string | undefined
let openFile: ((path: string) => void) | undefined
app.on('open-file', (event, path) => {
  event.preventDefault()
  if (openFile) openFile(path)
  else pending = path
})

export function installFileMenu(control: BrowserWindow, show: Show) {
  const cache = join(app.getPath('userData'), 'presentation-media')
  let current: string | undefined
  let baseline = savedText(show.state())
  let busy = false
  let writing = false
  function updateTitle() {
    if (busy || control.isDestroyed()) return
    const dirty = baseline !== savedText(show.state())
    control.setDocumentEdited(dirty)
    control.setTitle((current ? basename(current) + (dirty ? ' •' : '') + ' — ' : '') + 'Screen Buddy')
  }
  const unsubscribe = show.onChange(updateTitle)
  control.on('page-title-updated', event => event.preventDefault())
  control.on('close', event => {
    if (!writing) return
    event.preventDefault()
    control.setTitle('Finishing save before closing — Screen Buddy')
  })

  async function save(as: boolean) {
    let path = current
    if (!path || as) {
      const result = await dialog.showSaveDialog(control, {
        filters, defaultPath: path ?? 'Presentation.screenbuddy',
      })
      if (result.canceled || !result.filePath) return false
      path = result.filePath
      if (!path.toLowerCase().endsWith('.screenbuddy')) path += '.screenbuddy'
    }
    const state = show.state()
    control.setTitle('Saving ' + basename(path) + '…')
    writing = true
    try {
      await savePresentation(path, state)
    } finally {
      writing = false
    }
    baseline = savedText(state)
    current = path
    control.setRepresentedFilename(path)
    app.addRecentDocument(path)
    return true
  }

  async function replace(command: 'new' | 'open', path?: string) {
    if (show.state().onAir) {
      await dialog.showMessageBox(control, { message: 'End the live show before replacing this service.' })
      return
    }
    if (command === 'open' && !path) {
      const result = await dialog.showOpenDialog(control, { filters, properties: ['openFile'] })
      path = result.filePaths[0]
      if (!path) return
    }
    const before = savedText(show.state())
    const reopening = path !== undefined && path === current
    const { response } = await dialog.showMessageBox(control, {
      message: path ? 'Open ' + basename(path) + '?' : 'Start a new service?',
      detail: 'This replaces the current service and closes any unfinished edits. Save includes applied changes only.',
      buttons: ['Cancel', reopening ? 'Save a Copy First' : 'Save First', 'Replace'], cancelId: 0, defaultId: 0,
    })
    if (response === 0 || (response === 1 && !(await save(reopening)))) return
    if (control.isDestroyed()) return
    control.setTitle('Opening presentation…')
    const service = path ? await openPresentation(path, cache) : emptyService()
    if (control.isDestroyed()) return
    if (before !== savedText(show.state())) {
      await dialog.showMessageBox(control, { message: 'The service changed while opening. Try again to replace it.' })
      return
    }
    const result = show.act(new OpenPresentation(service))
    if (!result.ok) {
      await dialog.showMessageBox(control, { message: result.error })
      return
    }
    current = path
    baseline = savedText(show.state())
    control.setRepresentedFilename(path ?? '')
    if (path) app.addRecentDocument(path)
    // Drop any drafts and selection state that belonged to the previous document.
    control.reload()
  }

  async function run(command: Command, path?: string) {
    if (busy) return
    busy = true
    control.setProgressBar(2)
    try {
      if (command === 'save' || command === 'saveAs') await save(command === 'saveAs')
      else await replace(command, path)
    } catch (error) {
      warn('presentation-' + command, error)
      if (!control.isDestroyed()) dialog.showErrorBox('Screen Buddy', command === 'open'
        ? 'Could not open the presentation. Check the file and available disk space. Your service was kept.'
        : 'Could not save the presentation. Check that its media is available and the destination is writable.')
    } finally {
      busy = false
      if (!control.isDestroyed()) {
        control.setProgressBar(-1)
        updateTitle()
      }
    }
  }

  Menu.setApplicationMenu(Menu.buildFromTemplate([
    { role: 'appMenu' },
    { label: 'File', submenu: [
      { label: 'New Service', accelerator: 'CmdOrCtrl+N', click: () => void run('new') },
      { label: 'Open…', accelerator: 'CmdOrCtrl+O', click: () => void run('open') },
      { role: 'recentDocuments', submenu: [{ role: 'clearRecentDocuments' }] },
      { type: 'separator' },
      { label: 'Save', accelerator: 'CmdOrCtrl+S', click: () => void run('save') },
      { label: 'Save As…', accelerator: 'CmdOrCtrl+Shift+S', click: () => void run('saveAs') },
      { type: 'separator' }, { role: 'close' },
    ] },
    { role: 'editMenu' }, { role: 'viewMenu' }, { role: 'windowMenu' },
  ]))
  openFile = path => void run('open', path)
  if (pending) {
    openFile(pending)
    pending = undefined
  }
  control.once('closed', () => {
    unsubscribe()
    openFile = undefined
  })
}
