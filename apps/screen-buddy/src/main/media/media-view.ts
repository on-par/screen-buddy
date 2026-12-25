// What the control window shows about media: layer puck text and the live video's transport (A2, A3).
import { clockText, mediaUrl, type BackgroundSpec } from '../../shared/media'
import type { Layer } from '../../shared/model'
import type { VideoView } from '../../shared/view'
import type { ShowState } from '../show'
import { clockOf } from './media-show'

/** A background's name and what it is: "Aurora · Built-in", "sunrise.mp4 · Default · motion loop". */
export function backgroundText(spec: BackgroundSpec, isDefault: boolean): { name: string; detail: string } {
  const source = isDefault ? 'Default · ' : ''
  if (spec.media.type === 'color') return { name: 'Plain color', detail: `${source}${spec.media.value}` }
  const { ref } = spec.media
  if (ref.type === 'builtin') return { name: 'Aurora', detail: `${source}Built-in · procedural` }
  return { name: ref.name, detail: `${source}${ref.kind === 'video' ? 'motion loop' : 'still'}` }
}

/** Puck text for a layer holding media, or null to use the usual text. */
export function mediaLayerText(state: ShowState, layer: Layer): { name: string; detail: string } | null {
  if (layer.kind === 'background' && layer.content) {
    return backgroundText(layer.content, JSON.stringify(layer.content) === JSON.stringify(state.service.defaultBackground))
  }
  if (layer.kind !== 'slide' || !layer.content) return null
  const { itemId, slideId } = layer.content
  const item = state.service.items.find((i) => i.id === itemId)
  const slide = item?.kind === 'media' ? item.slides.find((s) => s.id === slideId) : undefined
  if (!item || !slide) return null
  if (slide.page) return { name: item.title, detail: `Page ${slide.page}` }
  if (!slide.video) return { name: item.title, detail: 'Image' }
  if (slide.video.music) return { name: item.title, detail: `Music · ${clockText(slide.duration ?? 0)} · keeps playing` }
  return { name: item.title, detail: `${slide.content.media.kind === 'audio' ? 'Audio' : 'Video'} · ${clockText(slide.duration ?? 0)} · sound ${slide.video.sound ? 'on' : 'off'}` }
}

/** The transport for the live video cue, or null when none is live. */
export function videoView(state: ShowState): VideoView | null {
  const { video } = state
  if (!video) return null
  const item = state.service.items.find((i) => i.id === video.itemId)
  const slide = item?.kind === 'media' ? item.slides.find((s) => s.id === video.slideId) : undefined
  if (!item || !slide) return null
  return {
    ...(slide.content.media.kind === 'audio' && { audioOnly: true }),
    ...(slide.video?.music && { music: true }),
    ...(!video.playing && video.queued && { queued: true }),
    itemId: item.id,
    slideId: slide.id,
    title: item.title,
    url: mediaUrl(slide.content.media.path),
    duration: video.duration,
    clock: clockOf(video, slide.video?.end),
    ...(slide.content.media.kind === 'video' && { end: slide.video?.end ?? 'hold' }),
    sound: slide.video?.sound ?? false,
    volume: slide.video?.volume ?? 1,
  }
}
