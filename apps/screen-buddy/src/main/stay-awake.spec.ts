import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { FakeDisplays } from './fake-displays'
import { runShow, type Show } from './outputs'
import { emptyService } from './songs'
import { blockerNeeded } from './stay-awake'

const bounds = { x: 0, y: 0, width: 1280, height: 720 }
let show: Show
beforeEach(() => {
  vi.useFakeTimers({ now: new Date(2026, 11, 27, 8, 0, 0) })
  const windows = { open: () => ({ show: () => undefined, close: () => undefined }) }
  show = runShow(new FakeDisplays([{ id: '1', label: 'Mac', bounds }]), windows, { getBounds: () => bounds, setBounds: () => undefined }, emptyService())
  show.act({ type: 'add_screen', name: 'Main', target: { type: 'window' } })
  show.act({ type: 'add_text_item', title: 'Welcome', text: 'Good morning' })
})
afterEach(() => {
  show.stop()
  vi.useRealTimers()
})

it('keeps the display on while the show is live, and lets the Mac sleep again after it ends', () => {
  expect(blockerNeeded(show)).toBeNull()
  show.act({ type: 'go_live' })
  expect(blockerNeeded(show)).toBe('prevent-display-sleep')
  show.act({ type: 'end_show' })
  expect(blockerNeeded(show)).toBeNull()
})

it('off air, keeps only the Mac awake while Auto is on and something is coming up; live, the display too', () => {
  show.act({ type: 'arm_macros', armed: true })
  expect(blockerNeeded(show)).toBeNull()
  const itemId = show.view().items[0]?.id
  expect(show.act({ type: 'save_scheduled', event: { run: { do: 'show_item', itemId }, time: '09:00', repeat: { weekdays: [0] } } })).toEqual({ ok: true })
  expect(blockerNeeded(show)).toBe('prevent-app-suspension')
  show.act({ type: 'go_live' })
  expect(blockerNeeded(show)).toBe('prevent-display-sleep')
  show.act({ type: 'end_show' })
  show.act({ type: 'arm_macros', armed: false })
  expect(blockerNeeded(show)).toBeNull()
})
