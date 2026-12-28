// The app's data folder (spec 1.1 Q-G): the song library (songs.json) and the workspace (workspace.json: screens, the
// all-songs style, recent services). The service itself is a `.screenbuddy` file (service-file.ts). Nothing read here is
// trusted: what does not check out is dropped with one warn line, or set aside as `<file>.bad`.
// It also holds the item checks the service file uses, and reads service.json, where builds before slice 2 kept the service.
import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { isOpacity, type Item, type MediaRef, type SavedLowerThird, type Screen, type Service, type SongItem } from '../shared/model'
import { isPageNumber } from '../shared/deck'
import { inOrder, type Group } from '../shared/groups'
import { isVideoEnd, type FileRef, type MediaItem } from '../shared/media'
import { isMacro } from '../shared/macro'
import { isScheduledEvent, isScheduleRecord, MAX_EVENTS, type ScheduleRecord } from '../shared/schedule'
import { endRuns } from './schedule'
import { isStageFields } from '../shared/stage'
import { isStreamFields } from '../shared/stream'
import { parseStyle, type LyricStyle } from '../shared/style'
import { isBinMedia, isFile, isSpec } from './media/media-show'
import { isDesign, isTheme } from './designs'
import { STARTER_THEMES, type Theme } from '../shared/design'
import { isLowerThird } from './overlays'
import type { ShowState } from './show'
import { countdownTime, emptyService } from './songs'
import { isLogo } from './hold'
import { warn } from '../shared/warn'

const VERSION = 1

export interface Saved {
  service: Service
  appStyle: LyricStyle
}

