// Electron side of media and sound: the sb-media door, the hidden audio window, the open dialogs and their IPC.
// A thin adapter: the decisions are in media-show, media-scheme, media-import and audio-output.
import { createReadStream, readFileSync, existsSync } from 'node:fs'
import { writeAtomic } from '../saved'
import { open, stat } from 'node:fs/promises'
import { extname, isAbsolute, join } from 'node:path'
import { Readable } from 'node:stream'
import { app, BrowserWindow, dialog, ipcMain, protocol, type WebContents } from 'electron'
import { isOutputId, parseChoice, type AudioChoice, type AudioDevice } from '../../shared/audio'
import { fileRef, MEDIA_SCHEME, mediaUrl, type BackgroundSpec } from '../../shared/media'
import type { ActionResult } from '../../shared/model'
import { warn } from '../../shared/warn'
import type { CheckPorts } from '../check-service'
import type { Show } from '../outputs'
import { loadPage, securePreferences } from '../pages'
import { retry } from '../retry'
import { audioCue, audioMayUse, runAudio, type AudioOutputPort, type ChoiceStore } from './audio-output'
import { importOutcome, parseProbe, type ProbeResult } from './media-import'
import { slideDrop, referencedPaths } from './media-show'
import { themePaths } from '../designs'
import { musicCue } from './music'
import { toneCue, toneResponse, toneUrl } from './tone'
import { checkMedia, RelinkMedia } from './check-service'
import { byteRange, contentType, mediaExtensions as extensions, servedPath } from './media-scheme'

/** Call before the app is ready: the media scheme streams (video seeks) and allows CORS so WebGL may read frames. */
export function registerMediaScheme(): void {
  protocol.registerSchemesAsPrivileged([
    { scheme: MEDIA_SCHEME, privileges: { standard: true, secure: true, stream: true, supportFetchAPI: true, corsEnabled: true } },
  ])
}

let audioContents: WebContents | null = null

/** The permission rule for every window: only the audio window may use 'media' and speaker selection. */
export const mayUse = (contents: WebContents | null, permission: string): boolean =>
  audioMayUse(contents !== null && contents === audioContents, permission)

function choiceStore(): ChoiceStore {
  const file = join(app.getPath('userData'), 'preferences.json')
  const read = (): Record<string, unknown> => {
    try {
      if (!existsSync(file)) return {}
      // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- checked by parseChoice
      return JSON.parse(readFileSync(file, 'utf8')) as Record<string, unknown>
    } catch (error) {
      warn('preferences-read', error)
      return {}
    }
  }
  return {
    load: () => parseChoice(read()),
    save(choice: AudioChoice) {
      try {
        writeAtomic(file, JSON.stringify({ ...read(), audio: choice }, null, 2))
      } catch (error) {
        warn('preferences-write', error)
      }
    },
  }
}

const readable = async (path: string) => {
  const handle = await open(path, 'r')
  try {
    const info = await handle.stat()
    return info.isFile() && info.size > 0
  } finally { await handle.close() }
}

