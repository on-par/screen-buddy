import { isOpacity, type Action, type Layer, type Overlay, type OverlayInput, type Service } from '../shared/model'
import { countdownTime } from './songs'

type GraphicAction = Extract<Action, { type: 'set_layer_content' }>
export type Graphic = Extract<Layer, { kind: 'lowerThird' | 'overlay' }>
const record = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null

/** Shape check at the action boundary. Rebuild the payload below so extra fields never reach a service. */
export function isGraphicAction(action: Record<string, unknown>): boolean {
  const { layer, opacity, content } = action
  if (opacity !== undefined && !isOpacity(opacity)) return false
  if (!record(content)) return false
  const c = content
  if (layer === 'lowerThird') return typeof c['title'] === 'string' && typeof c['subtitle'] === 'string'
  if (layer !== 'overlay') return false
  switch (c['type']) {
    case 'clock': return typeof c['hour24'] === 'boolean'
    case 'message': return typeof c['text'] === 'string' && (c['placement'] === 'chip' || c['placement'] === 'banner')
    case 'countdown': return ('itemId' in c)
      ? typeof c['itemId'] === 'string' && !('seconds' in c) && (c['nextDay'] === undefined || typeof c['nextDay'] === 'boolean')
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
      const text = input.text.replace(/\s+/g, ' ').trim()
      if (!text) return 'Type a message.'
      return { type: 'message', text, placement: input.placement }
    }
    case 'countdown': {
      const time = 'itemId' in input
        ? service.items.find(item => item.id === input.itemId)
        : countdownTime(input.seconds, undefined)
      if (time && 'kind' in time && time.kind !== 'countdown') return 'Choose a countdown.'
      if (!time) return 'itemId' in input ? 'Choose a countdown.' : 'Enter a time, like 5:00.'
      if (time.mode === 'until' && 'title' in time && 'itemId' in input && !input.nextDay &&
          nextLocalTime(time.until, now) > new Date(now).setHours(23, 59, 59, 999)) return `${time.title} ends at a time that has passed.`
      const endsAt = time.mode === 'until' ? nextLocalTime(time.until, now) : now + time.seconds * 1000
      if (!Number.isSafeInteger(endsAt)) return 'Enter a time, like 5:00.'
      return { type: 'countdown', startedAt: now, endsAt,
        ...(time.mode === 'until' && { until: time.until }),
        ...('itemId' in input && { itemId: input.itemId }) }
    }
    default: return 'Choose an overlay.'
  }
}

/** A duration can be paused without disturbing its visibility. A wall-clock deadline stays fixed. */
export function pauseCountdown(service: Service, now: number, paused: boolean): Graphic | string {
  const layer = service.layers.find(l => l.kind === 'overlay')
  if (!layer || layer.content?.type !== 'countdown') return 'Start a countdown first.'
  const { pausedAt, ...timer } = layer.content
  if (timer.until) return 'A countdown to a fixed time cannot be paused.'
  if ((pausedAt ?? now) >= timer.endsAt) return 'The countdown has finished.'
  if (paused) return { ...layer, content: { ...timer, pausedAt: pausedAt ?? now } }
  const shift = now - (pausedAt ?? now)
  return { ...layer, content: { ...timer, startedAt: (timer.startedAt ?? now) + shift, endsAt: timer.endsAt + shift } }
}

export function graphicFor(action: GraphicAction, service: Service, now: number): Graphic | string {
  const opacity = action.opacity ?? service.layers.find(l => l.kind === action.layer)?.opacity ?? 1
  if (action.layer === 'lowerThird') {
    const title = action.content.title.trim()
    if (!title && !action.content.subtitle.trim()) return 'Add a title.'
    return { kind: 'lowerThird', content: { title, subtitle: action.content.subtitle.trim() }, opacity, cleared: false }
  }
  const content = overlay(action.content, service, now)
  return typeof content === 'string' ? content : { kind: 'overlay', content, opacity, cleared: false }
}
