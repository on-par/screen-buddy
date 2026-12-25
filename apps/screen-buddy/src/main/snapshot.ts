import type { VideoPlayback } from '../shared/media'
import type { LayerKind, Screen, Service, Slide, Snapshot, SnapshotLayer } from '../shared/model'
import type { LyricStyle, ResolvedStyle } from '../shared/style'
import { type Cue, stepCue } from './cues'
import { endOfCue, mediaLayer, withMedia } from './media/media-show'
import { streamOf } from './stream'
import { styleOf } from './styling'
import { overlayLayer } from './overlays'

/** A slide with words, as the Slide layer draws it. */
export const slideLayer = (slide: Slide, opacity: number, style: ResolvedStyle): SnapshotLayer =>
  ({ kind: 'slide', lines: slide.content.lines, opacity, style, ...(slide.design && { design: slide.design.elements }) })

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
      if (slide) return [slideLayer(slide, layer.opacity, styleOf(item, { service, appStyle }))]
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

/** The layers a screen carries, bottom to top: a Stage screen takes only Slide and Overlay (AC 17), a Stream screen what it is set to. */
export function layersFor(screen: Pick<Screen, 'layout' | 'stream'>): LayerKind[] {
  if (screen.layout === 'full') return ['background', 'slide', 'lowerThird', 'overlay']
  if (screen.layout === 'stage') return ['slide', 'overlay']
  const { words, background, lowerThird, media, overlay } = streamOf(screen)
  const kinds: [LayerKind, boolean][] = [
    ['background', background === 'room'], ['slide', words !== 'off' || media], ['lowerThird', lowerThird], ['overlay', overlay],
  ]
  return kinds.flatMap(([kind, on]) => (on ? [kind] : []))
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
      clock: true,
      next: !next ? ['End of service'] : next.slide.content.type === 'media' ? [next.slide.content.media.name] : next.slide.content.lines,
    },
  }
}
