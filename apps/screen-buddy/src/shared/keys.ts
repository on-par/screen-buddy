import type { Action, LayerKind } from './model'

import { positionAt } from './media'
import { toggleHold, type Hold } from './hold'
import type { VideoView } from './view'

export interface KeyPress {
  shiftKey?: boolean
  ctrlKey?: boolean
  key: string
  code: string
  metaKey: boolean
  altKey: boolean
}

const FKEY_LAYERS: Partial<Record<string, LayerKind>> = { F1: 'background', F2: 'slide', F3: 'lowerThird', F4: 'overlay' }

/** Clear a layer, or restore it when it is cleared (F1 to F4, spec 13.6). */
export const toggle = (layer: LayerKind, layers: { kind: LayerKind; cleared: boolean }[]): Action => ({
  type: layers.find((l) => l.kind === layer)?.cleared ? 'restore_layer' : 'clear_layer',
  layer,
})

/**
 * Show-view shortcuts (spec 15): Space/→ Next, ← Prev, F1 to F4 (or ⌘⌥1 to ⌘⌥4) clear Background, Slide,
 * Lower third and Overlay (press again to restore), Esc clears all.
 * B and L hold the audience on Black or Logo (press again to let go).
 */
export function keyAction(press: KeyPress, layers: { kind: LayerKind; cleared: boolean }[], video?: VideoView | null, now = Date.now(), hold: Hold | null = null): Action | null {
  if (press.metaKey && press.altKey) {
    const layer = FKEY_LAYERS[press.code.replace('Digit', 'F')]
    return layer ? toggle(layer, layers) : null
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
  switch (press.key.toLowerCase()) {
    case 'b':
      return toggleHold('black', hold)
    case 'l':
      return toggleHold('logo', hold)
  }
  switch (press.key) {
    case ' ':
    case 'ArrowRight':
      return { type: 'next' }
    case 'ArrowLeft':
      return { type: 'prev' }
    case 'Escape':
      return { type: 'clear_all' }
    default: {
      const layer = FKEY_LAYERS[press.key]
      return layer ? toggle(layer, layers) : null
    }
  }
}
