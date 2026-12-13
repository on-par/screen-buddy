import { describe, expect, it } from 'vitest'
import { keyAction, type KeyPress } from './keys'

const press = (key: string, more: Partial<KeyPress> = {}): KeyPress => ({ key, code: '', metaKey: false, altKey: false, ...more })
const showing = [
  { kind: 'background' as const, cleared: false },
  { kind: 'slide' as const, cleared: false },
]
const chord = (code: string) => press('¡', { code, metaKey: true, altKey: true })
const cleared = showing.map((l) => ({ ...l, cleared: true }))

describe('Show shortcuts', () => {
  it('Space and → go to the next cue, ← to the previous one (31)', () => {
    expect(keyAction(press(' '), showing)).toEqual({ type: 'next' })
    expect(keyAction(press('ArrowRight'), showing)).toEqual({ type: 'next' })
    expect(keyAction(press('ArrowLeft'), showing)).toEqual({ type: 'prev' })
  })

  it('F1 and F2 clear Background and Slide, and restore them when pressed again (33)', () => {
    expect(keyAction(press('F1'), showing)).toEqual({ type: 'clear_layer', layer: 'background' })
    expect(keyAction(press('F2'), showing)).toEqual({ type: 'clear_layer', layer: 'slide' })
    expect(keyAction(press('F1'), cleared)).toEqual({ type: 'restore_layer', layer: 'background' })
    expect(keyAction(press('F2'), cleared)).toEqual({ type: 'restore_layer', layer: 'slide' })
  })

  it('each F key looks at its own layer (33)', () => {
    const mixed = [
      { kind: 'background' as const, cleared: true },
      { kind: 'slide' as const, cleared: false },
    ]
    expect(keyAction(press('F2'), mixed)).toEqual({ type: 'clear_layer', layer: 'slide' })
    expect(keyAction(press('F1'), mixed)).toEqual({ type: 'restore_layer', layer: 'background' })
  })

  it('⌘⌥1 and ⌘⌥2 do the same as F1 and F2, for Macs with media keys', () => {
    expect(keyAction(chord('Digit1'), showing)).toEqual({ type: 'clear_layer', layer: 'background' })
    expect(keyAction(chord('Digit2'), cleared)).toEqual({ type: 'restore_layer', layer: 'slide' })
    expect(keyAction(chord('Digit3'), showing)).toBeNull()
    expect(keyAction(press('¡', { code: 'Digit1', altKey: true }), showing)).toBeNull()
    expect(keyAction(press('1', { code: 'Digit1', metaKey: true }), showing)).toBeNull()
  })

  it('Esc clears all, even when everything is already cleared: it never restores (33)', () => {
    expect(keyAction(press('Escape'), showing)).toEqual({ type: 'clear_all' })
    expect(keyAction(press('Escape'), cleared)).toEqual({ type: 'clear_all' })
  })

  it('ignores other keys and ⌘ or ⌥ combos', () => {
    expect(keyAction(press('a'), showing)).toBeNull()
    expect(keyAction(press('F3'), showing)).toBeNull()
    expect(keyAction(press(' ', { metaKey: true }), showing)).toBeNull()
    expect(keyAction(press('F2', { altKey: true }), showing)).toBeNull()
  })
})
