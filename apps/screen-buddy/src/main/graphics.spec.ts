import { expect, it } from 'vitest'
import { fileRef } from '../shared/media'
import { apply, initialState } from './show'
import { snapshotOf } from './snapshot'
import { emptyService } from './songs'

const overlay = (content: unknown) => ({ type: 'set_layer_content', layer: 'overlay', content })
const lower = { type: 'set_layer_content', layer: 'lowerThird', content: { title: 'Speaker', subtitle: 'Pastor' } }

function setup() {
  let state = initialState(emptyService(), { operatorId: 'mac', displays: [] }, 0)
  const act = (action: unknown, now = 1000) => {
    const result = apply(state, action, now)
    if (!result.ok) throw new Error(result.error)
    state = result.state
    return state.selectedItemId
  }
  const snapshot = () => snapshotOf(state.service, state.changedAt, state.appStyle, state.video)
  return { act, snapshot }
}

it('shows a title and message together, and restores the prior cleared state on undo', () => {
  const { act, snapshot } = setup()
  act({ ...lower, opacity: 0.4 })
  const message = { type: 'message', text: 'Welcome!', placement: 'chip' }
  act(overlay(message))
  expect(snapshot().layers).toEqual([
    { kind: 'lowerThird', content: lower.content, opacity: 0.4 },
    { kind: 'overlay', content: message, opacity: 1 },
  ])
  act({ type: 'clear_layer', layer: 'lowerThird' })
  act({ ...lower, content: { title: 'Music', subtitle: '' } })
  expect(snapshot().layers[0]).toMatchObject({ kind: 'lowerThird', content: { title: 'Music' }, opacity: 0.4 })
  act({ type: 'undo' })
  expect(snapshot().layers.map(l => l.kind)).toEqual(['overlay'])
  act({ type: 'restore_layer', layer: 'lowerThird' })
  expect(snapshot().layers[0]).toMatchObject({ content: lower.content })
})

it('countdown, clock, clear and history keep the original countdown deadline and video clock', () => {
  const { act, snapshot } = setup()
  act({ type: 'add_media', file: fileRef('/media/intro.mp4'), duration: 60 })
  act({ type: 'next' })
  const video = snapshot().layers[0]
  expect(video).toMatchObject({ kind: 'media', clock: expect.any(Object) })
  act(overlay({ type: 'countdown', seconds: 30 }), 2000)
  const timer = { type: 'countdown', startedAt: 2000, endsAt: 32000 }
  expect(snapshot().layers).toEqual([video, { kind: 'overlay', content: timer, opacity: 1 }])
  act({ type: 'clear_layer', layer: 'overlay' }, 3000)
  act({ type: 'restore_layer', layer: 'overlay' }, 4000)
  const clock = { type: 'clock', hour24: false }
  act(overlay(clock), 5000)
  expect(snapshot().layers[1]).toMatchObject({ content: clock })
  act({ type: 'undo' }, 6000)
  expect(snapshot().layers).toEqual([video, { kind: 'overlay', content: timer, opacity: 1 }])
  act({ type: 'redo' }, 7000)
  expect(snapshot().layers[1]).toMatchObject({ content: clock })
  act({ type: 'undo' }, 8000)
  act({ type: 'undo' }, 9000)
  expect(snapshot().layers).toEqual([video])
  act({ type: 'redo' }, 10000)
  expect(snapshot().layers[1]).toMatchObject({ content: timer })
})

it.each([
  [{ seconds: 45 }, new Date(2026, 0, 1, 11, 0, 50)],
  [{ until: '11:01' }, new Date(2026, 0, 1, 11, 1)],
  [{ until: '11:00' }, new Date(2026, 0, 2, 11)],
])('starts a countdown item using its local deadline %j', (time, deadline) => {
  const { act, snapshot } = setup()
  const itemId = act({ type: 'add_countdown', title: 'Start', ...time })
  const startedAt = new Date(2026, 0, 1, 11, 0, 5).getTime()
  act(overlay({ type: 'countdown', itemId }), startedAt)
  expect(snapshot().layers[0]).toMatchObject({ content: { type: 'countdown', itemId, startedAt, endsAt: deadline.getTime() } })
})

it.each([
  { ...lower, layer: 'slide' }, { ...lower, content: null }, { ...lower, content: { title: ' ', subtitle: '' } },
  { ...lower, opacity: -0.1 }, { ...lower, opacity: 1.01 }, { ...lower, opacity: NaN },
  overlay({ type: 'clock', hour24: 'yes' }),
  overlay({ type: 'message', text: ' ', placement: 'chip' }),
  overlay({ type: 'message', text: 'A\nB', placement: 'banner' }),
  overlay({ type: 'message', text: 'Hello', placement: 'middle' }),
  overlay({ type: 'countdown', seconds: 0 }), overlay({ type: 'countdown', seconds: 1.5 }),
  overlay({ type: 'countdown', seconds: Number.MAX_SAFE_INTEGER }),
  overlay({ type: 'countdown', itemId: 'missing' }),
  overlay({ type: 'countdown', seconds: 5, itemId: 'missing' }),
  overlay({ type: 'countdown', endsAt: 10000 }),
])('rejects invalid graphics %j', action => {
  const { act } = setup()
  expect(() => act(action)).toThrow()
})