/** The file's text. Only what the operator built is kept: nothing is live after a relaunch. */
export function savedText(state: Pick<ShowState, 'service' | 'appStyle'>): string {
  const { name, items, style, defaultBackground, ignoredWords, mediaBin, transition, groups, macros, schedule } = state.service
  const layerOpacity = Object.fromEntries(state.service.layers.map(layer => [layer.kind, layer.opacity]))
  return JSON.stringify({ version: VERSION, service: { name, items, style, defaultBackground, ignoredWords, mediaBin, transition, layerOpacity, groups, macros, schedule }, appStyle: state.appStyle })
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
  (value['unverified'] === undefined || value['unverified'] === true) &&
  (value['reference'] === undefined || isText(value['reference'])) &&
  (value['background'] === undefined || isSpec(value['background'])) &&
  (value['design'] === undefined || isDesign(value['design'])) &&
  isRecord(value['content']) &&
  value['content']['type'] === 'text' &&
  isTextList(value['content']['lines'])

/** Song credits from a file or an action: text fields only. */
export const isCredits = (value: unknown): boolean =>
  isRecord(value) && ['authors', 'copyright', 'ccli'].every((key) => value[key] === undefined || isText(value[key]))

const isSection = (value: unknown): value is { id: string } =>
  isRecord(value) && isText(value['id']) && isText(value['name']) && Array.isArray(value['slides']) && value['slides'].every(isTextSlide)

function isSong(value: Record<string, unknown>): boolean {
  const { title, linesPerSlide, sections, arrangement, themeId, background, style } = value
  if (value['libraryId'] !== undefined && !isText(value['libraryId'])) return false
  if (value['credits'] !== undefined && !isCredits(value['credits'])) return false
  if (value['notes'] !== undefined && (value['kind'] !== 'text' || !isTextList(value['notes']))) return false
  if (!isText(title) || !isText(themeId) || (value['kind'] === 'song' && !LINES.includes(linesPerSlide))) return false
  if (!listOf(sections, isSection) || !isTextList(arrangement)) return false
  const ids = new Set(sections.map((s) => s.id))
  return arrangement.every((id) => ids.has(id)) && (background === undefined || isMediaRef(background) || isSpec(background)) && isStyle(style)
}

const isMediaSlide = (value: unknown): boolean => {
  if (!isRecord(value) || !isText(value['id']) || typeof value['edited'] !== 'boolean') return false
  const { content, video, duration, fit, page } = value
  if (page !== undefined && !isPageNumber(page)) return false
  if (fit !== undefined && fit !== 'fit' && fit !== 'fill') return false
  if (!isRecord(content) || content['type'] !== 'media' || !isFile(content['media'])) return false
  if (content['media'].kind === 'audio' && (!video || typeof duration !== 'number' || !Number.isFinite(duration) || duration <= 0)) return false
  const videoOk =
    video === undefined ||
    (isRecord(video) && (video['end'] === undefined || (content['media'].kind === 'video' && isVideoEnd(video['end']))) &&
      (video['music'] === undefined || (content['media'].kind === 'audio' && typeof video['music'] === 'boolean')) &&
      typeof video['sound'] === 'boolean' && typeof video['volume'] === 'number' && video['volume'] >= 0 && video['volume'] <= 1)
  return videoOk && (duration === undefined || (typeof duration === 'number' && Number.isFinite(duration) && duration >= 0))
}

const isMedia = (value: Record<string, unknown>): value is Record<string, unknown> & MediaItem =>
  isText(value['title']) && typeof value['loop'] === 'boolean' && Array.isArray(value['slides']) && value['slides'].length > 0 && value['slides'].every(isMediaSlide)

function isItem(value: unknown): value is Item {
  if (!isRecord(value) || !isText(value['id']) || (value['groupId'] !== undefined && !isText(value['groupId']))) return false
  switch (value['kind']) {
    case 'countdown': {
      const time = countdownTime(value['seconds'], value['until'])
      return isText(value['title']) && time !== null && value['mode'] === time.mode
    }
    case 'text':
    case 'song': return isSong(value)
    case 'media': return isMedia(value)
    case 'slot': return isText(value['title'])
    default: return false
  }
}

const isGroup = (value: unknown): value is Group => isRecord(value) && isText(value['id']) && isText(value['name'])

/** The saved service, or why the file can't be used (a short code for the warn line). */
export function parseSaved(text: string): Saved | string {
  let data: unknown
  try {
    data = JSON.parse(text)
  } catch {
    return 'BAD_JSON'
  }
  return savedFrom(data)
}

/** The checks of `parseSaved` on data already read; the `.screenbuddy` file uses them for its service (service-file.ts). */
export function savedFrom(data: unknown): Saved | string {
  if (!isRecord(data) || data['version'] !== VERSION) return 'BAD_VERSION'
  const { service, appStyle } = data
  if (!isRecord(service) || !isText(service['name']) || !listOf(service['items'], isItem)) return 'BAD_SERVICE'
  const { name, items, style, defaultBackground, ignoredWords, mediaBin, groups = [], macros, schedule } = service
  const transition = service['transition']
  const fade = isRecord(transition) && transition['kind'] === 'fade' && typeof transition['seconds'] === 'number' &&
    transition['seconds'] >= 0 && transition['seconds'] <= 2 ? { kind: 'fade' as const, seconds: transition['seconds'] } : null
  if (mediaBin !== undefined && !listOf(mediaBin, isBinMedia)) return 'BAD_SERVICE'
  if (new Set(items.map((i) => i.id)).size !== items.length) return 'BAD_SERVICE'
  if (!listOf(groups, isGroup)) return 'BAD_SERVICE'
  const groupIds = new Set(groups.map((g) => g.id))
  if (groupIds.size !== groups.length || items.some((i) => i.groupId !== undefined && !groupIds.has(i.groupId))) return 'BAD_SERVICE'
  if (!isStyle(style) || (defaultBackground !== undefined && !isSpec(defaultBackground)) || !isStyle(appStyle)) return 'BAD_STYLE'
  if (ignoredWords !== undefined && !isTextList(ignoredWords)) return 'BAD_SERVICE'
  if (macros !== undefined && (!listOf(macros, isMacro) || new Set(macros.map((m) => m.id)).size !== macros.length)) return 'BAD_MACROS'
  if (schedule !== undefined && (!listOf(schedule, isScheduledEvent) || schedule.length > MAX_EVENTS || new Set(schedule.map((e) => e.id)).size !== schedule.length)) return 'BAD_SCHEDULE'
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
    service: {
      ...base, name, items: inOrder(items, groups), ...(fade && { transition: fade }), ...(style ? { style } : {}), ...(defaultBackground ? { defaultBackground } : {}),
      ...(ignoredWords ? { ignoredWords } : {}), ...(mediaBin?.length ? { mediaBin } : {}), ...(groups.length ? { groups } : {}), ...(macros ? { macros } : {}), ...(schedule?.length ? { schedule } : {}),
    },
    appStyle: appStyle ?? {},
  }
}

