// Control window preload: the only door from the page to the show. It passes actions in and views out, nothing else.
import { contextBridge, ipcRenderer } from 'electron'
import type { Action, ActionResult } from '../shared/model'
import type { AudioView } from '../shared/audio'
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

// Media and sound: native pickers and the sound output choice live in main; the page only asks.
contextBridge.exposeInMainWorld('media', {
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- answered by our own main process
  add: (): Promise<ActionResult> => ipcRenderer.invoke('media:add') as Promise<ActionResult>,
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- answered by our own main process
  background: (itemId: string | undefined, confirmed: boolean): Promise<ActionResult> => ipcRenderer.invoke('media:background', itemId, confirmed) as Promise<ActionResult>,
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- answered by our own main process
  audioView: (): Promise<AudioView> => ipcRenderer.invoke('audio:view') as Promise<AudioView>,
  onAudioView(listener: (view: AudioView) => void): void {
    ipcRenderer.on('audio:view', (_event, view: AudioView) => listener(view))
  },
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- answered by our own main process
  masterVolume: (level: number): Promise<ActionResult> => ipcRenderer.invoke('audio:volume', level) as Promise<ActionResult>,
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- answered by our own main process
  chooseAudio: (deviceId: string): Promise<ActionResult> => ipcRenderer.invoke('audio:choose', deviceId) as Promise<ActionResult>,
})
