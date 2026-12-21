import type { Action, LayerKind } from './model'

import { positionAt } from './media'
import type { VideoView } from './view'

export interface KeyPress {
  shiftKey?: boolean
  ctrlKey?: boolean
  key: string
  code: string
  metaKey: boolean
  altKey: boolean
}

/** Clear a layer, or restore it when it is cleared (F1 to F4, spec 13.6). */
export const toggle = (layer: LayerKind, layers: { kind: LayerKind; cleared: boolean }[]): Action => ({
  type: layers.find((l) => l.kind === layer)?.cleared ? 'restore_layer' : 'clear_layer',
  layer,
})

/**
 * Show-view shortcuts (spec 15) for the layers this slice has: Space/→ Next, ← Prev,
 * F1 / ⌘⌥1 Background and F2 / ⌘⌥2 Slide (clear, press again to restore), Esc clears all.
 */
export function keyAction(press: KeyPress, layers: { kind: LayerKind; cleared: boolean }[], video?: VideoView | null, now = Date.now()): Action | null {
  if (press.metaKey && press.altKey) {
    if (press.code === 'Digit1') return toggle('background', layers)
    if (press.code === 'Digit2') return toggle('slide', layers)
    return null
  }
  if (press.metaKey || press.altKey) return null
  if (press.ctrlKey) return null
  if (video) {
    const { clock, duration, itemId, slideId, sound } = video
    const position = positionAt(clock, duration, now)
    switch (press.key.toLowerCase()) {
      case 'k': return { type: video.queued || (clock.playing && position < duration) ? 'pause_video' : 'play_video' }
      case 'r': return { type: 'restart_video' }
      case 'm': return { type: 'set_cue_video', itemId, slideId, sound: !sound }
    }
    if (press.shiftKey && press.key === 'ArrowRight') return { type: 'seek_video', seconds: position + 5 }
    if (press.shiftKey && press.key === 'ArrowLeft') return { type: 'seek_video', seconds: position - 5 }
  }
  switch (press.key) {
    case ' ':
    case 'ArrowRight':
      return { type: 'next' }
    case 'ArrowLeft':
      return { type: 'prev' }
    case 'F1':
      return toggle('background', layers)
    case 'F2':
      return toggle('slide', layers)
    case 'Escape':
      return { type: 'clear_all' }
    default:
      return null
  }
}
