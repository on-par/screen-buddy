import { describe, expect, it } from 'vitest'
import { dropGroup, dropOnGroup, dropOnItem, inOrder, stepGroup, stepItem } from './groups'

const groups = [{ id: 'worship', name: 'Worship' }, { id: 'empty', name: 'Offering' }, { id: 'sermon', name: 'Sermon' }]
const items = [
  { id: 'welcome' },
  { id: 'song1', groupId: 'worship' }, { id: 'song2', groupId: 'worship' }, { id: 'song3', groupId: 'worship' },
  { id: 'notes', groupId: 'sermon' }, { id: 'verse', groupId: 'sermon' },
]
const sectioned = items.slice(1)

describe('the order of a service with sections', () => {
  it('goes section by section, with items in no section first and the order inside each kept', () => {
    const mixed = [{ id: 'a', groupId: 'sermon' }, { id: 'b', groupId: 'worship' }, { id: 'c' }, { id: 'd', groupId: 'worship' }]
    expect(inOrder(mixed, groups).map((i) => i.id)).toEqual(['c', 'b', 'd', 'a'])
  })
})

describe('moving an item one place', () => {
  it.each([
    ['down inside its section', 'song1', 1, { before: 'song3', groupId: 'worship' }],
    ['down to the end of its section', 'song2', 1, { before: null, groupId: 'worship' }],
    ['up inside its section', 'song3', -1, { before: 'song2', groupId: 'worship' }],
    ['down past the end, into an empty section', 'song3', 1, { before: null, groupId: 'empty' }],
    ['down from no section to the top of the first', 'welcome', 1, { before: 'song1', groupId: 'worship' }],
    ['up past the top, to the end of the section above', 'notes', -1, { before: null, groupId: 'empty' }],
    ['up out of the first section, beside items in none', 'song1', -1, { before: null, groupId: null }],
  ] as const)('%s', (_name, id, step, place) => {
    expect(stepItem(items, groups, id, step)).toEqual(place)
  })

  it('stops at both ends of the service', () => {
    expect(stepItem(items, groups, 'verse', 1)).toBeNull()
    expect(stepItem(items, groups, 'welcome', -1)).toBeNull()
    expect(stepItem(sectioned, groups, 'song1', -1)).toBeNull()
    expect(stepItem(items, groups, 'gone', 1)).toBeNull()
  })

  it('works in a service without sections', () => {
    const flat = [{ id: 'a' }, { id: 'b' }, { id: 'c' }]
    expect(stepItem(flat, [], 'a', 1)).toEqual({ before: 'c', groupId: null })
    expect(stepItem(flat, [], 'c', -1)).toEqual({ before: 'b', groupId: null })
    expect(stepItem(flat, [], 'c', 1)).toBeNull()
  })
})

describe('dropping an item', () => {
  it('on another item takes its place, in its section', () => {
    expect(dropOnItem(items, 'verse', 'song2')).toEqual({ before: 'song2', groupId: 'worship' })
    expect(dropOnItem(items, 'song1', 'song2')).toEqual({ before: 'song3', groupId: 'worship' })
    expect(dropOnItem(items, 'song1', 'song3')).toEqual({ before: null, groupId: 'worship' })
    expect(dropOnItem(items, 'song1', 'notes')).toEqual({ before: 'verse', groupId: 'sermon' })
    expect(dropOnItem(items, 'song1', 'welcome')).toEqual({ before: 'welcome', groupId: null })
  })

  it('on itself, or something that is not an item, does nothing', () => {
    expect(dropOnItem(items, 'song1', 'song1')).toBeNull()
    expect(dropOnItem(items, 'gone', 'song1')).toBeNull()
    expect(dropOnItem(items, 'song1', 'gone')).toBeNull()
  })

  it('on a heading goes first in that section, or last when it is collapsed', () => {
    expect(dropOnGroup(items, 'song1', 'sermon', false)).toEqual({ before: 'notes', groupId: 'sermon' })
    expect(dropOnGroup(items, 'notes', 'sermon', false)).toEqual({ before: 'verse', groupId: 'sermon' })
    expect(dropOnGroup(items, 'song1', 'sermon', true)).toEqual({ before: null, groupId: 'sermon' })
    expect(dropOnGroup(items, 'song1', 'empty', false)).toEqual({ before: null, groupId: 'empty' })
  })
})

describe('moving a section one place', () => {
  it('goes before the section above, after the one below, and stops at the edges', () => {
    expect(stepGroup(groups, 'empty', -1)).toBe('worship')
    expect(stepGroup(groups, 'worship', 1)).toBe('sermon')
    expect(stepGroup(groups, 'empty', 1)).toBeNull()
    expect(stepGroup(groups, 'worship', -1)).toBeUndefined()
    expect(stepGroup(groups, 'sermon', 1)).toBeUndefined()
    expect(stepGroup(groups, 'gone', 1)).toBeUndefined()
  })
})

it('a section dropped on another takes its place, and above every section it goes first', () => {
  expect(dropGroup(groups, 'worship', 'empty')).toBe('sermon')
  expect(dropGroup(groups, 'worship', 'sermon')).toBeNull()
  expect(dropGroup(groups, 'sermon', 'worship')).toBe('worship')
  expect(dropGroup(groups, 'sermon', null)).toBe('worship')
  for (const [id, over] of [['worship', null], ['empty', 'empty'], ['gone', 'worship']] as const) expect(dropGroup(groups, id, over)).toBeUndefined()
})
