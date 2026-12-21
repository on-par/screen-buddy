// Saving (spec 13.11, slice 2): the service and the all-songs style, kept in one JSON file in the app's data folder.
// It is written after every change and read at start. Nothing in it is trusted: a file that does not check out is
// set aside as `<file>.bad` and the app starts empty.
import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { isOpacity, type Item, type MediaRef, type Screen, type Service, type SongItem } from '../shared/model'
import { isVideoEnd, type MediaItem } from '../shared/media'
import { parseStyle, type LyricStyle } from '../shared/style'
import { isFile, isSpec } from './media/media-show'
import type { ShowState } from './show'
import { countdownTime, emptyService } from './songs'
import { warn } from '../shared/warn'

const VERSION = 1

export interface Saved {
  service: Service
  appStyle: LyricStyle
}

/** The file's text. Only what the operator built is kept: nothing is live after a relaunch. */
export function savedText(state: Pick<ShowState, 'service' | 'appStyle'>): string {
  const { name, items, style, defaultBackground, transition } = state.service
  const layerOpacity = Object.fromEntries(state.service.layers.map(layer => [layer.kind, layer.opacity]))
  return JSON.stringify({ version: VERSION, service: { name, items, style, defaultBackground, transition, layerOpacity }, appStyle: state.appStyle })
}

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null
const isText = (value: unknown): value is string => typeof value === 'string'
const isTextList = (value: unknown): value is string[] => Array.isArray(value) && value.every(isText)
const listOf = <T>(value: unknown, check: (v: unknown) => v is T): value is T[] => Array.isArray(value) && value.every(check)
const isStyle = (value: unknown): value is LyricStyle | undefined => value === undefined || typeof parseStyle(value) !== 'string'
const LINES: unknown[] = [1, 2, 3, 4]
const isMediaRef = (value: unknown): value is MediaRef =>
  (isFile(value) && value.kind !== 'audio') || (isRecord(value) && value['type'] === 'builtin' && value['id'] === 'aurora')

const isTextSlide = (value: unknown): boolean =>
  isRecord(value) &&
  isText(value['id']) &&
  typeof value['edited'] === 'boolean' &&
  isRecord(value['content']) &&
  value['content']['type'] === 'text' &&
  isTextList(value['content']['lines'])

const isSection = (value: unknown): value is { id: string } =>
  isRecord(value) && isText(value['id']) && isText(value['name']) && Array.isArray(value['slides']) && value['slides'].every(isTextSlide)

function isSong(value: Record<string, unknown>): boolean {
  const { title, linesPerSlide, sections, arrangement, themeId, background, style } = value
  const credit = value['credit']
  if (credit !== undefined && (!isRecord(credit) || !isText(credit['title']) || !isText(credit['subtitle']))) return false
  if (value['libraryId'] !== undefined && !isText(value['libraryId'])) return false
  if (!isText(title) || !isText(themeId) || (value['kind'] === 'song' && !LINES.includes(linesPerSlide))) return false
  if (!listOf(sections, isSection) || !isTextList(arrangement)) return false
  const ids = new Set(sections.map((s) => s.id))
  return arrangement.every((id) => ids.has(id)) && (background === undefined || isMediaRef(background) || isSpec(background)) && isStyle(style)
}

const isMediaSlide = (value: unknown): boolean => {
  if (!isRecord(value) || !isText(value['id']) || typeof value['edited'] !== 'boolean') return false
  const { content, video, duration, fit } = value
  if (fit !== undefined && fit !== 'fit' && fit !== 'fill') return false
  if (!isRecord(content) || content['type'] !== 'media' || !isFile(content['media'])) return false
  if (content['media'].kind === 'audio' && (!video || typeof duration !== 'number' || !Number.isFinite(duration) || duration <= 0)) return false
  const videoOk =
    video === undefined ||
    (isRecord(video) && (video['end'] === undefined || (content['media'].kind === 'video' && isVideoEnd(video['end']))) &&
      typeof video['sound'] === 'boolean' && typeof video['volume'] === 'number' && video['volume'] >= 0 && video['volume'] <= 1)
  return videoOk && (duration === undefined || (typeof duration === 'number' && Number.isFinite(duration) && duration >= 0))
}

const isMedia = (value: Record<string, unknown>): value is Record<string, unknown> & MediaItem =>
  isText(value['title']) && typeof value['loop'] === 'boolean' && Array.isArray(value['slides']) && value['slides'].length > 0 && value['slides'].every(isMediaSlide)

function isItem(value: unknown): value is Item {
  if (!isRecord(value) || !isText(value['id'])) return false
  switch (value['kind']) {
    case 'countdown': {
      const time = countdownTime(value['seconds'], value['until'])
      return isText(value['title']) && time !== null && value['mode'] === time.mode
    }
    case 'text':
    case 'song': return isSong(value)
    case 'media': return isMedia(value)
    default: return false
  }
}

