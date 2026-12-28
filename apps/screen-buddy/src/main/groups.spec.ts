// Named sections and empty slots (issue 14), through the action layer and the control window's view.
import { describe, expect, it } from 'vitest'
import type { Action } from '../shared/model'
import { findingsOf } from './check-rules'
import { savePresentation, openPresentation } from './presentation'
import { fileText, parseFile } from './service-file'
import { apply, initialState, isDirty, type ShowState } from './show'
import { emptyService, serviceFromTemplate } from './songs'
import { serviceTexts } from './spelling-texts'
import { buildView } from './view'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const FILE = '/tmp/Sunday.screenbuddy'
const song = (title: string, lyrics = 'La la'): Action => ({ type: 'add_song_from_lyrics', title, lyrics })
const image = (name: string) => ({ type: 'file' as const, kind: 'image' as const, path: `/${name}.png`, name: `${name}.png` })
const world = { displays: [], operatorId: '1' }

function start(service = emptyService()) {
  let state = initialState(service, world, 0)
  const act = (action: unknown) => {
    const result = apply(state, action, 1_000, () => ({ code: 'READ_FAILED', error: 'no', detail: '' }))
    if (result.ok) state = result.state
    return result.ok ? null : result.error
  }
  const ok = (...actions: Action[]) => {
    for (const action of actions) expect(act(action)).toBeNull()
  }
  const view = () => buildView(state)
  /** The service as it reads down the list: "Worship: Grace, Holy". Items in no section come first. */
  const order = () => {
    const { items, groups } = view()
    const loose = items.filter((i) => !i.groupId).map((i) => i.title)
    const listed = groups.map((g) => `${g.name}: ${items.filter((i) => i.groupId === g.id).map((i) => i.title).join(', ')}`)
    // Play order always reads the same way as the list.
    expect(items.map((i) => i.title)).toEqual([...loose, ...groups.flatMap((g) => items.filter((i) => i.groupId === g.id).map((i) => i.title))])
    return [...loose, ...listed]
  }
  const item = (title: string) => view().items.find((i) => i.title === title)?.id ?? 'none'
  const group = (name: string) => view().groups.find((g) => g.name === name)?.id ?? 'none'
  return { act, ok, view, order, item, group, state: (): ShowState => state }
}

/** Pre-service (Welcome), Worship (Grace, Holy), Sermon (Notes). */
function sunday() {
  const show = start()
  show.ok(
    { type: 'add_group', name: ' Pre-service ' }, { type: 'add_text_item', title: 'Welcome', text: 'Hello' },
    { type: 'add_group', name: 'Worship' }, song('Grace', 'Verse 1\nAmazing\n\nChorus\nMy chains'), song('Holy'),
    { type: 'add_group', name: 'Sermon' }, { type: 'add_text_item', title: 'Notes', text: 'Point one\n\nPoint two' },
  )
  return show
}

/** Worship (two empty slots), Sermon (one). */
function planned() {
  const show = start()
  show.ok({ type: 'add_group', name: 'Worship' }, { type: 'add_slot', title: 'Opening song' }, { type: 'add_slot', title: 'Second song' },
    { type: 'add_group', name: 'Sermon' }, { type: 'add_slot', title: ' ' })
  return show
}

