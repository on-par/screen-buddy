// Lower third and Overlay content (spec 13.7): what `set_layer_content` checks and puts on those layers.
import { isHideAfter, type Layer, type LowerThird, type Service, type SnapshotLayer } from '../shared/model'

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null
const isText = (value: unknown): value is string => typeof value === 'string'

export const isLowerThird = (value: unknown): value is LowerThird =>
  isRecord(value) && isText(value['title']) && isText(value['subtitle']) &&
  (value['hideAfter'] === undefined || isHideAfter(value['hideAfter']))

/** The fields `set_layer_content` needs. */
export function isLayerContent(action: Record<string, unknown>): boolean {
  const content = action['content']
  if (!isRecord(content)) return false
  if (action['layer'] === 'lowerThird') return isLowerThird(content)
  if (action['layer'] !== 'overlay') return false
  switch (content['type']) {
    case 'countdown': return content['itemId'] === undefined || isText(content['itemId'])
    case 'clock': return typeof content['hour24'] === 'boolean'
    case 'message': return isText(content['text']) && (content['placement'] === 'chip' || content['placement'] === 'banner')
    default: return false
  }
}

/** The Lower third or Overlay layer as outputs draw it, if it has something to show. */
export function overlayLayer(service: Service, layer: Layer): SnapshotLayer | null {
  if (layer.kind === 'lowerThird' && layer.content) {
    const { title, subtitle } = layer.content
    return { kind: 'lowerThird', title, subtitle, opacity: layer.opacity }
  }
  if (layer.kind !== 'overlay' || !layer.content) return null
  const content = layer.content
  if (content.type !== 'countdown') return { kind: 'overlay', overlay: content, opacity: layer.opacity }
  const item = service.items.find(i => i.id === content.itemId)
  if (content.itemId !== undefined && !item) return null
  return { kind: 'overlay', overlay: { type: 'countdown', endsAt: content.endsAt, title: item?.title ?? 'Countdown', ...(content.pausedAt !== undefined && { pausedAt: content.pausedAt }) }, opacity: layer.opacity }
}

/** The puck's name and detail for Lower third or Overlay content (spec 4.2). */
export function overlayPuck(service: Service, layer: Layer): { name: string; detail: string } | null {
  if (layer.kind === 'lowerThird' && layer.content) {
    const { title, subtitle } = layer.content
    return { name: title || subtitle, detail: title && subtitle ? subtitle : 'Lower third' }
  }
  if (layer.kind !== 'overlay' || !layer.content) return null
  const content = layer.content
  switch (content.type) {
    case 'countdown':
      return { name: service.items.find(i => i.id === content.itemId)?.title ?? 'Countdown', detail: 'Countdown' }
    case 'clock':
      return { name: 'Clock', detail: content.hour24 ? '24 hour' : '12 hour' }
    default:
      return { name: content.text, detail: content.placement === 'chip' ? 'Message · top right' : 'Message · bottom banner' }
  }
}