/** The saved service, or why the file can't be used (a short code for the warn line). */
export function parseSaved(text: string): Saved | string {
  let data: unknown
  try {
    data = JSON.parse(text)
  } catch {
    return 'BAD_JSON'
  }
  if (!isRecord(data) || data['version'] !== VERSION) return 'BAD_VERSION'
  const { service, appStyle } = data
  if (!isRecord(service) || !isText(service['name']) || !listOf(service['items'], isItem)) return 'BAD_SERVICE'
  const { name, items, style, defaultBackground } = service
  const transition = service['transition']
  const fade = isRecord(transition) && transition['kind'] === 'fade' && typeof transition['seconds'] === 'number' &&
    transition['seconds'] >= 0 && transition['seconds'] <= 2 ? { kind: 'fade' as const, seconds: transition['seconds'] } : null
  if (new Set(items.map((i) => i.id)).size !== items.length) return 'BAD_SERVICE'
  if (!isStyle(style) || (defaultBackground !== undefined && !isSpec(defaultBackground)) || !isStyle(appStyle)) return 'BAD_STYLE'
  const base = emptyService()
  if (service.layerOpacity !== undefined) {
    if (!isRecord(service.layerOpacity)) return 'BAD_STYLE'
    for (const layer of base.layers) {
      const opacity = service.layerOpacity[layer.kind]
      if (!isOpacity(opacity)) return 'BAD_STYLE'
      layer.opacity = opacity
    }
  }
  return {
    service: { ...base, name, items, ...(fade && { transition: fade }), ...(style ? { style } : {}), ...(defaultBackground ? { defaultBackground } : {}) },
    appStyle: appStyle ?? {},
  }
}

function isScreen(value: unknown): value is Screen {
  if (!isRecord(value)) return false
  const { id, name, layout, target } = value
  if (!isText(id) || !isText(name) || !name.trim() || (layout !== 'full' && layout !== 'stage') || !isRecord(target)) return false
  if (target['type'] === 'window') return true
  const key = target['displayKey']
  return target['type'] === 'display' && isRecord(key) && isText(key['id']) && isText(key['label']) &&
    typeof key['width'] === 'number' && typeof key['height'] === 'number'
}

function readScreens(path: string): Screen[] {
  if (!existsSync(path)) return []
  try {
    const data: unknown = JSON.parse(readFileSync(path, 'utf8'))
    const screens = isRecord(data) && data['screens']
    const names = new Set<string>()
    const displays = new Set<string>()
    if (listOf(screens, isScreen) && screens.every((screen, i) => {
      const name = screen.name.toLowerCase()
      if (screen.id !== `screen-${i + 1}` || names.has(name)) return false
      names.add(name)
      if (screen.target.type === 'window') return true
      const { id } = screen.target.displayKey
      if (displays.has(id)) return false
      displays.add(id)
      return true
    })) return screens
    console.warn('[screen-buddy] workspace-read failed code=BAD_SCREENS')
  } catch (error) {
    warn('workspace-read', error)
  }
  return []
}

export function writeAtomic(path: string, text: string): void {
  writeFileSync(`${path}.tmp`, text)
  renameSync(`${path}.tmp`, path)
}

function readLibrary(path: string): SongItem[] | null {
  if (!existsSync(path)) return []
  try {
    const data: unknown = JSON.parse(readFileSync(path, 'utf8'))
    if (listOf(data, (v): v is SongItem => isItem(v) && v.kind === 'song') &&
        data.every((song, index) => song.id === 'library-' + (index + 1))) return data
    console.warn('[screen-buddy] library-read failed code=BAD_LIBRARY')
  } catch (error) {
    warn('library-read', error)
    if (!(error instanceof SyntaxError)) return null
  }
  try {
    const backup = path + '.bad'
    renameSync(path, existsSync(backup) ? backup + '-' + Date.now() : backup)
    return []
  } catch (error) {
    warn('library-set-aside', error)
    return null
  }
}

export interface ServiceFile {
  library: SongItem[]
  screens: Screen[]
  /** The saved service, or null for none (first start) or one that could not be used. */
  load(): Saved | null
  /** Writes the service if it changed since the last write. */
  save(state: ShowState): void
}

export function serviceFile(path: string): ServiceFile {
  const songs = join(dirname(path), 'songs.json')
  const library = readLibrary(songs)
  let previousLibrary = library
  const workspace = join(dirname(path), 'workspace.json')
  const screens = readScreens(workspace)
  let previous = screens
  let written: string | null = null
  return {
    screens,
    library: library ?? [],
    load() {
      if (!existsSync(path)) return null
      let saved: Saved | string
      try {
        saved = parseSaved(readFileSync(path, 'utf8'))
      } catch (error) {
        warn('service-read', error)
        return null
      }
      if (typeof saved !== 'string') {
        written = savedText(saved)
        return saved
      }
      console.warn(`[screen-buddy] service-read failed code=${saved}`)
      try {
        renameSync(path, `${path}.bad`)
      } catch (error) {
        warn('service-set-aside', error)
      }
      return null
    },
    save(state) {
      if (library && state.library !== previousLibrary) {
        try {
          writeAtomic(songs, JSON.stringify(state.library))
          previousLibrary = state.library
        } catch (error) {
          warn('library-write', error)
        }
      }
      if (state.screens !== previous) {
        try {
          writeAtomic(workspace, JSON.stringify({ screens: state.screens }, null, 2))
          previous = state.screens
        } catch (error) {
          warn('workspace-write', error)
        }
      }
      const text = savedText(state)
      if (text === written) return
      try {
        // Write next to it, then swap, so a crash mid-write never leaves half a file.
        writeAtomic(path, text)
        written = text
      } catch (error) {
        warn('service-write', error)
      }
    },
  }
}
