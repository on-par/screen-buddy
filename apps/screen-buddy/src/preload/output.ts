// Output window preload: snapshots in; frame reports (read by the test hook only) and small pictures for watching devices out.
import { contextBridge, ipcRenderer } from 'electron'
import type { FrameReport, Snapshot } from '../shared/model'

contextBridge.exposeInMainWorld('output', {
  onSnapshot(listener: (snapshot: Snapshot) => void): void {
    ipcRenderer.on('output:snapshot', (_event, snapshot: Snapshot) => listener(snapshot))
  },
  onCapture(listener: (request: number) => void): void {
    ipcRenderer.on('output:capture', (_event, request: number) => listener(request))
  },
  captured: (request: number, jpeg: ArrayBuffer | null, isPrivate: boolean): void =>
    ipcRenderer.send('output:captured', request, jpeg, isPrivate),
  report: (frame: FrameReport): void => ipcRenderer.send('output:frame', frame),
})