describe('sections of the service', () => {
  it('a new section is selected, so what is added next goes into it, one after another', () => {
    const show = sunday()
    expect(show.order()).toEqual(['Pre-service: Welcome', 'Worship: Grace, Holy', 'Sermon: Notes'])
    show.ok({ type: 'select_group', groupId: show.group('Worship') })
    expect(show.view()).toMatchObject({ selectedItemId: null, selectedGroupId: show.group('Worship') })
    show.ok(song('Blessed'))
    expect(show.order()[1]).toBe('Worship: Grace, Holy, Blessed')
    expect(show.view().selectedGroupId).toBeNull()
  })

  it('an item is added beside the selected one, in its section', () => {
    const show = sunday()
    show.ok({ type: 'select_item', itemId: show.item('Grace') }, song('Between'),
      { type: 'add_text_item', title: 'Prayer', text: 'Amen', after: show.item('Welcome') })
    expect(show.order()).toEqual(['Pre-service: Welcome, Prayer', 'Worship: Grace, Between, Holy', 'Sermon: Notes'])
  })

  it('media dropped on the window goes to the selection, in drop order; from the bin it goes where it was dropped', () => {
    const show = sunday()
    show.ok({ type: 'select_group', groupId: show.group('Pre-service') },
      { type: 'add_media', file: image('one'), duration: null }, { type: 'add_media', file: image('two'), duration: null },
      { type: 'add_bin_cue', path: '/one.png', before: show.item('Holy') }, { type: 'add_bin_cue', path: '/two.png', groupId: show.group('Worship') })
    expect(show.order()).toEqual(['Pre-service: Welcome, one, two', 'Worship: Grace, one, Holy, two', 'Sermon: Notes'])
    expect(show.act({ type: 'add_bin_cue', path: '/one.png', groupId: 4 })).toBe('Unknown action.')
  })

  it('a deck goes after the item chosen for it, or to the end of the service', () => {
    const show = sunday()
    const pages = [{ page: 1, file: image('p1') }]
    show.ok({ type: 'select_item', itemId: show.item('Welcome') }, { type: 'add_deck', title: 'Last', after: null, pages },
      { type: 'add_deck', title: 'First', after: show.item('Welcome'), pages })
    expect(show.order()).toEqual(['Pre-service: Welcome, First', 'Worship: Grace, Holy', 'Sermon: Notes, Last'])
  })

  it('a heading put above an item takes along what follows it, without changing the order', () => {
    const show = start()
    show.ok(song('A'), song('B'), song('C'), song('D'))
    show.ok({ type: 'add_group', name: 'Rest', from: show.item('B') })
    expect(show.view().selectedItemId).toBe(show.item('D'))
    expect(show.order()).toEqual(['A', 'Rest: B, C, D'])
    show.ok({ type: 'add_group', name: 'Sermon', from: show.item('D') }, { type: 'add_group', name: 'Middle', from: show.item('C') })
    expect(show.order()).toEqual(['A', 'Rest: B', 'Middle: C', 'Sermon: D'])
    expect(show.act({ type: 'add_group', name: 'X', from: 'gone' })).toBe('No such item.')
    expect(show.act({ type: 'add_group', name: '  ' })).toBe('Name the section.')
  })

  it('moving an item: before another it joins its section, or it goes to the end of a named one', () => {
    const show = sunday()
    show.ok({ type: 'move_item', itemId: show.item('Notes'), before: show.item('Holy') })
    expect(show.order()).toEqual(['Pre-service: Welcome', 'Worship: Grace, Notes, Holy', 'Sermon: '])
    show.ok({ type: 'move_item', itemId: show.item('Grace'), before: null })
    expect(show.order()).toEqual(['Pre-service: Welcome', 'Worship: Notes, Holy', 'Sermon: Grace'])
    show.ok({ type: 'move_item', itemId: show.item('Grace'), before: null, groupId: show.group('Pre-service') })
    expect(show.order()).toEqual(['Pre-service: Welcome, Grace', 'Worship: Notes, Holy', 'Sermon: '])
    show.ok({ type: 'move_item', itemId: show.item('Holy'), before: null, groupId: null })
    expect(show.order()).toEqual(['Holy', 'Pre-service: Welcome, Grace', 'Worship: Notes', 'Sermon: '])
    expect(show.act({ type: 'move_item', itemId: show.item('Holy'), before: 'gone' })).toBe('No such item.')
    expect(show.act({ type: 'move_item', itemId: show.item('Holy'), before: null, groupId: 'gone' })).toBe('No such section.')
    expect(show.act({ type: 'move_item', itemId: show.item('Holy'), before: null, groupId: 3 })).toBe('Unknown action.')
  })

  it('a section moves with its items, and can be renamed', () => {
    const show = sunday()
    show.ok({ type: 'move_group', groupId: show.group('Sermon'), before: show.group('Worship') })
    expect(show.order()).toEqual(['Pre-service: Welcome', 'Sermon: Notes', 'Worship: Grace, Holy'])
    show.ok({ type: 'move_group', groupId: show.group('Pre-service'), before: null }, { type: 'rename_group', groupId: show.group('Worship'), name: ' Praise ' })
    expect(show.order()).toEqual(['Sermon: Notes', 'Praise: Grace, Holy', 'Pre-service: Welcome'])
    show.ok({ type: 'move_group', groupId: show.group('Praise'), before: show.group('Praise') })
    expect(show.order()).toHaveLength(3)
    expect(show.act({ type: 'move_group', groupId: show.group('Praise'), before: 'gone' })).toBe('No such section.')
    expect(show.act({ type: 'rename_group', groupId: show.group('Praise'), name: ' ' })).toBe('Name the section.')
    expect(show.act({ type: 'rename_group', groupId: 'gone', name: 'X' })).toBe('No such section.')
  })

  it('removing a heading keeps its items in place, and Undo brings it back', () => {
    const show = sunday()
    const titles = show.view().items.map((i) => i.title)
    show.ok({ type: 'select_group', groupId: show.group('Worship') }, { type: 'delete_group', groupId: show.group('Worship') })
    expect(show.order()).toEqual(['Pre-service: Welcome, Grace, Holy', 'Sermon: Notes'])
    expect(show.view().selectedItemId).toBe(show.item('Grace'))
    expect(show.view().notice).toMatchObject({ text: 'Removed the Worship heading. Its items are still in the service.', undo: true })
    show.ok({ type: 'undo' })
    expect(show.order()).toEqual(['Pre-service: Welcome', 'Worship: Grace, Holy', 'Sermon: Notes'])
    expect(show.view().selectedGroupId).toBe(show.group('Worship'))
    show.ok({ type: 'redo' }, { type: 'delete_group', groupId: show.group('Pre-service') }, { type: 'delete_group', groupId: show.group('Sermon') })
    expect(show.order()).toEqual(titles)
    expect(show.view().selectedItemId).toBe(show.item('Grace'))
    // Nothing is left of the sections in the file.
    expect(fileText(show.state().service, FILE)).not.toContain('group')
  })

  it('removing an empty heading that is selected selects the first item', () => {
    const show = sunday()
    show.ok({ type: 'add_group', name: 'Response' })
    show.ok({ type: 'delete_group', groupId: show.group('Response') })
    expect(show.view().selectedItemId).toBe(show.item('Welcome'))
  })

  it('deleting the last item of a section leaves that section selected for what is added next', () => {
    const show = sunday()
    show.ok({ type: 'select_item', itemId: show.item('Holy') }, { type: 'delete_item', itemId: show.item('Holy') })
    expect(show.view().selectedItemId).toBe(show.item('Grace'))
    show.ok({ type: 'delete_item', itemId: show.item('Grace') })
    expect(show.view()).toMatchObject({ selectedItemId: null, selectedGroupId: show.group('Worship') })
    show.ok(song('Blessed'))
    expect(show.order()).toEqual(['Pre-service: Welcome', 'Worship: Blessed', 'Sermon: Notes'])
  })

  it('a new section never reuses the id of one still there', () => {
    const show = sunday()
    show.ok({ type: 'delete_group', groupId: show.group('Pre-service') }, { type: 'add_group', name: 'Response' })
    expect(new Set(show.view().groups.map((g) => g.id)).size).toBe(3)
  })
})

