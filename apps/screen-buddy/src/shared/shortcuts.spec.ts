import { describe, expect, it } from 'vitest'
import { keyAction, type KeyPress } from './keys'
import type { Action } from './model'
import { hint, isHelpKey, SHORTCUTS, type ShortcutId } from './shortcuts'

const layers = (['background', 'slide', 'lowerThird', 'overlay'] as const).map((kind) => ({ kind, cleared: false }))
const video = { itemId: 'v', slideId: 's', title: 'Video', url: '', clock: { playing: true as const, startAt: 1000 }, duration: 20, sound: true, volume: 1 }
const NAMED: Record<string, string> = { Space: ' ', '→': 'ArrowRight', '←': 'ArrowLeft', Esc: 'Escape' }

/** The key press a listed shortcut stands for ("⌥⌘1", "⇧→", "Space"). */
function pressOf(keys: string): KeyPress {
  const name = keys.replace(/[⌘⌥⇧]/g, '')
  return {
    key: NAMED[name] ?? name, code: /^\d$/.test(name) ? `Digit${name}` : name,
    metaKey: keys.includes('⌘'), altKey: keys.includes('⌥'), shiftKey: keys.includes('⇧'),
  }
}
const actionOf = (press: KeyPress) => keyAction(press, layers, video, 9000)

/** What each listed Show shortcut must do, as the real key handler sees it. */
const DOES: Partial<Record<ShortcutId, Action>> = {
  next: { type: 'next' },
  prev: { type: 'prev' },
  black: { type: 'set_hold', hold: 'black' },
  logo: { type: 'set_hold', hold: 'logo' },
  clearAll: { type: 'clear_all' },
  background: { type: 'clear_layer', layer: 'background' },
  slide: { type: 'clear_layer', layer: 'slide' },
  lowerThird: { type: 'clear_layer', layer: 'lowerThird' },
  overlay: { type: 'clear_layer', layer: 'overlay' },
  play: { type: 'pause_video' },
  restart: { type: 'restart_video' },
  sound: { type: 'set_cue_video', itemId: 'v', slideId: 's', sound: false },
  back: { type: 'seek_video', seconds: 3 },
  forward: { type: 'seek_video', seconds: 13 },
}
const listed = SHORTCUTS.flatMap((group): readonly { id: ShortcutId; keys: readonly string[] }[] => group.items)

describe('the shortcut list', () => {
  it.each(Object.entries(DOES))('%s does what the key handler does, with every key it names', (id, action) => {
    const keys = listed.find((s) => s.id === id)?.keys ?? []
    expect(keys.length).toBeGreaterThan(0)
    for (const key of keys) expect(actionOf(pressOf(key))).toEqual(action)
  })

  it('names every key the Show handler answers to', () => {
    const named = new Set(listed.flatMap((s) => s.keys))
    const plain = ['Space', '→', '←', 'Esc', ...Array.from({ length: 26 }, (_, i) => String.fromCharCode(65 + i)), ...Array.from({ length: 12 }, (_, i) => `F${i + 1}`)]
    const chords = Array.from({ length: 10 }, (_, i) => `⌥⌘${i}`)
    const answered = [...plain, ...chords, '⇧→', '⇧←'].filter((keys) => actionOf(pressOf(keys)))
    expect(answered.filter((keys) => !named.has(keys))).toEqual([])
  })

  it('lists each key once', () => {
    const keys = listed.flatMap((s) => s.keys)
    expect(new Set(keys).size).toBe(keys.length)
  })

  it('a tooltip carries the shortcut keys', () => {
    expect(hint('undo')).toContain('⌘Z')
    expect(hint('slide', 'Restore Slide')).toMatch(/^Restore Slide .*F2/)
  })
})

const press = (key: string, more: Partial<KeyPress> = {}): KeyPress => ({ key, code: 'Slash', metaKey: false, altKey: false, shiftKey: true, ...more })

it('? opens the list, but not with ⌘, ⌥ or ⌃ held, and no other key does', () => {
  expect(isHelpKey(press('?'))).toBe(true)
  expect(isHelpKey(press('/'))).toBe(false)
  for (const held of [{ metaKey: true }, { altKey: true }, { ctrlKey: true }]) expect(isHelpKey(press('?', held))).toBe(false)
})
