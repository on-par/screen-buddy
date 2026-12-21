// What an overlay reads at a moment: the countdown's time left, the clock, or the message (spec 13.7).
import { clockText } from './media'
import type { Overlay, OverlayPicture } from './model'

/** "9:41 AM" or "09:41" in local time. */
export function clockFace(now: number, hour24: boolean): string {
  const date = new Date(now)
  const minutes = String(date.getMinutes()).padStart(2, '0')
  const hours = date.getHours()
  if (hour24) return `${String(hours).padStart(2, '0')}:${minutes}`
  return `${hours % 12 || 12}:${minutes} ${hours < 12 ? 'AM' : 'PM'}`
}

/** The overlay's text at `now`. A countdown stops at 0:00. */
export function overlayText(overlay: OverlayPicture | Overlay, now: number): string {
  if (overlay.type === 'countdown') return clockText(Math.ceil((overlay.endsAt - (overlay.pausedAt ?? now)) / 1000))
  if (overlay.type === 'clock') return clockFace(now, overlay.hour24)
  return overlay.text
}
