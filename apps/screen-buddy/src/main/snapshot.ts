import type { VideoPlayback } from '../shared/media'
import type { Service, Snapshot, SnapshotLayer } from '../shared/model'
import type { LyricStyle } from '../shared/style'
import { type Cue, stepCue } from './cues'
import { endOfCue, mediaLayer, withMedia } from './media/media-show'
import type { ShowState } from './show'
import { styleOf } from './styling'
import { overlayLayer } from './overlays'

/** The visible layers of the service, bottom to top: the layers with content that are not cleared. */
export function visibleLayers(service: Service, appStyle: LyricStyle = {}): SnapshotLayer[] {
  return service.layers.flatMap((layer): SnapshotLayer[] => {
    if (layer.cleared) return []
    if (layer.kind === 'background' && layer.content) {
      return [{ kind: 'background', media: layer.content.media, dim: layer.content.dim, opacity: layer.opacity }]
    }
    const overlay = overlayLayer(service, layer)
    if (overlay) return [overlay]
    if (layer.kind === 'slide' && layer.content) {
      const { itemId, slideId } = layer.content
      const item = service.items.find((i) => i.id === itemId)
      const media = mediaLayer(item, slideId, layer.opacity)
      if (media?.kind === 'media') return media.media.kind === 'audio' ? [] : [media]
      const slide = item?.kind === 'media' || item?.kind === 'countdown' ? undefined : item?.sections.flatMap((s) => s.slides).find((s) => s.id === slideId)
      if (slide) return [{ kind: 'slide', lines: slide.content.lines, opacity: layer.opacity, style: styleOf(item, { service, appStyle }) }]
    }
    return []
  })
}

/**
 * The full snapshot an output (or a preview) draws (spec 1.1, Q-C). Every Full screen carries every layer
 * (the one implicit Look) until routing lands; `forScreen` trims it for Stage. Slides carry their resolved style (Q-V).
 */
export function snapshotOf(service: Service, changedAt: number, appStyle: LyricStyle = {}, video: VideoPlayback | null = null, clockOffset = 0): Snapshot {
  const next = service.live.cueIndex === null ? null : stepCue(service, null, 1)
  return { ...(clockOffset && { clockOffset }), ...withMedia(visibleLayers(service, appStyle), video, next, video ? endOfCue(service, video) : undefined), transition: service.transition.kind === 'cut' ? { kind: 'cut' } : { kind: 'fade', seconds: service.transition.seconds }, at: changedAt }
}

/** Black or Logo over the picture, for the screens the audience sees. The logo rides along unasked, so it is loaded in time. */
export function withHold(snapshot: Snapshot, { hold, logo }: Pick<ShowState, 'hold' | 'logo'>): Snapshot {
  return { ...snapshot, ...(hold && { hold }), ...(logo && { logo: { kind: 'media', media: logo, fit: 'fit', opacity: 1 } }) }
}

/** Stage carries the words, the upcoming cue and the Overlay (AC 17), never backgrounds or the lower third. */
export function forScreen(snapshot: Snapshot, next: Cue | null, layout: 'stage' | 'full'): Snapshot {
  if (layout === 'full') return snapshot
  const slide = snapshot.layers.find(layer => layer.kind === 'slide')
  const media = snapshot.layers.find(layer => layer.kind === 'media')
  const overlay = snapshot.layers.find(layer => layer.kind === 'overlay')
  return {
    layers: [...(slide ? [slide] : []), ...(overlay ? [overlay] : [])],
    transition: snapshot.transition,
    at: snapshot.at,
    ...(snapshot.clockOffset && { clockOffset: snapshot.clockOffset }),
    stage: {
      ...(media && { currentOpacity: media.opacity }),
      current: slide?.lines ?? (media ? [media.media.name] : []),
      next: !next ? ['End of service'] : next.slide.content.type === 'media' ? [next.slide.content.media.name] : next.slide.content.lines,
    },
  }
}
