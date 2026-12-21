import type { VideoPlayback } from '../shared/media'
import type { Service, Snapshot, SnapshotLayer } from '../shared/model'
import type { LyricStyle } from '../shared/style'
import { type Cue, stepCue } from './cues'
import { endOfCue, mediaLayer, withMedia } from './media/media-show'
import { styleOf } from './styling'

/** The visible layers of the service, bottom to top: the layers with content that are not cleared. */
export function visibleLayers(service: Service, appStyle: LyricStyle = {}): SnapshotLayer[] {
  return service.layers.flatMap((layer): SnapshotLayer[] => {
    if (layer.cleared) return []
    if (layer.kind === 'lowerThird' && layer.content) return [{ kind: layer.kind, content: layer.content, opacity: layer.opacity }]
    if (layer.kind === 'overlay' && layer.content) return [{ kind: layer.kind, content: layer.content, opacity: layer.opacity }]
    if (layer.kind === 'background' && layer.content) {
      return [{ kind: 'background', media: layer.content.media, dim: layer.content.dim, opacity: layer.opacity }]
    }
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
 * Full and Stage share the same cue, transition and clock (spec 1.1, Q-C).
 */
export function snapshotOf(service: Service, changedAt: number, appStyle: LyricStyle = {}, video: VideoPlayback | null = null, clockOffset = 0): Snapshot {
  const next = service.live.cueIndex === null ? null : stepCue(service, null, 1)
  return { ...(clockOffset && { clockOffset }), ...withMedia(visibleLayers(service, appStyle), video, next, video ? endOfCue(service, video) : undefined), transition: service.transition.kind === 'cut' ? { kind: 'cut' } : { kind: 'fade', seconds: service.transition.seconds }, at: changedAt }
}

/** Stage carries the words and the upcoming cue, never motion backgrounds. */
export function forScreen(snapshot: Snapshot, next: Cue | null, layout: 'stage' | 'full'): Snapshot {
  if (layout === 'full') return snapshot
  const slide = snapshot.layers.find(layer => layer.kind === 'slide')
  const media = snapshot.layers.find(layer => layer.kind === 'media')
  return {
    ...(snapshot.clockOffset && { clockOffset: snapshot.clockOffset }),
    layers: snapshot.layers.filter(l => l.kind === 'slide' || (l.kind === 'overlay' && l.content.type === 'countdown')),
    transition: snapshot.transition,
    at: snapshot.at,
    stage: {
      ...(media && { currentOpacity: media.opacity }),
      current: slide?.lines ?? (media ? [media.media.name] : []),
      next: !next ? ['End of service'] : next.slide.content.type === 'media' ? [next.slide.content.media.name] : next.slide.content.lines,
    },
  }
}
