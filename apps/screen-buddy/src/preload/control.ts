// Control window preload: the only door from the page to the show. It passes actions in and views out, nothing else.
import { contextBridge, ipcRenderer } from 'electron'
import type { Action, ActionResult } from '../shared/model'
import type { ControlView } from '../shared/view'

contextBridge.exposeInMainWorld('buddy', {
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- answered by our own main process
  view: (): Promise<ControlView> => ipcRenderer.invoke('show:view') as Promise<ControlView>,
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- answered by our own main process
  act: (action: Action): Promise<ActionResult> => ipcRenderer.invoke('show:act', action) as Promise<ActionResult>,
  onView(listener: (view: ControlView) => void): void {
    ipcRenderer.on('show:view', (_event, view: ControlView) => listener(view))
  },
})
