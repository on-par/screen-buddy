import { expect, it } from 'vitest'
import { allSlides, changesIn, copyOfSlide, draftOf, isChanged, neighbour, newSlide, replaceSlide, splitText } from './slide-draft'

const sections = [
  { id: 'v', name: 'Verse 1', slides: [{ id: 'v-1', lines: ['a', 'b'] }, { id: 'v-2', lines: ['c'] }] },
  { id: 'c', name: 'Chorus', slides: [{ id: 'c-1', lines: ['d'] }] },
]

it('has nothing to save until the words change; blank lines and edge spaces are not a change', () => {
  const draft = draftOf(sections)
  expect(changesIn(sections, draft)).toEqual([])
  expect(changesIn(sections, replaceSlide(draft, 'v-1', (s) => [{ ...s, text: ' a \n\nb\n' }]))).toEqual([])
})

it('saves only the sections that changed, with new slides carrying no id', () => {
  const draft = replaceSlide(draftOf(sections), 'v-1', (s) => [{ ...s, text: 'a' }, { key: 'new-1', text: 'b\n' }])
  expect(changesIn(sections, draft)).toEqual([
    { id: 'v', slides: [{ id: 'v-1', lines: ['a'] }, { lines: ['b'] }, { id: 'v-2', lines: ['c'] }] },
  ])
  expect(changesIn(sections, replaceSlide(draftOf(sections), 'c-1', () => []))).toEqual([{ id: 'c', slides: [] }])
})

it('a copy names the slide it came from, even when made from another unsaved copy', () => {
  const twice = replaceSlide(draftOf(sections), 'c-1', (s) => {
    const copy = copyOfSlide(s, 'new-1')
    return [s, copy, copyOfSlide(copy, 'new-2', 'e')]
  })
  expect(changesIn(sections, twice)).toEqual([
    { id: 'c', slides: [{ id: 'c-1', lines: ['d'] }, { copyOf: 'c-1', lines: ['d'] }, { copyOf: 'c-1', lines: ['e'] }] },
  ])
  expect(copyOfSlide({ key: 'new-0', text: 'x' }, 'new-1')).toEqual({ key: 'new-1', text: 'x' })
})

it('an empty slide after a designed one, or after its unsaved copy, has the same look; after a plain one it does not', () => {
  const designed = [{ slides: [{ id: 'a', design: {} }, { id: 'b' }] }]
  expect(newSlide(designed, { key: 'a', id: 'a', text: 'x' }, 'new-1')).toEqual({ key: 'new-1', text: '', copyOf: 'a' })
  expect(newSlide(designed, { key: 'new-1', copyOf: 'a', text: 'x' }, 'new-2')).toEqual({ key: 'new-2', text: '', copyOf: 'a' })
  expect(newSlide(designed, { key: 'b', id: 'b', text: 'x' }, 'new-1')).toEqual({ key: 'new-1', text: '' })
})

it('splits at the cursor, unless one side would be empty', () => {
  expect(splitText('one\ntwo', 4)).toEqual(['one', 'two'])
  expect(splitText('one two', 3)).toEqual(['one', 'two'])
  expect(splitText('one\ntwo', 0)).toBeNull()
  expect(splitText('one\n', 4)).toBeNull()
})

it('selects the next slide after a delete, across sections, or the one before at the end', () => {
  const draft = draftOf(sections)
  expect(allSlides(draft).map((s) => s.key)).toEqual(['v-1', 'v-2', 'c-1'])
  expect(neighbour(draft, 'v-2')).toBe('c-1')
  expect(neighbour(draft, 'c-1')).toBe('v-2')
  expect(neighbour(draftOf([{ id: 'x', name: 'X', slides: [{ id: 'x-1', lines: ['x'] }] }]), 'x-1')).toBeNull()
})

it('a slide with indented lines is unchanged until someone types in it', () => {
  const text = [{ id: 't', name: 'Text', slides: [{ id: 't-1', lines: ['One', '  in '] }, { id: 't-2', lines: ['Two'] }] }]
  const draft = draftOf(text)
  expect(changesIn(text, draft)).toEqual([])
  expect(changesIn(text, replaceSlide(draft, 't-2', (s) => [{ ...s, text: '2' }]))).toEqual([
    { id: 't', slides: [{ id: 't-1', lines: ['One', '  in '] }, { id: 't-2', lines: ['2'] }] },
  ])
  expect(changesIn(text, replaceSlide(draft, 't-1', (s) => [{ ...s, text: 'One\nin' }]))[0]?.slides[0]?.lines).toEqual(['One', 'in'])
})

it('marks a slide changed when saving it would change its words; a new slide always is', () => {
  expect(isChanged('One\n  in ', ['One', '  in '])).toBe(false)
  expect(isChanged(' One \n\n', ['One'])).toBe(false)
  expect(isChanged('Two', ['One'])).toBe(true)
  expect(isChanged('Two', undefined)).toBe(true)
})
