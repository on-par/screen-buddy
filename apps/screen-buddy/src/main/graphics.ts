import type { Action, Layer, Overlay, OverlayInput, Service } from '../shared/model'
import { countdownTime } from './songs'

type GraphicAction = Extract<Action, { type: 'set_layer_content' }>
export type Graphic = Extract<Layer, { kind: 'lowerThird' | 'overlay' }>

/** Shape check at the action boundary. Rebuild the payload below so extra fields never reach a service. */
export function isGraphicAction(action: Record<string, unknown>): boolean {
  const { layer, opacity, content } = action
  if (opacity !== undefined && !(typeof opacity === 'number' && opacity >= 0 && opacity <= 1)) return false
  if (!content || typeof content !== 'object') return false
  const c = content as Record<string, unknown>
  if (layer === 'lowerThird') return typeof c['title'] === 'string' && typeof c['subtitle'] === 'string'
  if (layer !== 'overlay') return false
  switch (c['type']) {
    case 'clock': return typeof c['hour24'] === 'boolean'
    case 'message': return typeof c['text'] === 'string' && (c['placement'] === 'chip' || c['placement'] === 'banner')
    case 'countdown': return ('itemId' in c)
      ? typeof c['itemId'] === 'string' && !('seconds' in c)
      : typeof c['seconds'] === 'number'
    default: return false
  }
}

function nextLocalTime(until: string, now: number): number {
  const end = new Date(now)
  end.setHours(Number(until.slice(0, 2)), Number(until.slice(3)), 0, 0)
  if (end.getTime() <= now) end.setDate(end.getDate() + 1)
  return end.getTime()
}

function overlay(input: OverlayInput, service: Service, now: number): Overlay | string {
  switch (input.type) {
    case 'clock': return { type: 'clock', hour24: input.hour24 }
    case 'message': {
      const text = input.text.trim()
      if (!text || /[\r\n]/.test(text)) return 'Enter a one-line message.'
      return { type: 'message', text, placement: input.placement }
    }
    case 'countdown': {
      const time = 'itemId' in input
        ? service.items.find(item => item.id === input.itemId)
        : countdownTime(input.seconds, undefined)
      if (time && 'kind' in time && time.kind !== 'countdown') return 'Choose a countdown.'
      if (!time) return 'itemId' in input ? 'Choose a countdown.' : 'Enter a time, like 5:00.'
      const endsAt = time.mode === 'until' ? nextLocalTime(time.until, now) : now + time.seconds * 1000
      if (!Number.isSafeInteger(endsAt)) return 'Enter a time, like 5:00.'
      return { type: 'countdown', startedAt: now, endsAt, ...('itemId' in input && { itemId: input.itemId }) }
    }
  }
}

export function graphicFor(action: GraphicAction, service: Service, now: number): Graphic | string {
  const opacity = action.opacity ?? service.layers.find(l => l.kind === action.layer)?.opacity ?? 1
  if (action.layer === 'lowerThird') {
    const title = action.content.title.trim()
    if (!title) return 'Enter a title.'
    return { kind: 'lowerThird', content: { title, subtitle: action.content.subtitle.trim() }, opacity, cleared: false }
  }
  const content = overlay(action.content, service, now)
  return typeof content === 'string' ? content : { kind: 'overlay', content, opacity, cleared: false }
}