describe('sections during the show', () => {
  it('nothing about sections changes what is live, and Next follows the new order', () => {
    const show = sunday()
    show.ok({ type: 'go_to_cue', itemId: show.item('Grace'), cueIndex: 1 }, { type: 'add_screen', name: 'Main', target: { type: 'window' } }, { type: 'go_live' })
    const picture = () => show.view().screens[0]?.snapshot.layers
    const before = picture()
    show.ok(
      { type: 'select_group', groupId: show.group('Sermon') }, { type: 'move_group', groupId: show.group('Sermon'), before: show.group('Pre-service') },
      { type: 'move_item', itemId: show.item('Holy'), before: show.item('Notes') }, { type: 'rename_group', groupId: show.group('Worship'), name: 'Praise' },
      { type: 'add_group', name: 'Response' }, { type: 'add_slot', title: 'Last song' },
    )
    show.ok({ type: 'delete_group', groupId: show.group('Praise') })
    expect(show.view().live).toEqual({ itemId: show.item('Grace'), cueIndex: 1 })
    expect(picture()).toEqual(before)
    show.ok({ type: 'undo' }, { type: 'move_item', itemId: show.item('Welcome'), before: null, groupId: show.group('Response') })
    expect(show.view().next).toMatchObject({ itemId: show.item('Welcome'), group: 'Response' })
  })

  it('Next goes on into the next section past empty slots, and the preview names that section', () => {
    const show = sunday()
    show.ok({ type: 'add_slot', title: 'Reading', after: show.item('Holy') }, { type: 'go_to_cue', itemId: show.item('Grace'), cueIndex: 0 })
    expect(show.view().next).not.toHaveProperty('group')
    show.ok({ type: 'go_to_cue', itemId: show.item('Holy'), cueIndex: 0 })
    expect(show.view().next).toMatchObject({ itemId: show.item('Notes'), cueIndex: 0, group: 'Sermon' })
    show.ok({ type: 'next' })
    expect(show.view().live).toEqual({ itemId: show.item('Notes'), cueIndex: 0 })
    show.ok({ type: 'prev' })
    expect(show.view().live?.itemId).toBe(show.item('Holy'))
  })

  it('with nothing live, Next starts from the selected section', () => {
    const show = sunday()
    show.ok({ type: 'select_group', groupId: show.group('Worship') })
    expect(show.view().next?.itemId).toBe(show.item('Grace'))
    show.ok({ type: 'add_group', name: 'Offering' })
    show.ok({ type: 'move_group', groupId: show.group('Offering'), before: show.group('Sermon') })
    expect(show.view().next?.itemId).toBe(show.item('Notes'))
    show.ok({ type: 'next' })
    expect(show.view().live?.itemId).toBe(show.item('Notes'))
  })
})

