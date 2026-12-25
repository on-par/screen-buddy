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

  it('F3 and F4 (or ⌘⌥3 and ⌘⌥4) clear Lower third and Overlay, and restore them when pressed again (13.7)', () => {
    const all = [...showing, { kind: 'lowerThird' as const, cleared: false }, { kind: 'overlay' as const, cleared: true }]
    expect(keyAction(press('F3'), all)).toEqual({ type: 'clear_layer', layer: 'lowerThird' })
    expect(keyAction(press('F4'), all)).toEqual({ type: 'restore_layer', layer: 'overlay' })
    expect(keyAction(chord('Digit3'), all)).toEqual({ type: 'clear_layer', layer: 'lowerThird' })
    expect(keyAction(chord('Digit4'), all)).toEqual({ type: 'restore_layer', layer: 'overlay' })
    expect(keyAction(press('F5'), all)).toBeNull()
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
    expect(keyAction(chord('Digit5'), showing)).toBeNull()
    expect(keyAction(press('¡', { code: 'Digit1', altKey: true }), showing)).toBeNull()
    expect(keyAction(press('1', { code: 'Digit1', metaKey: true }), showing)).toBeNull()
  })

  it('Esc clears all, even when everything is already cleared: it never restores (33)', () => {
    expect(keyAction(press('Escape'), showing)).toEqual({ type: 'clear_all' })
    expect(keyAction(press('Escape'), cleared)).toEqual({ type: 'clear_all' })
  })

  it('ignores other keys and ⌘ or ⌥ combos', () => {
    expect(keyAction(press('a'), showing)).toBeNull()
    expect(keyAction(press('F6'), showing)).toBeNull()
    expect(keyAction(press(' ', { metaKey: true }), showing)).toBeNull()
    expect(keyAction(press('F2', { altKey: true }), showing)).toBeNull()
  })
})

it('A3 transport keys operate on the current video without advancing the service', () => {
  const video = { itemId: 'v', slideId: 's', title: 'Video', url: '', clock: { playing: true as const, startAt: 1000 }, duration: 20, sound: true, volume: 1 }
  const action = (key: string) => keyAction(press(key, { shiftKey: true }), showing, video, 9000)
  expect(action('K')).toEqual({ type: 'pause_video' })
  expect(action('R')).toEqual({ type: 'restart_video' })
  expect(action('M')).toEqual({ type: 'set_cue_video', itemId: 'v', slideId: 's', sound: false })
  expect(action('ArrowLeft')).toEqual({ type: 'seek_video', seconds: 3 })
  expect(action('ArrowRight')).toEqual({ type: 'seek_video', seconds: 13 })
  expect(keyAction(press('k'), showing, video, 22000)).toEqual({ type: 'play_video' })
})

const held = (key: string, hold: 'black' | 'logo' | null) => keyAction(press(key), showing, null, 0, hold)

it('B and L hold the audience on Black or Logo, switch between them, and let go when pressed again', () => {
  expect(held('b', null)).toEqual({ type: 'set_hold', hold: 'black' })
  expect(held('B', 'black')).toEqual({ type: 'set_hold', hold: null })
  expect(held('l', 'black')).toEqual({ type: 'set_hold', hold: 'logo' })
  expect(held('L', 'logo')).toEqual({ type: 'set_hold', hold: null })
  for (const more of [{ metaKey: true }, { altKey: true }, { ctrlKey: true }]) expect(keyAction(press('b', more), showing)).toBeNull()
})
