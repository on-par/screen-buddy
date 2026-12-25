import { designFiles } from '../../shared/design'
import type { MediaCheck } from '../../shared/check-service'
import type { FileRef } from '../../shared/media'
import type { Service } from '../../shared/model'
import { warn } from '../../shared/warn'
import type { Applied, ShowState } from '../show'
import { importOutcome, type ProbeResult } from './media-import'
import { isFile, referencedPaths } from './media-show'

export function mediaFiles(service: Service) {
  const entries = new Map<string, MediaCheck>()
  function add(file: FileRef, use: string, itemId?: string) {
    const row = entries.get(file.path) ?? { file, uses: [], status: 'available' as const }
    if (!row.uses.includes(use)) row.uses.push(use)
    if (itemId) row.itemId ??= itemId
    entries.set(file.path, row)
  }
  function background(value: Service['defaultBackground'], use: string, itemId?: string) {
    if (value?.media.type === 'media' && value.media.ref.type === 'file') add(value.media.ref, use, itemId)
  }
  background(service.defaultBackground, 'Default background')
  for (const item of service.items) {
    if (item.kind === 'media') {
      for (const slide of item.slides) add(slide.content.media, item.title, item.id)
    } else if (item.kind !== 'countdown') {
      if (item.background && 'media' in item.background) background(item.background, item.title, item.id)
      else if (item.background?.type === 'file') add(item.background, item.title, item.id)
      for (const slide of item.sections.flatMap(section => section.slides)) {
        background(slide.background, item.title, item.id)
        for (const file of designFiles(slide.design?.elements)) add(file, item.title, item.id)
      }
    }
  }
  for (const layer of service.layers) {
    if (layer.kind === 'background' && layer.content) background(layer.content, 'Current background')
  }
  for (const { file } of service.mediaBin ?? []) if (!entries.has(file.path)) add(file, 'Media bin')
  return [...entries.values()]
}

/** `probe` tries to play a file, or answers null when it must not now: the file then stays `available`. */
export async function checkMedia(service: Service, readable: (path: string) => Promise<boolean>, probe: ((path: string) => Promise<ProbeResult | null>) | null, current: () => boolean) {
  const rows = mediaFiles(service)
  for (const row of rows) {
    if (!current()) return []
    const path = row.file.path
    try {
      if (!(await readable(path))) row.status = 'unreadable'
      if (probe && row.status === 'available') {
        const result = await probe(path)
        if (result) row.status = 'error' in importOutcome(path, result) ? 'unsupported' : 'ready'
      }
    } catch (error) {
      warn('check-media', error)
      row.status = error instanceof Error && 'code' in error && error.code === 'ENOENT' ? 'missing' : 'unreadable'
    }
  }
  return rows
}

/** Only the native import door can construct this after probing the replacement. */
export class RelinkMedia {
  constructor(readonly path: string, readonly file: FileRef, readonly duration: number | null) {}

  apply(state: ShowState, now: number): Applied {
    if (state.onAir) return { ok: false, error: 'End the show before relinking media.' }
    const original = mediaFiles(state.service).find(row => row.file.path === this.path)
    if (!original || !referencedPaths(state.service).has(this.path) || original.file.kind !== this.file.kind) {
      return { ok: false, error: 'Choose a replacement of the same media type.' }
    }
    const service = structuredClone(state.service)
    let video = state.video
    for (const item of service.items) {
      if (item.kind !== 'media') continue
      for (const slide of item.slides) {
        if (slide.content.media.path !== this.path || this.duration === null) continue
        slide.duration = this.duration
        if (video?.itemId === item.id && video.slideId === slide.id) {
          video = { itemId: item.id, slideId: slide.id, duration: this.duration, playing: false, position: 0 }
        }
      }
    }
    for (const entry of service.mediaBin ?? []) if (entry.file.path === this.path) entry.duration = this.duration
    const { path, file: replacement } = this
    function replace(value: unknown) {
      if (isFile(value) && value.path === path) Object.assign(value, replacement)
      else if (value && typeof value === 'object') Object.values(value).forEach(replace)
    }
    replace(service)
    // The replacement may already be in the bin: keep it once.
    if (service.mediaBin) service.mediaBin = service.mediaBin.filter((entry, i, bin) => bin.findIndex(b => b.file.path === entry.file.path) === i)
    // A lower third holds no media. Keeping the same one means relinking never starts or restarts its hide time.
    const lowerThird = state.service.layers.find(layer => layer.kind === 'lowerThird')
    service.layers = service.layers.map(layer => layer.kind === 'lowerThird' ? lowerThird ?? layer : layer)
    return { ok: true, state: { ...state, service, video, changedAt: now, undo: [], redo: [] } }
  }
}