describe('empty slots', () => {
  it('hold their place, have no slides and cannot go live', () => {
    const show = planned()
    expect(show.order()).toEqual(['Worship: Opening song, Second song', 'Sermon: Empty slot'])
    expect(show.view().next).toBeNull()
    expect(show.view().items[0]).toMatchObject({ kind: 'slot', cues: [] })
    expect(show.act({ type: 'go_to_cue', itemId: show.item('Opening song'), cueIndex: 0 })).toBe('No such cue.')
  })

  it('the item added while one is selected takes its place; Undo empties it again', () => {
    const show = planned()
    show.ok({ type: 'select_item', itemId: show.item('Opening song') }, song('Grace'))
    expect(show.order()).toEqual(['Worship: Grace, Second song', 'Sermon: Empty slot'])
    expect(show.view().selectedItemId).toBe(show.item('Grace'))
    show.ok({ type: 'undo' })
    expect(show.order()[0]).toBe('Worship: Opening song, Second song')
  })

  it('every way of adding slides fills one, also when it is named', () => {
    const show = planned()
    const section = { name: 'One', slides: [{ lines: ['Point'] }] }
    show.ok({ type: 'add_notes', after: show.item('Empty slot'), items: [{ title: 'Part 1', notes: [], sections: [section] }, { title: 'Part 2', notes: [], sections: [section] }] })
    expect(show.order()[1]).toBe('Sermon: Part 1, Part 2')
    show.ok({ type: 'add_to_bin', file: image('a'), duration: null }, { type: 'add_bin_cue', path: '/a.png', before: show.item('Second song') })
    expect(show.order()[0]).toBe('Worship: Opening song, a')
  })

  it('a slide from a theme fills one too, and goes into the selected section', () => {
    const show = planned()
    const themeId = show.view().themes[0]?.id ?? 'none'
    show.ok({ type: 'select_item', itemId: show.item('Empty slot') }, { type: 'add_slide_from_theme', themeId, words: 'Hope' },
      { type: 'select_group', groupId: show.group('Worship') }, { type: 'add_slide_from_theme', themeId, words: 'Sing' })
    expect(show.order()).toEqual(['Worship: Opening song, Second song, Sing', 'Sermon: Hope'])
    expect(show.view().selectedItemId).toBe(show.item('Sing'))
  })

  it('stay empty when an item is added at the end of the service instead', () => {
    const section = { name: 'One', slides: [{ lines: ['Point'] }] }
    const show = start()
    show.ok({ type: 'add_slot', title: 'Song' }, { type: 'add_countdown', title: 'End', seconds: 5 },
      { type: 'add_text_item', title: 'Bye', text: 'Bye' })
    show.ok({ type: 'select_item', itemId: show.item('Song') },
      { type: 'add_notes', after: null, items: [{ title: 'Notes', notes: [], sections: [section] }] }, { type: 'select_item', itemId: show.item('Song') },
      { type: 'add_to_bin', file: image('a'), duration: null }, { type: 'add_bin_cue', path: '/a.png', before: null })
    expect(show.order()).toEqual(['Song', 'End', 'Bye', 'Notes', 'a'])
    const grouped = planned()
    grouped.ok({ type: 'select_item', itemId: grouped.item('Opening song') }, { type: 'add_notes', after: null, items: [{ title: 'Notes', notes: [], sections: [section] }] })
    expect(grouped.order()).toEqual(['Worship: Opening song, Second song', 'Sermon: Empty slot, Notes'])
  })

  it('a timer goes beside a slot, never into it', () => {
    const show = planned()
    show.ok({ type: 'select_item', itemId: show.item('Opening song') }, { type: 'add_countdown', title: 'Timer', seconds: 60 })
    expect(show.order()[0]).toBe('Worship: Opening song, Timer, Second song')
  })

  it('work in a service without sections', () => {
    const show = start()
    show.ok({ type: 'add_slot', title: 'Song' }, { type: 'add_text_item', title: 'Bye', text: 'Bye' })
    expect(show.order()).toEqual(['Bye'])
    show.ok({ type: 'add_slot', title: 'Song' }, { type: 'select_item', itemId: show.item('Bye') }, song('Grace'))
    expect(show.order()).toEqual(['Bye', 'Grace', 'Song'])
  })
})

