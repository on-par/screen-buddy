// The `.screenbuddy` service file (spec 1.1 Q-G, 16 rule 8): one pretty-printed UTF-8 JSON file, the Service shape
// with `schemaVersion: 1`. Media is referenced by path: relative to the file when it sits beside or below it, else
// absolute. Unknown top-level fields are kept on save. Nothing in a file is trusted until it checks out.
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path'
import type { Item, Layer, Service } from '../shared/model'
import { cuesOf } from './cues'
import { isSpec } from './media/media-show'
import { isLayerContent } from './overlays'
import { savedFrom } from './saved'

export const SCHEMA_VERSION = 1
export const EXTENSION = 'screenbuddy'

/** The service or portable package a launch was given on its command line, as a full path. */
export function fileInArgs(args: string[], folder: string): string | undefined {
  const path = args.find((arg) => !arg.startsWith('-') && /\.screenbuddy(pack)?$/i.test(arg))
  return path && resolve(folder, path)
}

/** Top-level fields of a file this app does not know, kept as they were (spec 16 rule 8). */
export type Extra = Record<string, unknown>

export interface Opened {
  service: Service
  extra: Extra
}

/** Why a file can't be opened: what the operator reads, and a short code for the warn line. */
export interface OpenError {
  code: 'READ_FAILED' | 'BAD_JSON' | 'NEWER_VERSION' | 'BAD_VERSION' | 'BAD_SERVICE' | 'BAD_STYLE' | 'BAD_LAYERS' | 'BAD_MACROS' | 'BAD_SCHEDULE'
  error: string
  detail: string
}

const CANT_OPEN = "This service can't be opened."
const DETAIL: Record<OpenError['code'], string> = {
  READ_FAILED: 'The file could not be read.',
  BAD_JSON: 'The file is not valid JSON.',
  NEWER_VERSION: '',
  BAD_VERSION: 'The file has no schema version Screen Buddy knows.',
  BAD_SERVICE: 'Some of its items are not valid.',
  BAD_STYLE: 'Its lyric style or background is not valid.',
  BAD_LAYERS: 'Its layers or live cue are not valid.',
  BAD_MACROS: 'Its macros are not valid.',
  BAD_SCHEDULE: 'Its schedule is not valid.',
}

export function openError(code: OpenError['code']): OpenError {
  if (code === 'NEWER_VERSION') return { code, error: 'This service was made with a newer Screen Buddy. Update the app to open it.', detail: '' }
  return { code, error: CANT_OPEN, detail: DETAIL[code] }
}

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value)

/** Every media path in `value`, changed by `change`. A media reference is any `{ type: "file", path }` object. */
function mapPaths(value: unknown, change: (path: string) => string): unknown {
  if (Array.isArray(value)) return value.map((v) => mapPaths(v, change))
  if (!isRecord(value)) return value
  const mapped = Object.fromEntries(Object.entries(value).map(([key, v]) => [key, mapPaths(v, change)]))
  if (value['type'] === 'file' && typeof value['path'] === 'string') mapped['path'] = change(value['path'])
  return mapped
}

/** Relative to the file's folder when the media sits beside or below it, else absolute (Q-G). */
function toStored(path: string, folder: string | null): string {
  if (!folder) return path
  const rel = relative(folder, path)
  return rel && !rel.startsWith('..') && !isAbsolute(rel) ? rel.split(sep).join('/') : path
}

const fromStored = (path: string, folder: string | null): string => (folder && !isAbsolute(path) ? join(folder, path) : path)

/** The file's text for `service` saved at `path` (null: not saved anywhere yet, so every path stays absolute). */
export function fileText(service: Service, path: string | null, extra: Extra = {}): string {
  const folder = path ? dirname(path) : null
  const body = mapPaths({ ...extra, schemaVersion: SCHEMA_VERSION, ...service }, (p) => toStored(p, folder))
  return JSON.stringify(body, null, 2) + '\n'
}

const LAYER_KINDS: Layer['kind'][] = ['background', 'slide', 'lowerThird', 'overlay']

function hasSlide(items: Item[], content: unknown): boolean {
  if (!isRecord(content)) return false
  const item = items.find((i) => i.id === content['itemId'])
  return item !== undefined && cuesOf(item).some((cue) => cue.slide.id === content['slideId'])
}

/** Spec 16 rule 2: always 4 layers in a fixed order. A slide layer points at a slide the service has. */
function isLayers(value: unknown, items: Item[]): value is Layer[] {
  return Array.isArray(value) && value.length === LAYER_KINDS.length && value.every((layer, i) => {
    if (!isRecord(layer) || layer['kind'] !== LAYER_KINDS[i] || typeof layer['cleared'] !== 'boolean') return false
    const { opacity, content } = layer
    if (typeof opacity !== 'number' || opacity < 0 || opacity > 1) return false
    if (content === null) return true
    if (layer['kind'] === 'background') return isSpec(content)
    if (layer['kind'] === 'slide') return hasSlide(items, content)
    if (!isLayerContent({ layer: layer['kind'], content }) || !isRecord(content)) return false
    // A running countdown names a Countdown item and the moment it ends (spec 13.7).
    return content['type'] !== 'countdown' ||
      (Number.isSafeInteger(content['endsAt']) &&
        (content['startedAt'] === undefined || Number.isSafeInteger(content['startedAt'])) &&
        (content['pausedAt'] === undefined || Number.isSafeInteger(content['pausedAt'])) &&
        (content['until'] === undefined || typeof content['until'] === 'string') &&
        (content['itemId'] === undefined
          ? Number.isSafeInteger(content['startedAt'])
          : items.some((item) => item.kind === 'countdown' && item.id === content['itemId'])))
  })
}

function isLive(value: unknown, items: Item[]): value is Service['live'] {
  if (!isRecord(value)) return false
  const { itemId, cueIndex } = value
  if (itemId === null) return cueIndex === null
  const item = items.find((i) => i.id === itemId)
  return item !== undefined && Number.isInteger(cueIndex) && Number(cueIndex) >= 0 && Number(cueIndex) < cuesOf(item).length
}

/** The service in a file's text, read as saved at `path`, or why it can't be opened. */
export function parseFile(text: string, path: string): Opened | OpenError {
  let data: unknown
  try {
    data = JSON.parse(text)
  } catch {
    return openError('BAD_JSON')
  }
  if (!isRecord(data)) return openError('BAD_SERVICE')
  const version = data['schemaVersion']
  if (typeof version === 'number' && version > SCHEMA_VERSION) return openError('NEWER_VERSION')
  if (version !== SCHEMA_VERSION) return openError('BAD_VERSION')
  const folder = dirname(path)
  const read = mapPaths(data, (p) => fromStored(p, folder))
  if (!isRecord(read)) return openError('BAD_SERVICE')
  const saved = savedFrom({ version: 1, service: read })
  if (typeof saved === 'string') return openError(saved === 'BAD_STYLE' || saved === 'BAD_MACROS' || saved === 'BAD_SCHEDULE' ? saved : 'BAD_SERVICE')
  const { items } = saved.service
  const { id, layers, live } = read
  if (typeof id !== 'string') return openError('BAD_SERVICE')
  if (!isLayers(layers, items) || !isLive(live, items)) return openError('BAD_LAYERS')
  const service: Service = { ...saved.service, id, layers, live }
  const known = new Set(['schemaVersion', ...Object.keys(service)])
  const extra = Object.fromEntries(Object.entries(read).filter(([key]) => !known.has(key)))
  return { service, extra }
}
