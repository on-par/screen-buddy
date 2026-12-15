// Lower third and Overlay content (spec 13.7): what `set_layer_content` checks and puts on those layers.
import type { Action, Layer, LowerThird, Overlay, Service, SnapshotLayer } from '../shared/model'

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null
const isText = (value: unknown): value is string => typeof value === 'string'

/** The fields `set_layer_content` needs. */
export function isLayerContent(action: Record<string, unknown>): boolean {
  const content = action['content']
  if (!isRecord(content)) return false
  if (action['layer'] === 'lowerThird') return isText(content['title']) && isText(content['subtitle'])
  if (action['layer'] !== 'overlay') return false
  switch (content['type']) {
    case 'countdown': return isText(content['itemId'])
    case 'clock': return typeof content['hour24'] === 'boolean'
    case 'message': return isText(content['text']) && (content['placement'] === 'chip' || content['placement'] === 'banner')
    default: return false
  }
}

/** When a countdown that starts at `now` ends: after its duration, or at its time today. Null once that time has passed. */
export function countdownEnd(item: Extract<Service['items'][number], { kind: 'countdown' }>, now: number): number | null {
  if (item.mode === 'duration') return now + item.seconds * 1000
  const [hours, minutes] = item.until.split(':').map(Number)
  const end = new Date(now).setHours(hours ?? 0, minutes ?? 0, 0, 0)
  return end > now ? end : null
}

type SetContent = Extract<Action, { type: 'set_layer_content' }>

/** The layer with its new content (shown at once), or why it cannot take it. */
export function layerContent(service: Service, action: SetContent, now: number): Layer | string {
  const layer = service.layers.find(l => l.kind === action.layer)
  const opacity = layer?.opacity ?? 1
  if (action.layer === 'lowerThird') {
    const content: LowerThird = { title: action.content.title.trim(), subtitle: action.content.subtitle.trim() }
    if (!content.title && !content.subtitle) return 'Add a title.'
    return { kind: 'lowerThird', content, cleared: false, opacity }
  }
  const input = action.content
  let content: Overlay
  if (input.type === 'countdown') {
    const item = service.items.find(i => i.id === input.itemId)
    if (item?.kind !== 'countdown') return 'Choose a countdown.'
    const endsAt = countdownEnd(item, now)
    if (endsAt === null) return `${item.title} ends at a time that has passed.`
    content = { type: 'countdown', itemId: item.id, endsAt }
  } else if (input.type === 'message') {
    const text = input.text.replace(/\s+/g, ' ').trim()
    if (!text) return 'Type a message.'
    content = { type: 'message', text, placement: input.placement }
  } else content = { type: 'clock', hour24: input.hour24 }
  return { kind: 'overlay', content, cleared: false, opacity }
}

/** The Lower third or Overlay layer as outputs draw it, if it has something to show. */
export function overlayLayer(service: Service, layer: Layer): SnapshotLayer | null {
  if (layer.kind === 'lowerThird' && layer.content) return { kind: 'lowerThird', ...layer.content, opacity: layer.opacity }
  if (layer.kind !== 'overlay' || !layer.content) return null
  const content = layer.content
  if (content.type !== 'countdown') return { kind: 'overlay', overlay: content, opacity: layer.opacity }
  const item = service.items.find(i => i.id === content.itemId)
  if (!item) return null
  return { kind: 'overlay', overlay: { type: 'countdown', endsAt: content.endsAt, title: item.title }, opacity: layer.opacity }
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