describe('sections and slots with the rest of the app', () => {
  it('Check service says nothing about an empty slot, not even its spelling', () => {
    const show = planned()
    show.ok({ type: 'add_screen', name: 'Main', target: { type: 'window' } })
    expect(findingsOf(show.state(), { media: [], misspellings: [], tooLong: new Set(), missingFonts: new Set() })).toEqual([])
    expect(serviceTexts(show.state().service)).toEqual([])
    show.ok({ type: 'select_item', itemId: show.item('Opening song') }, song('Grace'))
    expect(serviceTexts(show.state().service).map((t) => t.text)).toEqual(['Grace', 'La la'])
  })

  it('a macro that takes the next slide starts from the selected section', () => {
    const show = sunday()
    show.ok({ type: 'save_macro', macro: { name: 'Go on', steps: [{ do: 'next' }] } }, { type: 'select_group', groupId: show.group('Sermon') }, { type: 'run_macro', macroId: 'macro-1' })
    expect(show.view().live).toEqual({ itemId: show.item('Notes'), cueIndex: 0 })
  })

  it('a move that is undone leaves a service with sections and macros as it was saved', () => {
    const made = sunday()
    made.ok({ type: 'save_macro', macro: { name: 'Go on', steps: [{ do: 'next' }] } })
    const opened = parseFile(fileText(made.state().service, FILE), FILE)
    if ('code' in opened) throw new Error(opened.code)
    const show = start(opened.service)
    show.ok({ type: 'move_item', itemId: show.item('Holy'), before: show.item('Grace') })
    expect(isDirty(show.state())).toBe(true)
    show.ok({ type: 'undo' })
    expect(isDirty(show.state())).toBe(false)
  })

  it('undoing a spelling fix keeps the sections', () => {
    const show = sunday()
    const itemId = show.item('Notes')
    show.ok({ type: 'fix_spelling', fixes: [{ place: { at: 'title', itemId }, start: 0, word: 'Notes', replacement: 'Outline' }] })
    expect(show.order()[2]).toBe('Sermon: Outline')
    show.ok({ type: 'undo' })
    expect(show.order()).toEqual(['Pre-service: Welcome', 'Worship: Grace, Holy', 'Sermon: Notes'])
  })
})