function isScreen(value: unknown): value is Screen {
  if (!isRecord(value)) return false
  const { id, name, layout, target, stage, stream } = value
  if (stage !== undefined && !isStageFields(stage)) return false
  if (stream !== undefined && !isStreamFields(stream)) return false
  if (!isText(id) || !isText(name) || !name.trim() || (layout !== 'full' && layout !== 'stage' && layout !== 'stream') || !isRecord(target)) return false
  if (target['type'] === 'window') return true
  const key = target['displayKey']
  return target['type'] === 'display' && isRecord(key) && isText(key['id']) && isText(key['label']) &&
    typeof key['width'] === 'number' && typeof key['height'] === 'number'
}

function readScreens(data: Record<string, unknown>): Screen[] {
  const screens = data['screens']
  if (screens === undefined) return []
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
  return []
}

const isSavedLowerThird = (value: unknown): value is SavedLowerThird =>
  isRecord(value) && isText(value['id']) && isLowerThird(value)

function readLowerThirds(value: unknown): SavedLowerThird[] {
  if (value === undefined) return []
  if (listOf(value, isSavedLowerThird) && new Set(value.map(s => s.id)).size === value.length) return value
  console.warn('[screen-buddy] workspace-read failed code=BAD_LOWER_THIRDS')
  return []
}

/** Before the first save there is no list yet, and the starter themes stand in. An empty list means all were deleted. */
function readThemes(value: unknown): Theme[] {
  if (value === undefined) return STARTER_THEMES
  if (listOf(value, isTheme) && new Set(value.map(t => t.id)).size === value.length) return value
  console.warn('[screen-buddy] workspace-read failed code=BAD_THEMES')
  return STARTER_THEMES
}

function readScheduleLog(value: unknown): ScheduleRecord[] {
  if (value === undefined) return []
  if (listOf(value, isScheduleRecord)) return endRuns(value)
  console.warn('[screen-buddy] workspace-read failed code=BAD_SCHEDULE_LOG')
  return []
}

