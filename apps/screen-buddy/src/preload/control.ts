// Control window preload: the only door from the page to the show. It passes actions in and views out, nothing else.
import { contextBridge, ipcRenderer, webUtils } from 'electron'
import type { AssistantBridge, AssistantCommand, AssistantView, CommandResult } from '../shared/assistant'
import type { CheckView, FitQuestion, FontQuestion } from '../shared/check-service'
import type { SpellingSettings, SpellingView, Word } from '../shared/spelling'
import type { McpCopyField, McpStatus } from '../shared/mcp'
import type { WatchStatus } from '../shared/watch'
import type { Action, ActionResult } from '../shared/model'
import type { AudioView } from '../shared/audio'
import type { ControlView, MenuTarget } from '../shared/view'
import type { DeckRead } from '../shared/deck'
import type { NotesDoc } from '../shared/notes'
import type { SongFiles } from '../shared/song-import'
import type { Passage } from '../shared/passage'
import type { MacroInput, MacroRehearsal } from '../shared/macro'
import type { ScheduleRehearsal } from '../shared/schedule'
import type { UpdateEvent } from '../shared/update'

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
  relink: (path: string): Promise<ActionResult> => ipcRenderer.invoke('media:relink', path) as Promise<ActionResult>,
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- answered by our own main process
  add: (toBin = false): Promise<ActionResult> => ipcRenderer.invoke('media:add', toBin) as Promise<ActionResult>,
  // Only Electron can turn a dropped File into a native path. Keep it out of the page.
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- answered by our own main process
  drop: (files: File[], toBin = false): Promise<ActionResult> => ipcRenderer.invoke('media:drop', files.map(file => webUtils.getPathForFile(file)), toBin) as Promise<ActionResult>,
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- answered by our own main process
  dropOnSlide: (file: File, itemId: string, slideId: string, confirmed: boolean): Promise<ActionResult> => ipcRenderer.invoke('media:drop-on-slide', webUtils.getPathForFile(file), itemId, slideId, confirmed) as Promise<ActionResult>,
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- answered by our own main process
  background: (itemId: string | undefined, confirmed: boolean, dim: number): Promise<ActionResult> => ipcRenderer.invoke('media:background', itemId, confirmed, dim) as Promise<ActionResult>,
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- answered by our own main process
  logo: (): Promise<ActionResult> => ipcRenderer.invoke('media:logo') as Promise<ActionResult>,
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
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- answered by our own main process
  restartSound: (): Promise<ActionResult> => ipcRenderer.invoke('audio:restart') as Promise<ActionResult>,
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

// A finished PDF deck: the page draws it, main keeps the pictures and adds them to the service in one step.
contextBridge.exposeInMainWorld('deck', {
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- answered by our own main process
  readPicked: (): Promise<DeckRead> => ipcRenderer.invoke('deck:read-picked') as Promise<DeckRead>,
  start: (): Promise<void> => ipcRenderer.invoke('deck:start').then(() => undefined),
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- answered by our own main process
  page: (number: number, picture: Uint8Array): Promise<ActionResult> => ipcRenderer.invoke('deck:page', number, picture) as Promise<ActionResult>,
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- answered by our own main process
  add: (title: string, after: string | null): Promise<ActionResult> => ipcRenderer.invoke('deck:add', title, after) as Promise<ActionResult>,
})

// Song import: main shows the picker and reads the files; the page gets the songs back for review.
contextBridge.exposeInMainWorld('songs', {
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- answered by our own main process
  pick: (): Promise<SongFiles | null> => ipcRenderer.invoke('songs:pick') as Promise<SongFiles | null>,
})

// Scripture: main looks the passage up in the bundled Bible. The answer is the passage, or why there is none.
contextBridge.exposeInMainWorld('scripture', {
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- answered by our own main process
  find: (reference: string): Promise<Passage | string> => ipcRenderer.invoke('scripture:find', reference) as Promise<Passage | string>,
})

// Macros: what one would do now, worked out in main without touching the show.
contextBridge.exposeInMainWorld('macros', {
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- answered by our own main process
  rehearse: (macro: MacroInput): Promise<MacroRehearsal | null> => ipcRenderer.invoke('macros:rehearse', macro) as Promise<MacroRehearsal | null>,
})

// The schedule: one day of it, run on a copy of the show in main.
contextBridge.exposeInMainWorld('schedule', {
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- answered by our own main process
  rehearse: (date: string | null): Promise<ScheduleRehearsal | null> => ipcRenderer.invoke('schedule:rehearse', date) as Promise<ScheduleRehearsal | null>,
})

