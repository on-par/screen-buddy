import { describe, expect, it } from 'vitest'
import { addInput, NOTES_MESSAGE, NOTHING_SKIPPED, parseNotes, type NotesDoc } from '../shared/notes'
import { apply, initialState, type ShowState } from './show'
import { emptyService } from './songs'
import { buildView } from './view'

const world = { displays: [{ id: '1', label: 'Laptop', bounds: { x: 0, y: 0, width: 1512, height: 982 } }], operatorId: '1' }

function act(state: ShowState, action: unknown): ShowState {
  const result = apply(state, action, 1000)
  if (!result.ok) throw new Error(result.error)
  return result.state
}
/** The notes waiting in the review sheet. */
function reviewed(state: ShowState): NotesDoc {
  if (!state.review) throw new Error('No review open.')
  return state.review.doc
}
const refused = (state: ShowState, action: unknown) => {
  const result = apply(state, action, 1000)
  return result.ok ? null : result.error
}

/** A service with two songs, the first selected. */
function withSongs(): ShowState {
  let state = initialState(emptyService(), world, 0)
  state = act(state, { type: 'add_text_item', title: 'Welcome', text: 'Hello' })
  state = act(state, { type: 'add_text_item', title: 'Benediction', text: 'Go in peace' })
  return act(state, { type: 'select_item', itemId: 'text-1' })
}

const NOTES = '# Grace\n## 1. Grace goes first\nNote: slow down\nGrace is given.\nJohn 3:16\n\n## 2. Grace keeps going\nPsalm 23 "The Lord is my shepherd."\n# Prayer\nLord, hear us.'

describe('notes import in the action layer (spec 9.5, AC 66, 69)', () => {
  it('import_notes opens the review sheet and adds nothing; close_notes discards it', () => {
    const before = withSongs()
    const opened = act(before, { type: 'import_notes', name: 'Sermon.md', text: NOTES, format: 'md' })
    expect(buildView(opened).review).toEqual({ id: 1, doc: { name: 'Sermon.md', source: { format: 'md', text: NOTES }, skipped: NOTHING_SKIPPED } })
    expect(opened.service).toBe(before.service)
    expect(opened.undo).toBe(before.undo)
    expect(act(opened, { type: 'import_notes', name: 'Again.txt', text: 'x' }).review?.id).toBe(2)
    const closed = act(opened, { type: 'close_notes' })
    expect(buildView(closed).review).toBeNull()
    expect(closed.service).toBe(before.service)
  })

  it('import_notes refuses text over 100,000 characters and a missing name', () => {
    expect(refused(withSongs(), { type: 'import_notes', name: 'a', text: 'x'.repeat(100_001) })).toBe(NOTES_MESSAGE.tooBig)
    expect(refused(withSongs(), { type: 'import_notes', text: 'x' })).toBe('Unknown action.')
  })

  it('Add adds one text item per item after the chosen item, selects the first, closes the sheet and toasts with Undo', () => {
    let state = act(withSongs(), { type: 'import_notes', name: 'Sermon.md', text: NOTES, format: 'md' })
    const doc = reviewed(state)
    state = act(state, { type: 'add_notes', items: addInput(parseNotes(doc)), after: 'text-1' })
    const view = buildView(state)
    expect(view.items.map((i) => i.title)).toEqual(['Welcome', 'Grace', 'Prayer', 'Benediction'])
    expect(view.selectedItemId).toBe(view.items[1]?.id)
    expect(view.review).toBeNull()
    expect(view.notice).toEqual({ id: 1, text: 'Added Grace and Prayer · 6 slides', undo: true })
    const grace = view.items[1]
    expect(grace?.kind).toBe('text')
    expect(grace?.notes).toEqual(['Note: slow down'])
    expect(grace?.sections.map((s) => [s.name, ...s.slides.map((x) => x.lines.join(' / '))])).toEqual([
      ['1. Grace goes first', '1. Grace goes first', 'Grace is given.', 'John 3:16'],
      ['2. Grace keeps going', '2. Grace keeps going', 'The Lord is my shepherd. / Psalm 23'],
    ])
    // The slides run as cues, in order, with the scripture caption on screen.
    expect(grace?.cues.map((c) => c.lines.join(' / '))).toEqual([
      '1. Grace goes first', 'Grace is given.', 'John 3:16', '2. Grace keeps going', 'The Lord is my shepherd. / Psalm 23',
    ])
    expect(state.service.items[1]).toMatchObject({ sections: [{ slides: [{}, {}, { reference: 'John 3:16' }] }, { slides: [{}, { reference: 'Psalm 23' }] }] })
  })

  it('Undo removes exactly what was added', () => {
    const before = withSongs()
    let state = act(before, { type: 'import_notes', name: 'Sermon.md', text: NOTES, format: 'md' })
    state = act(state, { type: 'add_notes', items: addInput(parseNotes(reviewed(state))) })
    expect(state.service.items).toHaveLength(4)
    const undone = act(state, { type: 'undo' })
    expect(undone.service.items).toEqual(before.service.items)
    expect(undone.selectedItemId).toBe('text-1')
  })

  it('Add goes after the selected item by default, says the single title, and refuses nothing to add or bad input', () => {
    const state = act(withSongs(), { type: 'add_notes', items: [{ title: ' Talk ', notes: [], sections: [{ name: '', slides: [{ lines: [' One ', ''] }, { lines: ['  '] }] }] }] })
    const view = buildView(state)
    expect(view.items.map((i) => i.title)).toEqual(['Welcome', 'Talk', 'Benediction'])
    expect(view.items[1]?.sections).toMatchObject([{ name: 'Notes', slides: [{ lines: ['One'] }] }])
    expect(view.items[1]?.notes).toEqual([])
    expect(view.notice?.text).toBe('Added Talk · 1 slide')
    expect(refused(withSongs(), { type: 'add_notes', items: [{ title: 'x', notes: [], sections: [{ name: 'a', slides: [{ lines: [''] }] }] }] })).toBe(
      'Choose at least one slide to add.',
    )
    expect(refused(withSongs(), { type: 'add_notes', items: [] })).toBe('Choose at least one slide to add.')
    expect(refused(withSongs(), { type: 'add_notes', items: [{ title: 'x', sections: [] }] })).toBe('Unknown action.')
    expect(refused(withSongs(), { type: 'add_notes', items: [{ title: 'x', notes: [], sections: [{ name: 'a', slides: [{ lines: 'x' }] }] }] })).toBe('Unknown action.')
    expect(refused(withSongs(), { type: 'add_notes', items: [{ title: 'x', notes: [], sections: [{ name: 'a', slides: [{ lines: ['x'], reference: 3 }] }] }] })).toBe('Unknown action.')
    expect(refused(withSongs(), { type: 'add_notes', items: [], after: 3 })).toBe('Unknown action.')
  })

  it('Add into an empty service; an untitled item is named Notes', () => {
    const state = act(initialState(emptyService(), world, 0), { type: 'add_notes', items: [{ title: '', notes: ['n'], sections: [{ name: 'A', slides: [{ lines: ['x'] }] }] }] })
    expect(buildView(state).items.map((i) => [i.title, i.notes])).toEqual([['Notes', ['n']]])
  })
})
