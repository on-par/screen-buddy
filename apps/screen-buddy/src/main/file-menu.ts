import { open } from 'node:fs/promises'
import { join } from 'node:path'
import { app, dialog, type BrowserWindow } from 'electron'
import type { Show } from './outputs'
import { openPresentation, savePresentation, portableMagic } from './presentation'
import { fileInArgs } from './service-file'
import type { Session } from './service-session'
import { warn } from '../shared/warn'

const extension = 'screenbuddypack'
export const portableFilter = { name: 'Screen Buddy portable package', extensions: [extension] }

// Finder may send an open event before the service session exists.
let pending: string | undefined
let receive: ((path: string) => void) | undefined
const opened = (path: string) => {
  if (receive) receive(path)
  else pending = path
}
app.on('open-file', (event, path) => {
  event.preventDefault()
  opened(path)
})
// A second copy of the app hands over its file and quits (index.ts asks for the single-instance lock).
app.on('second-instance', (_event, args, folder) => {
  const path = fileInArgs(args, folder)
  if (path) opened(path)
})

async function isPortable(path: string) {
  const input = await open(path, 'r')
  try {
    const prefix = Buffer.alloc(portableMagic.length)
    await input.read(prefix)
    return prefix.equals(portableMagic)
  } finally { await input.close() }
}

export function presentationFiles(control: BrowserWindow, show: Show, session: Session) {
  let busy = false
  const notice = (text: string) => show.setFile({ notice: { id: (show.state().notice?.id ?? 0) + 1, text } })
  async function openFile(path: string) {
    if (busy || show.state().ask) return notice('Finish the current file operation first.')
    if (show.state().onAir) return notice('End the show before opening another service.')
    busy = true
    try {
      // Early portable builds also used .screenbuddy. Detect them before the JSON reader.
      if (!await isPortable(path)) return session.open(path)
      const service = await openPresentation(path, join(app.getPath('userData'), 'presentation-media'))
      if (!control.isDestroyed() && !show.state().ask) session.importPortable(service)
    } catch (error) {
      warn('presentation-open', error)
      notice('Could not open this presentation. The current service is unchanged.')
    } finally { busy = false }
  }
  async function exportFile() {
    if (busy) return notice('Finish the current file operation first.')
    busy = true
    try {
      const result = await dialog.showSaveDialog(control, {
        defaultPath: session.name() + '.' + extension, filters: [portableFilter],
      })
      if (result.canceled || !result.filePath) return
      const path = result.filePath.endsWith('.' + extension) ? result.filePath : result.filePath + '.' + extension
      await savePresentation(path, show.state())
      notice('Exported portable presentation.')
    } catch (error) {
      warn('presentation-export', error)
      notice('Could not export this presentation. Check media and available disk space.')
    } finally { busy = false }
  }
  return {
    openFile, exportFile,
    listen() {
      receive = path => void openFile(path)
      if (pending) receive(pending)
      pending = undefined
    },
    stop() { receive = undefined },
  }
}