export function startMedia(control: BrowserWindow, show: Show): { check: CheckPorts['media']; stop: () => void } {
  const probing = new Set<string>()
  const allowed = (path: string) => probing.has(path) || path === show.state().logo?.path || referencedPaths(show.state().service).has(path) || themePaths(show.state().themes).has(path)

  protocol.handle(MEDIA_SCHEME, async (request) => {
    if (request.url === toneUrl) return toneResponse(request.headers.get('range'))
    const path = servedPath(request.url, allowed)
    if (!path) {
      console.warn('[screen-buddy] media-door blocked code=NOT_REFERENCED')
      return new Response(null, { status: 403 })
    }
    try {
      const { size } = await stat(path)
      const range = byteRange(request.headers.get('range'), size)
      const headers = { 'content-type': contentType(path), 'accept-ranges': 'bytes', 'access-control-allow-origin': '*' }
      const stream = (start: number, end: number) =>
        // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- a Node web stream is a valid body
        Readable.toWeb(createReadStream(path, { start, end })) as unknown as ReadableStream
      if (!range) return new Response(stream(0, size - 1), { status: 200, headers: { ...headers, 'content-length': String(size) } })
      return new Response(stream(range.start, range.end), {
        status: 206,
        headers: { ...headers, 'content-range': `bytes ${range.start}-${range.end}/${size}`, 'content-length': String(range.end - range.start + 1) },
      })
    } catch (error) {
      warn('media-door', error)
      return new Response(null, { status: 404 })
    }
  })

  // The audio window: hidden, sandboxed, allowed to play without a gesture. It owns all sound.
  const audioWindow = new BrowserWindow({
    show: false,
    webPreferences: { ...securePreferences('audio'), backgroundThrottling: false, autoplayPolicy: 'no-user-gesture-required' },
  })
  // Kept, because its last messages can arrive after the window is gone, and asking a destroyed window for it throws.
  const audioPage = audioWindow.webContents
  audioContents = audioPage
  loadPage(audioWindow, 'audio')

  let devices: AudioDevice[] = []
  /** The page died too often and stays down until Restart sound. */
  let stopped = false
  const deviceListeners = new Set<() => void>()
  const port: AudioOutputPort = {
    list: () => devices,
    stopped: () => stopped,
    onChange(listener) {
      deviceListeners.add(listener)
      return () => deviceListeners.delete(listener)
    },
  }
  const audio = runAudio(port, choiceStore())
  ipcMain.on('audio:devices', (event, list: unknown) => {
    if (event.sender !== audioPage || !Array.isArray(list)) return
    devices = list.flatMap((d: unknown) => {
      if (typeof d !== 'object' || d === null || !('deviceId' in d) || !('label' in d)) return []
      const { deviceId, label } = d
      return isOutputId(deviceId) && typeof label === 'string' ? [{ deviceId, label }] : []
    })
    stopped = false
    for (const listener of deviceListeners) listener()
  })

  // The plan lives here in main and follows the clock, so a page that comes back goes on where the sound should be now.
  const loadAudio = () => {
    if (!audioWindow.isDestroyed()) loadPage(audioWindow, 'audio')
  }
  const audioReload = retry(loadAudio)
  audioPage.on('render-process-gone', (_event, { reason }) => {
    if (audioWindow.isDestroyed()) return
    console.warn(`[screen-buddy] audio page failed code=${reason}`)
    if (audioReload.crashed()) return
    console.warn('[screen-buddy] audio page reload stopped code=CRASH_LOOP')
    // No page, no outputs: the operator sees that sound stopped, with Restart sound.
    devices = []
    stopped = true
    for (const listener of deviceListeners) listener()
  })

  let lastPlan = ''
  let audioError = false
  let musicError = false
  let tone: ReturnType<typeof toneCue> | null = null
  let toneTimer: ReturnType<typeof setTimeout> | undefined
  let toneFailed = false
  const audioView = () => ({ ...audio.view(), audioError, musicError,
    ...(tone ? { tone: 'playing' as const } : toneFailed ? { tone: 'failed' as const } : {}) })
  const sendAudioView = () => {
    if (!control.isDestroyed()) control.webContents.send('audio:view', audioView())
  }
  ipcMain.on('audio:failed', (event, url: unknown) => {
    if (event.sender !== audioPage || typeof url !== 'string') return
    if (tone && url === toneUrl) {
      toneFailed = true
      stopTone()
      return
    }
    const cueFailed = audioCue(show.state())?.url === url
    const musicFailed = musicCue(show.state())?.url === url
    if (!cueFailed && !musicFailed) return
    audioError ||= cueFailed
    musicError ||= musicFailed
    sendAudioView()
  })
  const sendPlan = () => {
    const { masterVolume } = audio.view()
    const plan = { cue: tone ?? audioCue(show.state(), masterVolume), music: musicCue(show.state(), masterVolume), ...audio.route() }
    const text = JSON.stringify(plan)
    if (text === lastPlan || audioWindow.isDestroyed()) return
    if (audioError || musicError) {
      audioError = false
      musicError = false
      sendAudioView()
    }
    lastPlan = text
    audioWindow.webContents.send('audio:plan', plan)
  }
  audioWindow.webContents.on('did-finish-load', () => {
    lastPlan = ''
    sendPlan()
  })
  function stopTone() {
    clearTimeout(toneTimer)
    tone = null
    sendPlan()
    sendAudioView()
  }
  const offShow = show.onChange(() => {
    if (tone && show.state().onAir) stopTone()
    else sendPlan()
  })
  // Never transfer an active tone to a different output.
  const offAudio = audio.onChange(() => {
    toneFailed = false
    stopTone()
  })

  // Import probe: the audio window tries to play the file; the door serves it only while it is being checked.
  let probeId = 0
  const waiting = new Map<number, (result: ProbeResult) => void>()
  ipcMain.on('audio:probed', (event, id: unknown, result: unknown) => {
    if (event.sender !== audioPage || typeof id !== 'number') return
    waiting.get(id)?.(parseProbe(result))
    waiting.delete(id)
  })
  const probe = (path: string): Promise<ProbeResult> => {
    probeId += 1
    const id = probeId
    probing.add(path)
    let timer: ReturnType<typeof setTimeout> | undefined
    return new Promise<ProbeResult>((resolve) => {
      waiting.set(id, resolve)
      // The audio window gives up after 10 s; if it never answers (not loaded, crashed), refuse the file.
      timer = setTimeout(() => {
        console.warn(`[screen-buddy] probe ${id} failed code=NO_ANSWER`)
        resolve({ ok: false, code: 'NO_ANSWER' })
      }, 15_000)
      audioWindow.webContents.send('audio:probe', { id, url: mediaUrl(path), kind: fileRef(path).kind })
    }).finally(() => {
      clearTimeout(timer)
      waiting.delete(id)
      probing.delete(path)
    })
  }

  const pickMedia = async (background = false): Promise<string | null> => {
    const filters = background
      ? [{ name: 'Images and videos', extensions: extensions.filter(ext => !contentType(ext).startsWith('audio/')) }]
      : [{ name: 'Images, videos and audio', extensions }]
    const result = await dialog.showOpenDialog(control, { properties: ['openFile'], filters })
    return result.canceled ? null : (result.filePaths[0] ?? null)
  }
  const cancelled: ActionResult = { ok: false, error: 'Import cancelled because another service opened.' }

  /** Both Finder drops and the native picker go through the same playback check (G7). */
  const importFile = async (path: string | null, then: (action: Extract<ReturnType<typeof importOutcome>, { action: unknown }>['action']) => ActionResult): Promise<ActionResult> => {
    if (!path) return { ok: true }
    const documentId = show.state().documentId
    if (!extensions.includes(extname(path).slice(1).toLowerCase())) {
      return { ok: false, error: 'Choose an image, video or audio file in a supported format.' }
    }
    try {
      const info = await stat(path)
      if (!info.isFile() || !info.size) return { ok: false, error: 'Choose a non-empty media file.' }
    } catch (error) {
      warn('media-import', error)
      return { ok: false, error: 'Could not read this file.' }
    }
    const outcome = importOutcome(path, await probe(path))
    if ('error' in outcome) return { ok: false, error: outcome.error }
    if (documentId !== show.state().documentId) return cancelled
    return then(outcome.action)
  }

  const denied = { ok: false, error: 'Use the control window.' }
  const isControl = (event: Electron.IpcMainInvokeEvent) =>
    event.sender === control.webContents && event.senderFrame === event.sender.mainFrame
  const check = (decode: boolean) => {
    const { service, documentId } = show.state()
    // Going live stops the rest: decoding must not compete with the show.
    const offAir = (path: string) => (show.state().onAir ? Promise.resolve(null) : probe(path))
    return checkMedia(service, readable, decode ? offAir : null, () => show.state().documentId === documentId)
  }
  ipcMain.handle('media:relink', async (event, oldPath: unknown) => {
    if (!isControl(event) || typeof oldPath !== 'string') return denied
    const { service, documentId, onAir } = show.state()
    if (onAir) return { ok: false, error: 'End the show before relinking media.' }
    if (!referencedPaths(service).has(oldPath)) return { ok: false, error: 'This file is no longer in the service.' }
    const kind = fileRef(oldPath).kind
    const result = await dialog.showOpenDialog(control, {
      title: 'Find replacement ' + kind,
      properties: ['openFile'],
      filters: [{ name: kind, extensions: extensions.filter(ext => contentType(ext).startsWith(kind + '/')) }],
    })
    if (result.canceled) return { ok: true }
    if (documentId !== show.state().documentId) return cancelled
    return importFile(result.filePaths[0] ?? null, action => show.act(new RelinkMedia(oldPath, action.file, action.duration)))
  })
  ipcMain.handle('media:add', async (event, toBin: unknown) =>
    isControl(event) ? importFile(await pickMedia(), action => show.act(toBin === true ? { ...action, type: 'add_to_bin' } : action)) : denied,
  )
  ipcMain.handle('media:drop-on-slide', async (event, path: unknown, itemId: unknown, slideId: unknown, confirmed: unknown): Promise<ActionResult> => {
    if (!isControl(event) || typeof itemId !== 'string' || typeof slideId !== 'string') return denied
    if (typeof path !== 'string' || !isAbsolute(path)) return { ok: false, error: 'Drop files from Finder.' }
    return importFile(path, (action) => {
      const drop = slideDrop(show.state(), action.file, itemId, slideId, confirmed === true)
      if (typeof drop === 'string') return { ok: false, error: drop }
      const placed = show.act(drop)
      return placed.ok ? show.act({ ...action, type: 'add_to_bin' }) : placed
    })
  })
  ipcMain.handle('media:drop', async (event, paths: unknown, toBin: unknown): Promise<ActionResult> => {
    if (event.sender !== control.webContents || event.senderFrame !== event.sender.mainFrame) return denied
    if (!Array.isArray(paths) || !paths.length) return { ok: false, error: 'Drop files from Finder.' }
    const documentId = show.state().documentId
    let firstError = ''
    let added = 0
    // Probe in Finder order and avoid opening multiple video decoders at once.
    for (const path of paths) {
      if (documentId !== show.state().documentId) return cancelled
      if (typeof path !== 'string' || !isAbsolute(path)) {
        firstError ||= 'Drop files from Finder.'
        continue
      }
      const result = await importFile(path, action => show.act(toBin === true ? { ...action, type: 'add_to_bin' } : action))
      if (result.ok) added++
      else if (!firstError) {
        const { name } = fileRef(path)
        firstError = result.error.startsWith(name + ':') ? result.error : name + ': ' + result.error
      }
    }
    return firstError ? { ok: false, error: `Added ${added} of ${paths.length}. ${firstError}` } : { ok: true }
  })
  ipcMain.handle('media:background', async (event, itemId: unknown, confirmed: unknown, dim: unknown = 0) => {
    if (!isControl(event)) return denied
    if (typeof dim !== 'number' || !(dim >= 0 && dim <= 0.8)) return { ok: false, error: 'Choose dimming between 0% and 80%.' }
    return importFile(await pickMedia(true), (action) => {
      if (action.file.kind === 'audio') return { ok: false, error: 'Choose an image or video for the background.' }
      if (show.state().onAir && confirmed !== true) {
        return { ok: false, error: 'The show went live. Choose the background again to apply it.' }
      }
      const spec: BackgroundSpec = { media: { type: 'media', ref: action.file }, dim }
      const set = show.act(itemId === undefined ? { type: 'set_default_background', spec } : { type: 'set_item_background', itemId, spec })
      return set.ok ? show.act({ ...action, type: 'add_to_bin' }) : set
    })
  })
  // Settings > Logo: the native picker names the file; the page can only ask, or take the logo away.
  ipcMain.handle('media:logo', async (event) => {
    if (!isControl(event)) return denied
    const result = await dialog.showOpenDialog(control, {
      properties: ['openFile'],
      filters: [{ name: 'Images', extensions: extensions.filter(ext => contentType(ext).startsWith('image/')) }],
    })
    return importFile(result.canceled ? null : (result.filePaths[0] ?? null), ({ file }) =>
      file.kind === 'image' ? show.act({ type: 'set_logo', file }) : { ok: false, error: 'Choose an image for the logo.' })
  })
  ipcMain.handle('audio:tone', (event, play: unknown): ActionResult => {
    if (!isControl(event) || typeof play !== 'boolean') return denied
    toneFailed = false
    if (!play) {
      stopTone()
      return { ok: true }
    }
    if (show.state().onAir) return { ok: false, error: 'End the show before testing sound.' }
    const { status, masterVolume } = audio.view()
    if (status !== 'ok' || !masterVolume) return { ok: false, error: 'Select an output and raise master volume.' }
    if (!tone) {
      tone = toneCue(masterVolume)
      toneTimer = setTimeout(stopTone, tone.duration * 1000 + 200)
      sendPlan()
      sendAudioView()
    }
    return { ok: true }
  })
  ipcMain.handle('audio:view', audioView)
  ipcMain.handle('audio:volume', (event, level: unknown) => isControl(event) ? audio.setMasterVolume(level) : denied)
  // It gets every try again, and plays only what the show's plan has playing now.
  ipcMain.handle('audio:restart', (event): ActionResult => {
    if (!isControl(event)) return denied
    if (stopped) {
      audioReload.stop()
      loadAudio()
    }
    return { ok: true }
  })
  ipcMain.handle('audio:choose', (event, deviceId: unknown) => isControl(event) ? audio.choose(deviceId) : denied)

  return {
    check,
    stop() {
      clearTimeout(toneTimer)
      audioReload.stop()
      offShow()
      offAudio()
      audio.stop()
      if (!audioWindow.isDestroyed()) audioWindow.destroy()
    },
  }
}