describe('saving sections', () => {
  it('a saved service opens with the same sections, order and slots', () => {
    const show = sunday()
    show.ok({ type: 'add_slot', title: 'Response song' }, { type: 'add_group', name: 'Response' })
    const text = fileText(show.state().service, FILE)
    const opened = parseFile(text, FILE)
    if ('code' in opened) throw new Error(opened.code)
    const again = start(opened.service)
    expect(again.order()).toEqual(['Pre-service: Welcome', 'Worship: Grace, Holy', 'Sermon: Notes, Response song', 'Response: '])
  })

  it('the portable file and a service from a template keep them too', async () => {
    const show = sunday()
    show.ok({ type: 'add_group', name: 'Response' })
    const folder = mkdtempSync(join(tmpdir(), 'screen-buddy-groups-'))
    await savePresentation(join(folder, 'a.screenbuddy'), show.state())
    const service = await openPresentation(join(folder, 'a.screenbuddy'), join(folder, 'media'))
    expect(start(service).order()).toEqual(show.order())
    expect(start(serviceFromTemplate(show.state().service, 'Next week')).order()).toEqual(show.order())
  })

  it('a service with only empty sections opens on the first one', () => {
    const show = start()
    show.ok({ type: 'add_group', name: 'Worship' }, { type: 'add_group', name: 'Sermon' })
    const again = start(show.state().service)
    again.ok(song('Grace'))
    expect(again.order()).toEqual(['Worship: Grace', 'Sermon: '])
  })

  it('refuses a file whose sections do not add up, and puts items in section order', () => {
    const text = fileText(sunday().state().service, FILE)
    const open = (change: (file: { items: { groupId?: unknown }[]; groups: unknown }) => void) => {
      // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- the file this test just wrote
      const file = JSON.parse(text) as Parameters<typeof change>[0]
      change(file)
      const opened = parseFile(JSON.stringify(file), FILE)
      return 'code' in opened ? opened.code : start(opened.service).order()
    }
    expect(open((f) => { f.groups = undefined })).toBe('BAD_SERVICE')
    expect(open((f) => { f.groups = 'Worship' })).toBe('BAD_SERVICE')
    expect(open((f) => { f.groups = [{ id: 'group-1', name: 'A' }, { id: 'group-1', name: 'B' }, { id: 'group-2', name: 'C' }, { id: 'group-3', name: 'D' }] })).toBe('BAD_SERVICE')
    expect(open((f) => { f.groups = [{ id: 'group-1' }, { id: 'group-2', name: 'C' }, { id: 'group-3', name: 'D' }] })).toBe('BAD_SERVICE')
    expect(open((f) => { if (f.items[0]) f.items[0].groupId = 7 })).toBe('BAD_SERVICE')
    expect(open((f) => { f.items.reverse() })).toEqual(['Pre-service: Welcome', 'Worship: Holy, Grace', 'Sermon: Notes'])
  })
})
