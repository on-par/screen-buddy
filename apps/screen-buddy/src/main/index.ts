import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { readFile, stat } from 'node:fs/promises'
import { basename } from 'node:path'
import { portableFilter, presentationFiles } from './file-menu'
import { findPassage } from './bible'
import { helpMenu } from './help-menu'
import { controlMcp } from './mcp'
import { startAssistant } from './assistant/assistant-main'
import { app, autoUpdater as squirrel, BrowserWindow, clipboard, dialog, ipcMain, Menu, powerSaveBlocker, shell, type WebContents } from 'electron'
import electronUpdater from 'electron-updater'
import { autoUpdates, mayUpdate } from './auto-updater'
import type { DisplayProvider } from './displays'
import { electronDisplays } from './electron-displays'
import { fileDisplays } from './file-displays'
import { keepWarnings, logFilePath, logWriter, thrownAt } from './log-file'
import { outputWindows } from './output-window'
import { runShow } from './outputs'
import { loadPage, securePreferences } from './pages'
import { retry } from './retry'
import { workspaceFiles } from './saved'
import { SAMPLE_NAME } from './sample-service'
import { EXTENSION } from './service-file'
import { readServiceFile, serviceSession } from './service-session'
import { emptyService } from './songs'
import { blockerNeeded, type Blocker } from './stay-awake'
import { startSpelling } from './spelling-main'
import { clock, testSeam } from './test-seam'
import { isDate } from '../shared/schedule'
import type { MenuTarget } from '../shared/view'
import { warn } from '../shared/warn'
import { loopback, watchServer } from './watch'
import { mayUse as mediaMayUse, registerMediaScheme, startMedia } from './media/media-main'
import { deckImport } from './media/deck-import'
import { pageMayDesign } from './designs'
import { pageMayAct } from './media/media-show'
import { readNotes, type NotesRead } from './notes-read'
import { DECK_MESSAGE, isPdf, MAX_DECK_BYTES } from '../shared/deck'
import { checkNotesFile, NOTES_MESSAGE } from '../shared/notes'
import { readSongFiles } from './song-files'
import { SONG_EXTENSIONS, type SongFiles } from '../shared/song-import'

const seam = testSeam(process.env, app.isPackaged)
keepWarnings(console, logWriter(logFilePath(app), app.getVersion()))
// Electron shows a native dialog for an uncaught main-process error, which could cover the show. The show goes on; the log says where it was.
process.on('uncaughtException', (error) => warn(`main-uncaught${thrownAt(error)}`, error))
process.on('unhandledRejection', (error) => warn(`main-rejection${thrownAt(error)}`, error))
registerMediaScheme()
// The control window: the one page allowed to list this Mac's fonts (Beckett Q-U).
let controlContents: WebContents | null = null
/** The one permission rule: local fonts for the control window, media and speaker selection for the audio window (ADR-005). */
const mayUse = (contents: WebContents | null, permission: string): boolean =>
  (permission === 'local-fonts' && contents !== null && contents === controlContents) || mediaMayUse(contents, permission)

/** A menu click that may be async: a failure is one warn line. */
const run = (what: () => unknown) => () => void Promise.resolve(what()).catch((error: unknown) => warn('file-menu', error))

