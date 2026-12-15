import { expect, it } from 'vitest'
import { apply, initialState } from './show'
import { emptyService } from './songs'
import { buildView } from './view'

const state = initialState(emptyService(), { operatorId: 'mac', displays: [] }, 0, {}, [
  { id: 'a', name: 'Main', layout: 'stage', target: { type: 'window' } },
  { id: 'b', name: 'Lobby', layout: 'full', target: { type: 'window' } },
])

it('renames a screen even when changing only capitalization, keeping the layout and output', () => {
  const result = apply(state, { type: 'rename_screen', screenId: 'a', name: ' MAIN ' }, 1)
  if (!result.ok) throw new Error(result.error)
  expect(buildView(result.state).screens).toMatchObject([
    { name: 'MAIN', layout: 'stage', port: 'Window' },
    { name: 'Lobby' },
  ])
})

it.each([
  ['a', ' lobby ', 'That name is taken.'],
  ['a', '  ', 'Name the screen.'],
  ['absent', 'Side', 'No such screen.'],
])('rejects renaming %s to "%s"', (screenId, name, error) => {
  expect(apply(state, { type: 'rename_screen', screenId, name }, 1)).toEqual({ ok: false, error })
})
