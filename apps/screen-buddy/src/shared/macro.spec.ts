import { describe, expect, it } from 'vitest'
import { isMacro, isMacroInput, macroKey } from './macro'

const input = (step: unknown, rest = {}) => ({ name: 'x', steps: [step], ...rest })
const item = { on: 'item_shown', itemId: 'song-1' }

describe('what counts as a macro', () => {
  it.each([
    { do: 'show_item', itemId: 'song-1' }, { do: 'start_timer', itemId: 'countdown-1' }, { do: 'next' }, { do: 'fade_music' }, { do: 'stop_music' },
    { do: 'stage_view', view: 'worship', screen: null }, { do: 'stage_view', view: 'sermon', screen: 'Band' },
    { do: 'lower_third', content: { title: 'Ana', subtitle: '' } }, { do: 'lower_third', content: { title: 'Ana', subtitle: '', hideAfter: 5 } },
    { do: 'clear', layer: 'all' }, { do: 'clear', layer: 'slide' }, { do: 'restore', layer: 'overlay' }, { do: 'wait', seconds: 1 }, { do: 'wait', seconds: 600 },
  ])('takes the step %j', (step) => expect(isMacroInput(input(step))).toBe(true))

  it.each([
    null, 'next', { do: 'go_live' }, { do: 'end_show' }, { do: 'show_item' }, { do: 'start_timer', itemId: 3 },
    { do: 'stage_view', view: 'choir', screen: null }, { do: 'stage_view', view: 'sermon' },
    { do: 'lower_third' }, { do: 'lower_third', content: { title: 'Ana' } }, { do: 'lower_third', content: { subtitle: '' } }, { do: 'lower_third', content: { title: 'Ana', subtitle: '', hideAfter: 0 } },
    { do: 'clear', layer: 'screen' }, { do: 'restore', layer: 'all' }, { do: 'wait' }, { do: 'wait', seconds: 0 }, { do: 'wait', seconds: 1.5 }, { do: 'wait', seconds: 601 },
  ])('refuses the step %j', (step) => expect(isMacroInput(input(step))).toBe(false))

  it('checks the rest of it', () => {
    const next = { do: 'next' }
    expect(isMacroInput(input(next, { key: '9', trigger: item }))).toBe(true)
    for (const rest of [{ key: '0' }, { key: 1 }, { name: 1 }, { trigger: null }, { trigger: { ...item, on: 'sunrise' } }, { trigger: { on: 'item_shown' } }, { steps: 'next' }]) {
      expect(isMacroInput(input(next, rest))).toBe(false)
    }
    expect(isMacroInput({ name: 'x', steps: Array.from({ length: 50 }, () => next) })).toBe(true)
    expect(isMacroInput({ name: 'x', steps: Array.from({ length: 51 }, () => next) })).toBe(false)
    expect(isMacroInput(null)).toBe(false)
    expect(isMacro(input(next))).toBe(false)
    expect(isMacro(input(next, { id: 4 }))).toBe(false)
    expect(isMacro(input(next, { id: 'macro-1' }))).toBe(true)
  })
})

describe('number keys', () => {
  const macros = [{ id: 'macro-1' }, { id: 'macro-2', key: '4' }]
  const press = { key: '4', code: 'Digit4', metaKey: false, altKey: false }
  it('runs the macro on a key pressed by itself', () => {
    expect(macroKey(press, macros)).toEqual({ type: 'run_macro', macroId: 'macro-2' })
    expect(macroKey({ ...press, key: '5' }, macros)).toBeNull()
    for (const held of ['metaKey', 'altKey', 'ctrlKey', 'shiftKey']) expect(macroKey({ ...press, [held]: true }, macros)).toBeNull()
  })
})
