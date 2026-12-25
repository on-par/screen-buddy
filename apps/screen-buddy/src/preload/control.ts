// Control window preload: the only door from the page to the show. It passes actions in and views out, nothing else.
import { contextBridge, ipcRenderer, webUtils } from 'electron'
import type { AssistantBridge, AssistantCommand, AssistantView, CommandResult } from '../shared/assistant'
import type { MediaCheck } from '../shared/check-service'
import type { McpCopyField, McpStatus } from '../shared/mcp'
import type { WatchStatus } from '../shared/watch'
import type { Action, ActionResult } from '../shared/model'
import type { AudioView } from '../shared/audio'
import type { ControlView } from '../shared/view'
import type { NotesDoc } from '../shared/notes'
import type { Passage } from '../shared/passage'

type NotesRead = { ok: true; doc: NotesDoc } | { ok: false; error: string }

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

// Notes import (spec 9.1): main reads the file; the page only gets the notes back for review.
contextBridge.exposeInMainWorld('notes', {
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- answered by our own main process
  pick: (): Promise<string | null> => ipcRenderer.invoke('notes:pick') as Promise<string | null>,
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- answered by our own main process
  readPicked: (): Promise<NotesRead> => ipcRenderer.invoke('notes:read-picked') as Promise<NotesRead>,
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- answered by our own main process
  read: (name: string, bytes: Uint8Array): Promise<NotesRead> => ipcRenderer.invoke('notes:read', name, bytes) as Promise<NotesRead>,
})

// Scripture: main looks the passage up in the bundled Bible. The answer is the passage, or why there is none.
contextBridge.exposeInMainWorld('scripture', {
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- answered by our own main process
  find: (reference: string): Promise<Passage | string> => ipcRenderer.invoke('scripture:find', reference) as Promise<Passage | string>,
})

// The service file: the page asks, main shows the native pickers and writes (13.11). Answers to the control window's questions go back by id.
contextBridge.exposeInMainWorld('files', {
  command: (command: 'save' | 'saveAs' | 'open' | 'create'): Promise<void> => ipcRenderer.invoke('file:command', command).then(() => undefined),
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- answered by our own main process
  saveTemplate: (name: string): Promise<ActionResult> => ipcRenderer.invoke('template:save', name) as Promise<ActionResult>,
  createFromTemplate: (name: string): Promise<void> => ipcRenderer.invoke('template:create', name).then(() => undefined),
  answer: (askId: number, answer: string): Promise<void> => ipcRenderer.invoke('file:answer', askId, answer).then(() => undefined),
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

// Watching the screens from other devices: the switch, who is watching, and how to connect.
contextBridge.exposeInMainWorld('watch', {
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- answered by our own main process
  status: (): Promise<WatchStatus> => ipcRenderer.invoke('watch:status') as Promise<WatchStatus>,
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- answered by our own main process
  enable: (enabled: boolean, address?: string): Promise<WatchStatus> => ipcRenderer.invoke('watch:enable', enabled, address) as Promise<WatchStatus>,
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- answered by our own main process
  shareStage: (share: boolean): Promise<WatchStatus> => ipcRenderer.invoke('watch:share-stage', share) as Promise<WatchStatus>,
})

// The in-app assistant. A key only ever travels in, inside a connect command; views hold its last four characters.
contextBridge.exposeInMainWorld('assistant', {
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- answered by our own main process
  view: () => ipcRenderer.invoke('assistant:view') as Promise<AssistantView>,
  onView(listener) {
    const push = (_event: unknown, view: AssistantView) => listener(view)
    ipcRenderer.on('assistant:view', push)
    return () => {
      ipcRenderer.off('assistant:view', push)
    }
  },
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- answered by our own main process
  command: (command: AssistantCommand) => ipcRenderer.invoke('assistant:command', command) as Promise<CommandResult>,
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- answered by our own main process
  paste: () => ipcRenderer.invoke('assistant:paste') as Promise<string>,
} satisfies AssistantBridge)