// The service file: the page asks, main shows the native pickers and writes (13.11). Answers to the control window's questions go back by id.
contextBridge.exposeInMainWorld('files', {
  command: (command: 'save' | 'saveAs' | 'retrySave' | 'open' | 'create' | 'sample'): Promise<void> => ipcRenderer.invoke('file:command', command).then(() => undefined),
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- answered by our own main process
  saveTemplate: (name: string): Promise<ActionResult> => ipcRenderer.invoke('template:save', name) as Promise<ActionResult>,
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- answered by our own main process
  renameTemplate: (from: string, to: string): Promise<ActionResult> => ipcRenderer.invoke('template:rename', from, to) as Promise<ActionResult>,
  deleteTemplate: (name: string): Promise<void> => ipcRenderer.invoke('template:delete', name).then(() => undefined),
  createFromTemplate: (name: string): Promise<void> => ipcRenderer.invoke('template:create', name).then(() => undefined),
  answer: (askId: number, answer: string): Promise<void> => ipcRenderer.invoke('file:answer', askId, answer).then(() => undefined),
})

// Menu items that open something in the page.
contextBridge.exposeInMainWorld('menu', {
  onOpen(listener: (what: MenuTarget) => void): void {
    ipcRenderer.on('menu:open', (_event, what: MenuTarget) => listener(what))
  },
})

// App updates: main checks, downloads and installs; the page shows the card.
contextBridge.exposeInMainWorld('updates', {
  checkForUpdates: (): Promise<void> => ipcRenderer.invoke('update:check').then(() => undefined),
  downloadUpdate: (): Promise<void> => ipcRenderer.invoke('update:download').then(() => undefined),
  installUpdate: (): Promise<void> => ipcRenderer.invoke('update:install').then(() => undefined),
  onUpdate(listener: (event: UpdateEvent) => void): () => void {
    const push = (_event: unknown, update: UpdateEvent) => listener(update)
    ipcRenderer.on('update:event', push)
    return () => {
      ipcRenderer.off('update:event', push)
    }
  },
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

// Spelling (spec 12): the page sends a text and gets its misspelled words back. The dictionaries stay in main.
contextBridge.exposeInMainWorld('spelling', {
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- answered by our own main process
  view: (): Promise<SpellingView> => ipcRenderer.invoke('spelling:view') as Promise<SpellingView>,
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- answered by our own main process
  check: (text: string): Promise<Word[]> => ipcRenderer.invoke('spelling:check', text) as Promise<Word[]>,
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- answered by our own main process
  suggest: (word: string): Promise<string[]> => ipcRenderer.invoke('spelling:suggest', word) as Promise<string[]>,
  set: (change: Partial<Omit<SpellingSettings, 'words'>>): Promise<void> => ipcRenderer.invoke('spelling:set', change).then(() => undefined),
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- answered by our own main process
  add: (word: string): Promise<boolean> => ipcRenderer.invoke('spelling:add', word) as Promise<boolean>,
  remove: (word: string): Promise<void> => ipcRenderer.invoke('spelling:remove', word).then(() => undefined),
  ignore: (word: string): Promise<void> => ipcRenderer.invoke('spelling:ignore', word).then(() => undefined),
  onChange(listener: (view: SpellingView) => void): void {
    ipcRenderer.on('spelling:changed', (_event, view: SpellingView) => listener(view))
  },
})

// Check service (spec 12.5): main runs the pass; the page shows it, and measures slide text and looks for fonts when main asks.
contextBridge.exposeInMainWorld('check', {
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- answered by our own main process
  view: (): Promise<CheckView> => ipcRenderer.invoke('check:view') as Promise<CheckView>,
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- answered by our own main process
  run: (): Promise<CheckView> => ipcRenderer.invoke('check:run') as Promise<CheckView>,
  onView(listener: (view: CheckView) => void): void {
    ipcRenderer.on('check:view', (_event, view: CheckView) => listener(view))
  },
  onMeasure(listener: (question: FitQuestion) => void): void {
    ipcRenderer.on('check:measure', (_event, question: FitQuestion) => listener(question))
  },
  onFonts(listener: (question: FontQuestion) => void): void {
    ipcRenderer.on('check:fonts', (_event, question: FontQuestion) => listener(question))
  },
  answered: (id: number, answers: boolean[]): void => ipcRenderer.send('check:answered', id, answers),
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
