import { expect, it } from 'vitest'
import { overlayText } from '../shared/overlay'
import { forScreen, snapshotOf } from '../main/snapshot'
import { emptyService } from '../main/songs'

const content = { type: 'countdown', startedAt: 1000, endsAt: 62000 } as const

it('counts down by whole seconds on every output and holds at zero (37)', () => {
  const full = snapshotOf({ ...emptyService(), layers: [
    { kind: 'lowerThird', content: { title: 'Speaker', subtitle: 'Welcome' }, opacity: 1, cleared: false },
    { kind: 'overlay', content, opacity: 0.8, cleared: false },
  ] }, 1000)
  expect(full.layers.map(l => l.kind)).toEqual(['lowerThird', 'overlay'])
  expect(forScreen(full, null, 'stage').layers).toEqual([{ kind: 'overlay', overlay: { type: 'countdown', endsAt: 62000, title: 'Countdown' }, opacity: 0.8 }])
  expect([1000, 1999, 2000, 61000, 62000, 70000].map(t => overlayText(content, t)))
    .toEqual(['1:01', '1:01', '1:00', '0:01', '0:00', '0:00'])
})

it('uses local time in the selected format and keeps messages literal', () => {
  const now = new Date(2026, 1, 1, 13, 4).getTime()
  expect(overlayText({ type: 'clock', hour24: true }, now)).toBe('13:04')
  expect(overlayText({ type: 'clock', hour24: false }, now)).toBe('1:04 PM')
  expect(overlayText({ type: 'message', text: '<Welcome>', placement: 'chip' }, now)).toBe('<Welcome>')
})