/** workspace.json: the screens, the all-songs style, the recent service files, the logo, the saved lower thirds, the themes and how scheduled actions went. A part that does not check out is dropped. */
function readWorkspace(path: string): { screens: Screen[]; appStyle: LyricStyle | null; recent: string[]; logo: FileRef | null; lowerThirds: SavedLowerThird[]; themes: Theme[]; scheduleLog: ScheduleRecord[] } {
  const empty = { screens: [], appStyle: null, recent: [], logo: null, lowerThirds: [], themes: STARTER_THEMES, scheduleLog: [] }
  if (!existsSync(path)) return empty
  try {
    const data: unknown = JSON.parse(readFileSync(path, 'utf8'))
    if (!isRecord(data)) return empty
    const { appStyle, recentServices, logo } = data
    if (logo !== undefined && logo !== null && !isLogo(logo)) console.warn('[screen-buddy] workspace-read failed code=BAD_LOGO')
    if (!isStyle(appStyle)) console.warn('[screen-buddy] workspace-read failed code=BAD_STYLE')
    return {
      screens: readScreens(data),
      appStyle: appStyle !== undefined && isStyle(appStyle) ? appStyle : null,
      recent: isTextList(recentServices) ? recentServices : [],
      logo: isLogo(logo) ? logo : null,
      lowerThirds: readLowerThirds(data['lowerThirds']),
      themes: readThemes(data['themes']),
      scheduleLog: readScheduleLog(data['scheduleLog']),
    }
  } catch (error) {
    warn('workspace-read', error)
  }
  return empty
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

export interface Workspace {
  library: SongItem[]
  screens: Screen[]
  appStyle: LyricStyle
  /** Service files opened or saved, newest first (spec 16 `recentServices`). */
  recent: string[]
  /** The image the Logo hold shows. */
  logo: FileRef | null
  lowerThirds: SavedLowerThird[]
  themes: Theme[]
  scheduleLog: ScheduleRecord[]
  /**
   * The service an older build kept in service.json, read once: the file is then renamed `service.json.old`
   * (or `.bad` if it does not check out), so it is offered as the last session one time only.
   */
  legacy(): Service | null
  /** Writes the library and workspace.json if they changed since the last write. */
  save(state: ShowState): void
}

/** The files in the app's data folder: songs.json (the library) and workspace.json. The service lives in its own file. */
export function workspaceFiles(folder: string): Workspace {
  const songs = join(folder, 'songs.json')
  const library = readLibrary(songs)
  let previousLibrary = library
  const workspace = join(folder, 'workspace.json')
  const read = readWorkspace(workspace)
  const legacyPath = join(folder, 'service.json')
  let legacy: Saved | null | undefined
  const readLegacy = (): Saved | null => {
    if (legacy !== undefined) return legacy
    legacy = null
    if (!existsSync(legacyPath)) return null
    try {
      const saved = parseSaved(readFileSync(legacyPath, 'utf8'))
      if (typeof saved === 'string') console.warn(`[screen-buddy] service-read failed code=${saved}`)
      else legacy = saved
      renameSync(legacyPath, legacyPath + (legacy ? '.old' : '.bad'))
    } catch (error) {
      warn('service-read', error)
    }
    return legacy
  }
  const appStyle = read.appStyle ?? readLegacy()?.appStyle ?? {}
  let previous = { screens: read.screens, appStyle, recent: read.recent, logo: read.logo, lowerThirds: read.lowerThirds, themes: read.themes, scheduleLog: read.scheduleLog }
  return {
    screens: read.screens,
    appStyle,
    recent: read.recent,
    logo: read.logo,
    lowerThirds: read.lowerThirds,
    themes: read.themes,
    scheduleLog: read.scheduleLog,
    library: library ?? [],
    legacy: () => readLegacy()?.service ?? null,
    save(state) {
      if (library && state.library !== previousLibrary) {
        try {
          writeAtomic(songs, JSON.stringify(state.library))
          previousLibrary = state.library
        } catch (error) {
          warn('library-write', error)
        }
      }
      const next = { screens: state.screens, appStyle: state.appStyle, recent: state.recent, logo: state.logo, lowerThirds: state.lowerThirds, themes: state.themes, scheduleLog: state.scheduleLog }
      if (next.screens === previous.screens && next.appStyle === previous.appStyle && next.recent === previous.recent && next.logo === previous.logo && next.lowerThirds === previous.lowerThirds && next.themes === previous.themes && next.scheduleLog === previous.scheduleLog) return
      try {
        writeAtomic(workspace, JSON.stringify({ screens: next.screens, appStyle: next.appStyle, recentServices: next.recent, lowerThirds: next.lowerThirds, themes: next.themes, ...(next.scheduleLog.length && { scheduleLog: next.scheduleLog }), ...(next.logo && { logo: next.logo }) }, null, 2))
        previous = next
      } catch (error) {
        warn('workspace-write', error)
      }
    },
  }
}
