// Control window preload: the only door from the page to the show. It passes actions in and views out, nothing else.
import { contextBridge, ipcRenderer, webUtils } from 'electron'
import type { MediaCheck } from '../shared/check-service'
import type { McpCopyField, McpStatus } from '../shared/mcp'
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
  check: (decode: boolean): Promise<MediaCheck[]> => ipcRenderer.invoke('media:check', decode) as Promise<MediaCheck[]>,
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- answered by our own main process
  relink: (path: string): Promise<ActionResult> => ipcRenderer.invoke('media:relink', path) as Promise<ActionResult>,
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- answered by our own main process
  add: (): Promise<ActionResult> => ipcRenderer.invoke('media:add') as Promise<ActionResult>,
  // Only Electron can turn a dropped File into a native path. Keep it out of the page.
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- answered by our own main process
  drop: (files: File[]): Promise<ActionResult> => ipcRenderer.invoke('media:drop', files.map(file => webUtils.getPathForFile(file))) as Promise<ActionResult>,
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- answered by our own main process
  background: (itemId: string | undefined, confirmed: boolean, dim: number): Promise<ActionResult> => ipcRenderer.invoke('media:background', itemId, confirmed, dim) as Promise<ActionResult>,
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- answered by our own main process
  tone: (play: boolean): Promise<ActionResult> => ipcRenderer.invoke('audio:tone', play) as Promise<ActionResult>,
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

// The session token stays in main until copied to the clipboard.
contextBridge.exposeInMainWorld('mcp', {
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- answered by our own main process
  copy: (field: McpCopyField): Promise<boolean> => ipcRenderer.invoke('mcp:copy', field) as Promise<boolean>,
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- answered by our own main process
  status: (): Promise<McpStatus> => ipcRenderer.invoke('mcp:status') as Promise<McpStatus>,
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- answered by our own main process
  enable: (enabled: boolean, address?: string): Promise<McpStatus> => ipcRenderer.invoke('mcp:enable', enabled, address) as Promise<McpStatus>,
})
