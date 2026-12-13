// Output window preload: snapshots in, frame reports out (read by the test hook only).
import { contextBridge, ipcRenderer } from 'electron'
import type { FrameReport, Snapshot } from '../shared/model'

contextBridge.exposeInMainWorld('output', {
  onSnapshot(listener: (snapshot: Snapshot) => void): void {
    ipcRenderer.on('output:snapshot', (_event, snapshot: Snapshot) => listener(snapshot))
  },
  report: (frame: FrameReport): void => ipcRenderer.send('output:frame', frame),
})
