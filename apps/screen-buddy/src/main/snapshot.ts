import type { Service, Snapshot, SnapshotLayer } from '../shared/model'
import type { LyricStyle } from '../shared/style'
import { styleOf } from './styling'

/** The visible layers of the service, bottom to top: the layers with content that are not cleared. */
export function visibleLayers(service: Service, appStyle: LyricStyle = {}): SnapshotLayer[] {
  return service.layers.flatMap((layer): SnapshotLayer[] => {
    if (layer.cleared) return []
    if (layer.kind === 'background' && layer.content) {
      return [{ kind: 'background', media: layer.content, opacity: layer.opacity }]
    }
    if (layer.kind === 'slide' && layer.content) {
      const { itemId, slideId } = layer.content
      const item = service.items.find((i) => i.id === itemId)
      const slide = item?.sections.flatMap((s) => s.slides).find((s) => s.id === slideId)
      if (slide) return [{ kind: 'slide', lines: slide.content.lines, opacity: layer.opacity, style: styleOf(item, { service, appStyle }) }]
    }
    return []
  })
}

/**
 * The full snapshot an output (or a preview) draws (spec 1.1, Q-C). Every screen carries Background and Slide
 * (the one implicit Look), so all screens get the same snapshot until routing lands. Slides carry their resolved style (Q-V).
 */
export function snapshotOf(service: Service, changedAt: number, appStyle: LyricStyle = {}): Snapshot {
  return { layers: visibleLayers(service, appStyle), transition: { kind: service.transition.kind }, at: changedAt }
}