function start(): void {
  // A packaged app takes its icon from build/icon.icns; in dev, show the same icon in the Dock.
  if (!app.isPackaged) app.dock?.setIcon(join(import.meta.dirname, '../../build/icon-1024.png'))
  // Headless e2e runs (test seam): no Dock icon, no focus taken, no window shown.
  if (seam.headless && process.platform === 'darwin') app.setActivationPolicy('accessory')
  const displays: DisplayProvider = seam.fakeDisplaysPath ? fileDisplays(seam.fakeDisplaysPath) : electronDisplays
  const outputs = outputWindows(seam.fakeDisplaysPath !== null, seam.headless)

  // macOS keeps a window within its screen (enableLargerThanScreen is off), so no display lookup is needed here.
  const control = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 1200,
    minHeight: 800,
    title: 'Screen Buddy',
    show: false,
    backgroundColor: '#0B0C0F',
    webPreferences: { ...securePreferences('control'), backgroundThrottling: !seam.headless },
  })
  controlContents = control.webContents
  if (!seam.headless) control.once('ready-to-show', () => control.show())
  const comeForward = () => {
    if (control.isDestroyed() || seam.headless) return
    if (control.isMinimized()) control.restore()
    control.show()
    control.focus()
  }
  app.on('second-instance', comeForward)
  // The operator display is the one the control window is on: it opens on the primary display, then follows the window.
  // The library and workspace are written after every change; the service lives in its .screenbuddy file (13.11).
  const folder = app.getPath('userData')
  // First run: nothing in the data folder yet. Check before reading can set a damaged file aside.
  const firstRun = !['service.json', 'service.json.bad', 'songs.json', 'workspace.json', 'preferences.json', 'recovery']
    .some((name) => existsSync(join(folder, name)))
  const files = workspaceFiles(folder)
  const show = runShow(displays, outputs, control, emptyService(), clock(seam.nowStart), files.appStyle, files.screens, files.library, readServiceFile, files.lowerThirds, files.themes)
  const notice = (text: string) => show.setFile({ notice: { id: (show.state().notice?.id ?? 0) + 1, text } })
  const media = startMedia(control, show)
  const spelling = startSpelling(control, show, media.check)
  const assistant = startAssistant(control, show, folder, seam.assistantScript)
  const mcp = controlMcp(assistant.clientDoor, spelling.check, app.getVersion())
  const isControl = (event: Electron.IpcMainInvokeEvent) =>
    event.sender === controlContents && event.senderFrame === event.sender.mainFrame
  ipcMain.handle('mcp:status', event => isControl(event) ? mcp.status() : { enabled: false, addresses: [] })
  ipcMain.handle('mcp:enable', (event, enabled: unknown, address: unknown) =>
    isControl(event) && typeof enabled === 'boolean' && (address === undefined || typeof address === 'string')
      ? mcp.enable(enabled, address) : { enabled: false, addresses: [] })
  ipcMain.handle('mcp:copy', async (event, field: unknown) => {
    if (!isControl(event)) return false
    const value = mcp.credential(field)
    if (!value) return false
    await clipboard.writeText(value)
    return true
  })
  // Watching from other devices: view-only, and off at every start. Tests use this Mac's own address.
  const watch = watchServer(show, (screenId) => outputs.capture(screenId), seam.outputHook ? loopback : undefined)
  ipcMain.handle('watch:status', event => isControl(event) ? watch.status() : null)
  ipcMain.handle('watch:enable', (event, enabled: unknown, address: unknown) =>
    isControl(event) && typeof enabled === 'boolean' && (address === undefined || typeof address === 'string')
      ? watch.enable(enabled, address) : null)
  ipcMain.handle('watch:share-stage', (event, share: unknown) =>
    isControl(event) && typeof share === 'boolean' ? watch.shareStage(share) : null)
  // The show lives here in main: the outputs stay as they are, and the page comes back to the show as it is now.
  const controlPage = retry(() => {
    if (!control.isDestroyed()) loadPage(control, 'control')
  })
  control.webContents.on('render-process-gone', (_event, { reason }) => {
    // Their switches are in this page, and each start has new keys: only the operator turns them on again.
    const off = [...(mcp.status().enabled ? ['MCP'] : []), ...(watch.status().enabled ? ['Watch'] : [])]
    if (off.length) notice(`This window restarted. Now off: ${off.join(' and ')}. Turn on again what you need.`)
    mcp.stop()
    watch.stop()
    if (control.isDestroyed()) return
    console.warn(`[screen-buddy] control page failed code=${reason}`)
    if (!controlPage.crashed()) console.warn('[screen-buddy] control page reload stopped code=CRASH_LOOP')
  })
  show.setFile({ recent: files.recent, logo: files.logo, scheduleLog: files.scheduleLog })
  // The first run previews the sample service, as an untouched new service (not unsaved work).
  if (firstRun) show.act({ type: 'create_service', name: SAMPLE_NAME, sample: true })
  const offSave = show.onChange(() => files.save(show.state()))
  // The operator's door: quitting while live ends the show, and that belongs in the Activity log.
  const session = serviceSession(assistant.operatorDoor, folder, files.legacy(), () => app.quit())
  const presentations = presentationFiles(control, show, session)
  const title = () => {
    if (control.isDestroyed()) return
    control.setTitle(`${app.name} – ${session.title()}`)
    control.setDocumentEdited(session.dirty())
  }
  // The title is set here, not by the page.
  control.on('page-title-updated', (event) => event.preventDefault())
  const offTitle = show.onChange(title)
  const filters = [{ name: 'Screen Buddy service', extensions: [EXTENSION] }]
  const saveAs = async () => {
    const answer = await dialog.showSaveDialog(control, { defaultPath: session.name() + '.' + EXTENSION, filters })
    if (!answer.canceled && answer.filePath) session.save(answer.filePath)
  }
  const commands = {
    save: async () => {
      if (session.hasFile()) session.save()
      else await saveAs()
    },
    retrySave: async () => {
      if (!session.retrySave()) await saveAs()
    },
    saveAs,
    open: async () => {
      const answer = await dialog.showOpenDialog(control, { properties: ['openFile'], filters: [...filters, portableFilter] })
      const [path] = answer.filePaths
      if (!answer.canceled && path) await presentations.openFile(path)
    },
    create: () => session.create(),
    sample: () => session.openSample(),
  }
  const openInPage = (what: MenuTarget) => () => {
    if (!control.isDestroyed()) control.webContents.send('menu:open', what)
  }
  // Updates (ADR-014). Reading `electronUpdater.autoUpdater` builds the real updater, so only the packaged app does.
  const updates = mayUpdate(process.env, app.isPackaged) ? autoUpdates({
    updater: electronUpdater.autoUpdater,
    squirrel,
    currentVersion: app.getVersion(),
    send: (event) => {
      if (!control.isDestroyed()) control.webContents.send('update:event', event)
    },
    installFailed: () => {
      if (control.isDestroyed()) app.quit()
    },
  }) : null
  const quitUnlessInstalling = () => {
    // Quitting before Squirrel does would install the update but not reopen the app.
    if (!updates?.installing()) app.quit()
  }
  app.on('window-all-closed', quitUnlessInstalling)
  ipcMain.handle('update:check', (event) => isControl(event) ? updates?.checkForUpdates(false) : undefined)
  ipcMain.handle('update:download', (event) => isControl(event) ? updates?.downloadUpdate() : undefined)
  ipcMain.handle('update:install', (event) => {
    if (isControl(event) && updates?.ready() && session.mayQuit(updates.installUpdate)) updates.installUpdate()
  })
  // The shortcuts are the page's (App.tsx), so they work the same in tests; the menu only shows them.
  Menu.setApplicationMenu(Menu.buildFromTemplate([
    {
      label: app.name,
      submenu: [
        { role: 'about' },
        { label: 'Check for Updates…', enabled: updates !== null, click: run(() => updates?.checkForUpdates(false)) },
        { type: 'separator' },
        { label: 'Settings…', accelerator: 'CmdOrCtrl+,', registerAccelerator: false, click: openInPage('settings') },
        { type: 'separator' },
        { role: 'services' },
        { type: 'separator' },
        { role: 'hide' },
        { role: 'hideOthers' },
        { role: 'unhide' },
        { type: 'separator' },
        { role: 'quit' },
      ],
    },
    {
      label: 'File',
      submenu: [
        { label: 'New Service', accelerator: 'CmdOrCtrl+N', registerAccelerator: false, click: run(commands.create) },
        { label: 'Open…', accelerator: 'CmdOrCtrl+O', registerAccelerator: false, click: run(commands.open) },
        { label: 'Open Sample Service', click: run(commands.sample) },
        { label: 'Export Portable Presentation…', click: run(presentations.exportFile) },
        { type: 'separator' },
        { label: 'Save', accelerator: 'CmdOrCtrl+S', registerAccelerator: false, click: run(commands.save) },
        { label: 'Save As…', accelerator: 'Shift+CmdOrCtrl+S', registerAccelerator: false, click: run(commands.saveAs) },
      ],
    },
    { role: 'editMenu' },
    {
      label: 'View',
      submenu: [
        { label: 'Media Bin', accelerator: 'Shift+CmdOrCtrl+M', registerAccelerator: false, click: openInPage('media') },
        { type: 'separator' },
        { role: 'reload' },
        { role: 'forceReload' },
        { role: 'toggleDevTools' },
        { type: 'separator' },
        { role: 'resetZoom' },
        { role: 'zoomIn' },
        { role: 'zoomOut' },
        { type: 'separator' },
        { role: 'togglefullscreen' },
      ],
    },
    { role: 'windowMenu' },
    helpMenu({
      openExternal: (url) => shell.openExternal(url),
      reveal: (path) => shell.showItemInFolder(path),
      openFile: (path) => shell.openPath(path),
      exists: existsSync,
      shortcuts: openInPage('shortcuts'),
      notice,
    }, {
      log: logFilePath(app),
      notices: join(app.isPackaged ? process.resourcesPath : join(import.meta.dirname, '../../resources'), 'THIRD_PARTY_NOTICES.txt'),
    }),
  ]))
  // The page's keys (⌘S, ⌘O, ⌘N) and its dialog answers. The page never names a path: the native pickers live here.
  ipcMain.handle('file:command', (_event, command: unknown) => {
    if (command === 'save' || command === 'saveAs' || command === 'retrySave' || command === 'open' || command === 'create' || command === 'sample') return commands[command]()
    console.warn('[screen-buddy] file-command blocked code=UNKNOWN_COMMAND')
    return undefined
  })
  ipcMain.handle('file:answer', (_event, askId: unknown, answer: unknown) => {
    if (typeof askId === 'number' && typeof answer === 'string') session.answer(askId, answer)
  })
  ipcMain.handle('template:save', (event, name: unknown) =>
    isControl(event) && typeof name === 'string' ? session.saveTemplate(name) : { ok: false, error: 'Use the control window.' })
  ipcMain.handle('template:rename', (event, from: unknown, to: unknown) =>
    isControl(event) && typeof from === 'string' && typeof to === 'string' ? session.renameTemplate(from, to) : { ok: false, error: 'Use the control window.' })
  ipcMain.handle('template:delete', (event, name: unknown) => {
    if (isControl(event) && typeof name === 'string') session.deleteTemplate(name)
  })
  ipcMain.handle('template:create', (event, name: unknown) => {
    if (isControl(event) && typeof name === 'string') session.createFromTemplate(name)
  })
  // Spec 13.4: quitting or closing the window while live, or with unsaved work, asks first.
  const beforeQuit = (event: { preventDefault(): void }) => {
    if (!session.mayQuit()) event.preventDefault()
  }
  app.on('before-quit', beforeQuit)
  control.on('close', beforeQuit)
  // On macOS 'moved' fires all through a drag, so wait for the window to settle before judging where it landed.
  let settle: ReturnType<typeof setTimeout> | undefined
  control.on('moved', () => {
    clearTimeout(settle)
    settle = setTimeout(() => show.controlMoved(), 250)
  })

  // The control window's door to the action layer. A later API door calls the same `show.act`.
  ipcMain.handle('show:view', () => show.view())
  ipcMain.handle('show:act', (_event, action: unknown) => {
    // The page opens files only through the native picker (file:command), never by naming a path.
    if (typeof action === 'object' && action !== null && 'type' in action && action.type === 'open_service') return { ok: false, error: 'Open a service with Open.' }
    return pageMayAct(action, show.state().service) && pageMayDesign(action, show.state()) ? assistant.operatorDoor.act(action) : { ok: false, error: 'Add media with Add media.' }
  })
  // Notes import (spec 9.1): the native picker or a dropped file's bytes; main reads, the page reviews, only Add changes the show.
  let picked: string | null = null
  ipcMain.handle('notes:pick', async (event) => {
    if (event.sender !== control.webContents) return null
    const result = await dialog.showOpenDialog(control, {
      properties: ['openFile'],
      filters: [{ name: 'Notes', extensions: ['docx', 'pdf', 'md', 'txt'] }],
    })
    picked = result.canceled ? null : (result.filePaths[0] ?? null)
    return picked ? basename(picked) : null
  })
  ipcMain.handle('notes:read-picked', async (event): Promise<NotesRead> => {
    // The file stays picked: the operator may try a PDF as notes, then as finished slides.
    const path = picked
    if (event.sender !== control.webContents || !path) return { ok: false, error: 'Choose a file first.' }
    try {
      const checked = checkNotesFile(path, (await stat(path)).size)
      if (checked === NOTES_MESSAGE.unsupported || checked === NOTES_MESSAGE.tooBig) return { ok: false, error: checked }
      return await readNotes(basename(path), new Uint8Array(await readFile(path)))
    } catch (error) {
      warn('notes-read', error)
      return { ok: false, error: NOTES_MESSAGE.cantOpen }
    }
  })
  ipcMain.handle('notes:read', (event, name: unknown, bytes: unknown): Promise<NotesRead> | NotesRead => {
    if (event.sender !== control.webContents || typeof name !== 'string' || !(bytes instanceof Uint8Array)) {
      return { ok: false, error: 'Use the control window.' }
    }
    return readNotes(basename(name), bytes)
  })
  // A finished PDF deck (issue 15): the page draws the picked PDF, main keeps the pictures and adds them.
  const deck = deckImport(join(folder, 'deck-pages'), show)
  const notControl = { ok: false, error: 'Use the control window.' }
  ipcMain.handle('deck:read-picked', async (event) => {
    if (!isControl(event)) return notControl
    if (!picked || !isPdf(picked)) return { ok: false, error: 'Choose a PDF first.' }
    try {
      if ((await stat(picked)).size > MAX_DECK_BYTES) return { ok: false, error: DECK_MESSAGE.tooBig }
      return { ok: true, bytes: new Uint8Array(await readFile(picked)) }
    } catch (error) {
      warn('deck-read', error)
      return { ok: false, error: DECK_MESSAGE.cantOpen }
    }
  })
  ipcMain.handle('deck:start', (event) => isControl(event) ? deck.start() : undefined)
  ipcMain.handle('deck:page', (event, number: unknown, picture: unknown) => isControl(event) ? deck.page(number, picture) : notControl)
  ipcMain.handle('deck:add', (event, name: unknown, after: unknown) => isControl(event) ? deck.add(name, after) : notControl)
  // Song import: the native picker; main reads, the page reviews, only `import_songs` changes the library.
  ipcMain.handle('songs:pick', async (event): Promise<SongFiles | null> => {
    if (!isControl(event)) return null
    const result = await dialog.showOpenDialog(control, {
      properties: ['openFile', 'multiSelections'],
      filters: [{ name: 'ProPresenter text or SongSelect', extensions: SONG_EXTENSIONS }],
    })
    return result.canceled ? null : readSongFiles(result.filePaths, show.state().library)
  })
  // Scripture preview: reads the bundled text and changes nothing; Add sends `add_scripture`.
  ipcMain.handle('scripture:find', (event, reference: unknown) =>
    isControl(event) && typeof reference === 'string' ? findPassage(reference) : 'Use the control window.')
  // Trying a macro changes nothing; saving and running are actions.
  ipcMain.handle('macros:rehearse', (event, macro: unknown) => isControl(event) ? show.rehearse(macro) : null)
  ipcMain.handle('schedule:rehearse', (event, date: unknown) => isControl(event) ? show.rehearseDay(isDate(date) ? date : null) : null)
  if (seam.outputHook) {
    Object.assign(globalThis, { screenBuddyE2E: { outputs: () => outputs.reports() } })
  }
  let awake: { id: number; blocker: Blocker } | null = null
  const stayAwake = () => {
    const blocker = blockerNeeded(show)
    if (blocker === (awake?.blocker ?? null)) return
    const before = awake
    awake = blocker && { id: powerSaveBlocker.start(blocker), blocker }
    if (before) powerSaveBlocker.stop(before.id)
  }
  const offAwake = show.onChange(stayAwake)
  const unsubscribe = show.onChange(() => {
    if (!control.isDestroyed()) control.webContents.send('show:view', show.view())
  })
  loadPage(control, 'control')
  control.webContents.once('did-finish-load', () => {
    session.start()
  presentations.listen()
    title()
    void updates?.checkForUpdates(true)
  })

  control.on('closed', () => {
    clearTimeout(settle)
    controlPage.stop()
    unsubscribe()
    offAwake()
    if (awake) powerSaveBlocker.stop(awake.id)
    mcp.stop()
    assistant.stop()
    watch.stop()
    spelling.stop()
    media.stop()
    offSave()
    offTitle()
    session.ended()
    presentations.stop()
    session.stop()
    app.off('before-quit', beforeQuit)
    app.off('second-instance', comeForward)
    show.stop()
    quitUnlessInstalling()
  })
}

// The app only shows its own pages: no navigation, no new windows, and no permission grants except those in `mayUse`.
app.on('web-contents-created', (_event, contents) => {
  contents.on('will-navigate', (event) => {
    event.preventDefault()
    console.warn('[screen-buddy] navigate blocked code=NAVIGATION_DENIED')
  })
  contents.setWindowOpenHandler(() => {
    console.warn('[screen-buddy] window-open blocked code=WINDOW_OPEN_DENIED')
    return { action: 'deny' }
  })
  contents.session.setPermissionRequestHandler((requester, permission, callback) => {
    const granted = mayUse(requester, permission)
    if (!granted) console.warn(`[screen-buddy] permission ${permission} blocked code=PERMISSION_DENIED`)
    callback(granted)
  })
  contents.session.setPermissionCheckHandler((requester, permission) => mayUse(requester, permission))
})

// Two copies would write the same data folder and recovery file: the second one hands over to the first and quits.
// The lock belongs to the data folder, so e2e runs with folders of their own do not meet.
if (app.requestSingleInstanceLock()) {
  app
    .whenReady()
    .then(start)
    .catch((error: unknown) => {
      warn('app-start', error)
      app.exit(1)
    })
} else app.quit()
