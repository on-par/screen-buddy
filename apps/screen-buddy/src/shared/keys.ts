import type { Action, LayerKind } from './model'

export interface KeyPress {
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
export function keyAction(press: KeyPress, layers: { kind: LayerKind; cleared: boolean }[]): Action | null {
  if (press.metaKey && press.altKey) {
    if (press.code === 'Digit1') return toggle('background', layers)
    if (press.code === 'Digit2') return toggle('slide', layers)
    return null
  }
  if (press.metaKey || press.altKey) return null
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
