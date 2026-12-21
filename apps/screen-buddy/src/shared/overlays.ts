import type { Overlay } from './model'
import { clockText } from './media'

export function overlayText(content: Overlay, now: number): string {
  if (content.type === 'message') return content.text
  if (content.type === 'countdown') return clockText(Math.ceil((content.endsAt - (content.pausedAt ?? now)) / 1000))
  const date = new Date(now)
  const hours = date.getHours()
  const minutes = String(date.getMinutes()).padStart(2, '0')
  return content.hour24
    ? String(hours).padStart(2, '0') + ':' + minutes
    : (hours % 12 || 12) + ':' + minutes + (hours < 12 ? ' AM' : ' PM')
}
