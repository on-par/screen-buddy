// Saving (spec 13.11, slice 2): the service and the all-songs style, kept in one JSON file in the app's data folder.
// It is written after every change and read at start. Nothing in it is trusted: a file that does not check out is
// set aside as `<file>.bad` and the app starts empty.
import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import type { Item, MediaRef, Service } from '../shared/model'
import type { MediaItem } from '../shared/media'
import { parseStyle, type LyricStyle } from '../shared/style'
import { isFile, isSpec } from './media/media-show'
import type { ShowState } from './show'
import { emptyService } from './songs'
import { warn } from '../shared/warn'

const VERSION = 1

export interface Saved {
  service: Service
  appStyle: LyricStyle
}

/** The file's text. Only what the operator built is kept: nothing is live after a relaunch. */
export function savedText(state: Pick<ShowState, 'service' | 'appStyle'>): string {
  const { name, items, style, defaultBackground } = state.service
  return JSON.stringify({ version: VERSION, service: { name, items, style, defaultBackground }, appStyle: state.appStyle })
}

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null
const isText = (value: unknown): value is string => typeof value === 'string'
const isTextList = (value: unknown): value is string[] => Array.isArray(value) && value.every(isText)
const listOf = <T>(value: unknown, check: (v: unknown) => v is T): value is T[] => Array.isArray(value) && value.every(check)
const isStyle = (value: unknown): value is LyricStyle | undefined => value === undefined || typeof parseStyle(value) !== 'string'
const LINES: unknown[] = [1, 2, 3, 4]
const isMediaRef = (value: unknown): value is MediaRef =>
  isFile(value) || (isRecord(value) && value['type'] === 'builtin' && value['id'] === 'aurora')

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
  if (!isText(title) || !isText(themeId) || !LINES.includes(linesPerSlide)) return false
  if (!listOf(sections, isSection) || !isTextList(arrangement)) return false
  const ids = new Set(sections.map((s) => s.id))
  return arrangement.every((id) => ids.has(id)) && (background === undefined || isMediaRef(background)) && isStyle(style)
}

const isMediaSlide = (value: unknown): boolean => {
  if (!isRecord(value) || !isText(value['id']) || typeof value['edited'] !== 'boolean') return false
  const { content, video, duration } = value
  if (!isRecord(content) || content['type'] !== 'media' || !isFile(content['media'])) return false
  const videoOk =
    video === undefined ||
    (isRecord(video) && typeof video['sound'] === 'boolean' && typeof video['volume'] === 'number' && video['volume'] >= 0 && video['volume'] <= 1)
  return videoOk && (duration === undefined || (typeof duration === 'number' && duration >= 0))
}

const isMedia = (value: Record<string, unknown>): value is Record<string, unknown> & MediaItem =>
  isText(value['title']) && typeof value['loop'] === 'boolean' && Array.isArray(value['slides']) && value['slides'].length > 0 && value['slides'].every(isMediaSlide)

const isItem = (value: unknown): value is Item =>
  isRecord(value) && isText(value['id']) && (value['kind'] === 'song' ? isSong(value) : value['kind'] === 'media' && isMedia(value))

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
  if (new Set(items.map((i) => i.id)).size !== items.length) return 'BAD_SERVICE'
  if (!isStyle(style) || (defaultBackground !== undefined && !isSpec(defaultBackground)) || !isStyle(appStyle)) return 'BAD_STYLE'
  return {
    service: { ...emptyService(), name, items, ...(style ? { style } : {}), ...(defaultBackground ? { defaultBackground } : {}) },
    appStyle: appStyle ?? {},
  }
}

export interface ServiceFile {
  /** The saved service, or null for none (first start) or one that could not be used. */
  load(): Saved | null
  /** Writes the service if it changed since the last write. */
  save(state: Pick<ShowState, 'service' | 'appStyle'>): void
}

export function serviceFile(path: string): ServiceFile {
  let written: string | null = null
  return {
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
      const text = savedText(state)
      if (text === written) return
      try {
        // Write next to it, then swap, so a crash mid-write never leaves half a file.
        writeFileSync(`${path}.tmp`, text)
        renameSync(`${path}.tmp`, path)
        written = text
      } catch (error) {
        warn('service-write', error)
      }
    },
  }
}
