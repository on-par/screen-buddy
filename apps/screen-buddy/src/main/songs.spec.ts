import { describe, expect, it } from 'vitest'
import type { Action, DisplayInfo, Snapshot } from '../shared/model'
import { AMAZING_GRACE } from './amazing-grace.fixture'
import { FakeDisplays } from './fake-displays'
import { runShow } from './outputs'
import { emptyService } from './songs'

const laptop: DisplayInfo = { id: '1', label: 'Built-in', bounds: { x: 0, y: 0, width: 1512, height: 982 } }
const projector: DisplayInfo = { id: '2', label: 'Projector', bounds: { x: 1512, y: 0, width: 1920, height: 1080 } }

const HOLY = `Verse 1
Holy, holy, holy! Lord God Almighty!
Early in the morning our song shall rise to Thee;
Holy, holy, holy, merciful and mighty!
God in three Persons, blessed Trinity!

Chorus
Holy, holy, holy!`

/** The app as it starts: an empty service, one projector, with what the projector output last drew. */
function setUp() {
  const shown: Snapshot[] = []
  const windows = { open: () => ({ show: (s: Snapshot) => shown.push(s), close: () => undefined }) }
  const control = { getBounds: () => ({ x: 10, y: 10, width: 1440, height: 900 }), setBounds: () => undefined }
  const show = runShow(new FakeDisplays([laptop, projector]), windows, control, emptyService(), () => 1_000)
  const ok = (...actions: Action[]) => {
    for (const action of actions) expect(show.act(action)).toEqual({ ok: true })
  }
  const onScreen = () => shown.at(-1)?.layers.find((l) => l.kind === 'slide')
  return { show, ok, onScreen }
}

const addScreen: Action = { type: 'add_screen', name: 'Main', target: { type: 'display', displayId: '2' } }
const paste = (lyrics: string, title = '', linesPerSlide?: 1 | 2 | 3 | 4): Action =>
  linesPerSlide ? { type: 'add_song_from_lyrics', title, lyrics, linesPerSlide } : { type: 'add_song_from_lyrics', title, lyrics }

describe('building a service from pasted lyrics', () => {
  it('starts with an empty service: no items, nothing live, Next has nowhere to go (spec 14.4)', () => {
    const { show } = setUp()

    expect(show.view().items).toEqual([])
    expect(show.view().selectedItemId).toBeNull()
    expect(show.act({ type: 'next' })).toEqual({ ok: false, error: 'End of service' })
    expect(show.view().layers.map((l) => [l.kind, l.empty, l.cleared])).toEqual([
      ['overlay', true, false],
      ['lowerThird', true, false],
      ['slide', true, false],
      ['background', true, false],
    ])
  })

  it('Add to service makes a song with its sections, cues in arrangement order, and selects it (AC 1, 13)', () => {
    const { show, ok } = setUp()
    ok(paste(AMAZING_GRACE, 'Amazing Grace'))

    const [song] = show.view().items
    expect(song?.title).toBe('Amazing Grace')
    expect(song?.sections.map((s) => `${s.name}:${s.slides.length}`)).toEqual(['Verse 1:2', 'Verse 2:2', 'Verse 3:2', 'Verse 4:2'])
    expect(song?.cues.map((c) => `${c.number} ${c.section}`)).toEqual([
      '01 Verse 1', '02 Verse 1', '03 Verse 2', '04 Verse 2', '05 Verse 3', '06 Verse 3', '07 Verse 4', '08 Verse 4',
    ])
    expect(song?.cues[1]?.lines).toEqual(['I once was lost, but now am found;', 'Was blind, but now I see.'])
    expect(song?.linesPerSlide).toBe(2)
    expect(show.view().selectedItemId).toBe(song?.id)
  })

  it('takes the lines per slide it is given (AC 2)', () => {
    const { show, ok } = setUp()
    ok(paste(AMAZING_GRACE, 'Four', 4), paste(AMAZING_GRACE, 'One', 1))

    expect(show.view().items.map((i) => [i.title, i.cues.length, i.linesPerSlide])).toEqual([
      ['Four', 4, 4],
      ['One', 16, 1],
    ])
  })

  it('names a song without a title after its first lyric line', () => {
    const { show, ok } = setUp()
    ok(paste(HOLY))

    expect(show.view().items[0]?.title).toBe('Holy, holy, holy! Lord God Almighty!')

    ok(paste('[Chorus]\n   Sing it out   \nloud', '   '), paste(HOLY, '  Holy  '))
    expect(show.view().items.map((i) => i.title)).toEqual(['Holy, holy, holy! Lord God Almighty!', 'Sing it out', 'Holy'])
  })

  it('adds the song after the selected item, or after the item it names (AC 13)', () => {
    const { show, ok } = setUp()
    ok(paste(HOLY, 'A'), paste(HOLY, 'B'), { type: 'select_item', itemId: 'song-1' }, paste(HOLY, 'C'))
    expect(show.view().items.map((i) => i.title)).toEqual(['A', 'C', 'B'])

    ok({ type: 'add_song_from_lyrics', title: 'D', lyrics: HOLY, after: 'song-2' })
    expect(show.view().items.map((i) => i.title)).toEqual(['A', 'C', 'B', 'D'])
    expect(show.view().selectedItemId).toBe('song-4')
  })

  it('refuses lyrics it cannot split and changes nothing (AC 10)', () => {
    const { show } = setUp()

    expect(show.act(paste('   \n\n  '))).toEqual({ ok: false, error: 'Nothing to split yet' })
    expect(show.act(paste('x'.repeat(20_001)))).toEqual({
      ok: false,
      error: "That's longer than a song. Split it into more than one item.",
    })
    expect(show.view().items).toEqual([])
  })

  it.each([
    { type: 'add_song_from_lyrics', lyrics: 'a' },
    { type: 'add_song_from_lyrics', title: 'a' },
    { type: 'add_song_from_lyrics', title: 'a', lyrics: 'a', linesPerSlide: 5 },
    { type: 'add_song_from_lyrics', title: 'a', lyrics: 'a', after: 3 },
    { type: 'update_slide', itemId: 'song-1', slideId: 'x', lines: 'one' },
    { type: 'update_slide', itemId: 'song-1', lines: ['one'] },
    { type: 'update_slide', slideId: 'x', lines: ['one'] },
    { type: 'update_slide', itemId: 'song-1', slideId: 'x', lines: [1] },
    { type: 'update_slide', itemId: 'song-1', slideId: 'x', lines: ['ok', 1] },
    { type: 'edit_slides', itemId: 'song-1' },
    { type: 'edit_slides', sections: [] },
    { type: 'edit_slides', itemId: 'song-1', scope: 'all', sections: [] },
    { type: 'edit_slides', itemId: 'song-1', sections: [{ slides: [] }] },
    { type: 'edit_slides', itemId: 'song-1', sections: [{ id: 'song-1-s1' }] },
    { type: 'edit_slides', itemId: 'song-1', sections: [{ id: 'song-1-s1', slides: [{ lines: 'x' }] }] },
    { type: 'edit_slides', itemId: 'song-1', sections: [{ id: 'song-1-s1', slides: [{ id: 1, lines: ['x'] }] }] },
    { type: 'edit_slides', itemId: 'song-1', sections: [{ id: 'song-1-s1', slides: [{ copyOf: 1, lines: ['x'] }] }] },
    { type: 'set_arrangement', itemId: 'song-1', sectionIds: ['song-1-s1', 2] },
    { type: 'set_arrangement', itemId: 'song-1' },
    { type: 'set_arrangement', sectionIds: [] },
    { type: 'delete_item' },
  ])('answers a malformed edit instead of changing anything: %j', (malformed) => {
    const { show, ok } = setUp()
    ok(paste(HOLY))
    const before = show.view()

    expect(show.act(malformed)).toEqual({ ok: false, error: 'Unknown action.' })
    expect(show.view()).toEqual(before)
  })
})

describe('running the songs', () => {
  it('Space runs through every cue across songs, then says End of service (AC 31)', () => {
    const { show, ok, onScreen } = setUp()
    ok(paste(AMAZING_GRACE, 'Amazing Grace', 4), paste(HOLY, 'Holy'), addScreen, { type: 'select_item', itemId: 'song-1' }, { type: 'go_live' })

    const seen: string[] = []
    while (show.act({ type: 'next' }).ok) seen.push(String(onScreen()?.lines[0]))

    expect(seen).toEqual([
      'Amazing grace! How sweet the sound',
      "'Twas grace that taught my heart to fear,",
      'Through many dangers, toils and snares,',
      "When we've been there ten thousand years,",
      'Holy, holy, holy! Lord God Almighty!',
      'Holy, holy, holy, merciful and mighty!',
      'Holy, holy, holy!',
    ])
    expect(show.act({ type: 'next' })).toEqual({ ok: false, error: 'End of service' })
  })
})

describe('editing a song', () => {
  it('an edited slide changes everywhere its section repeats, and on screen at once (AC 12)', () => {
    const { show, ok, onScreen } = setUp()
    ok(paste('Verse 1\na\nb\n\nChorus\nc\nd\n\nVerse 2\ne\nf\n\nChorus'), addScreen)
    const song = show.view().items[0]
    const chorus = song?.sections.find((s) => s.name === 'Chorus')
    ok({ type: 'go_to_cue', itemId: 'song-1', cueIndex: 3 }, { type: 'go_live' })

    ok({ type: 'update_slide', itemId: 'song-1', slideId: String(chorus?.slides[0]?.id), lines: ['C!', 'D!'] })

    expect(show.view().items[0]?.cues.map((c) => c.lines.join(' '))).toEqual(['a b', 'C! D!', 'e f', 'C! D!'])
    expect(onScreen()?.lines).toEqual(['C!', 'D!'])
    expect(show.act({ type: 'update_slide', itemId: 'song-1', slideId: 'nope', lines: ['x'] })).toEqual({ ok: false, error: 'No such slide.' })
    expect(show.view().items[0]?.cues.map((c) => c.lines.join(' '))).toEqual(['a b', 'C! D!', 'e f', 'C! D!'])
    expect(show.act({ type: 'update_slide', itemId: 'nope', slideId: 'x', lines: ['x'] })).toEqual({ ok: false, error: 'No such item.' })
  })

  it('an edited slide drops blank lines and edge spaces; an all-blank edit is refused', () => {
    const { show, ok } = setUp()
    ok(paste('Verse 1\na\nb'))
    const slideId = String(show.view().items[0]?.sections[0]?.slides[0]?.id)

    ok({ type: 'update_slide', itemId: 'song-1', slideId, lines: ['  one ', '', '   ', 'two'] })
    expect(show.view().items[0]?.cues[0]?.lines).toEqual(['one', 'two'])
    expect(show.act({ type: 'update_slide', itemId: 'song-1', slideId, lines: ['', '  '] })).toEqual({ ok: false, error: 'A slide needs at least one line.' })
    expect(show.view().items[0]?.cues[0]?.lines).toEqual(['one', 'two'])
  })

  it('the arrangement strip sets play order with repeats; unknown sections are refused (spec 8.5)', () => {
    const { show, ok } = setUp()
    ok(paste('Verse 1\na\n\nChorus\nc\n\nVerse 2\ne'))
    const ids = show.view().items[0]?.sections.map((s) => s.id) ?? []

    ok({ type: 'set_arrangement', itemId: 'song-1', sectionIds: [ids[1], ids[0], ids[1], ids[2], ids[1]].map(String) })
    expect(show.view().items[0]?.cues.map((c) => c.section)).toEqual(['Chorus', 'Verse 1', 'Chorus', 'Verse 2', 'Chorus'])
    expect(show.act({ type: 'set_arrangement', itemId: 'song-1', sectionIds: [String(ids[0]), 'nope'] })).toEqual({ ok: false, error: 'No such section.' })
  })

  it('editing one song leaves the others, and the live cue, as they were', () => {
    const { show, ok, onScreen } = setUp()
    ok(paste('Verse 1\nfirst\n\nVerse 2\nsecond', 'A'), paste('Verse 1\nthird\n\nVerse 2\nfourth', 'B'), addScreen)
    ok({ type: 'go_to_cue', itemId: 'song-1', cueIndex: 1 }, { type: 'go_live' })
    const b = show.view().items[1]

    ok({ type: 'update_slide', itemId: 'song-2', slideId: String(b?.sections[0]?.slides[0]?.id), lines: ['THIRD'] })
    ok({ type: 'set_arrangement', itemId: 'song-2', sectionIds: [String(b?.sections[1]?.id)] })
    expect(show.view().items.map((i) => i.cues.map((c) => c.lines.join(' ')))).toEqual([['first', 'second'], ['fourth']])
    expect(show.view().live).toEqual({ itemId: 'song-1', cueIndex: 1 })
    expect(onScreen()?.lines).toEqual(['second'])

    ok({ type: 'delete_item', itemId: 'song-2' })
    expect(show.view().live).toEqual({ itemId: 'song-1', cueIndex: 1 })
    expect(show.view().selectedItemId).toBe('song-1')
  })

  it('deleting the selected first item selects the one after it', () => {
    const { show, ok } = setUp()
    ok(paste(HOLY, 'A'), paste(HOLY, 'B'), paste(HOLY, 'C'), { type: 'select_item', itemId: 'song-1' }, { type: 'delete_item', itemId: 'song-1' })

    expect(show.view().selectedItemId).toBe('song-2')
  })

  it("changing the live song's arrangement changes play order only: the live slide stays live in its new place (8.5)", () => {
    const { show, ok, onScreen } = setUp()
    ok(paste('Verse 1\na\n\nChorus\nc\n\nVerse 2\nb'), addScreen, { type: 'go_to_cue', itemId: 'song-1', cueIndex: 2 }, { type: 'go_live' })
    const [v1, chorus, v2] = (show.view().items[0]?.sections.map((s) => s.id) ?? []).map(String)

    // Live on Verse 2; it moves to the front, so Next is Verse 1.
    ok({ type: 'set_arrangement', itemId: 'song-1', sectionIds: [String(v2), String(v1), String(chorus)] })
    expect(onScreen()?.lines).toEqual(['b'])
    expect(show.view().live).toEqual({ itemId: 'song-1', cueIndex: 0 })
    ok({ type: 'next' })
    expect(onScreen()?.lines).toEqual(['a'])

    // Live on Verse 1; a repeated chorus is added around it: it stays on its own place.
    ok({ type: 'set_arrangement', itemId: 'song-1', sectionIds: [String(chorus), String(v2), String(v1), String(chorus)] })
    expect(show.view().live).toEqual({ itemId: 'song-1', cueIndex: 2 })
    ok({ type: 'next' })
    expect(onScreen()?.lines).toEqual(['c'])

    // The live section is removed: the screen keeps it, and Next starts the song from the top.
    ok({ type: 'set_arrangement', itemId: 'song-1', sectionIds: [String(v1), String(v2)] })
    expect(onScreen()?.lines).toEqual(['c'])
    expect(show.view().live).toBeNull()
    ok({ type: 'next' })
    expect(onScreen()?.lines).toEqual(['a'])
  })

  it('deleting an item selects its neighbour; the item on screen cannot be deleted while live', () => {
    const { show, ok, onScreen } = setUp()
    ok(paste(HOLY, 'A'), paste(HOLY, 'B'), paste(HOLY, 'C'), addScreen, { type: 'go_to_cue', itemId: 'song-2', cueIndex: 0 }, { type: 'go_live' })

    expect(show.act({ type: 'delete_item', itemId: 'song-2' })).toEqual({ ok: false, error: 'That item is on screen. Take another cue first.' })
    ok({ type: 'select_item', itemId: 'song-3' }, { type: 'delete_item', itemId: 'song-3' })
    expect(show.view().items.map((i) => i.title)).toEqual(['A', 'B'])
    expect(show.view().selectedItemId).toBe('song-2')
    expect(show.act({ type: 'delete_item', itemId: 'song-3' })).toEqual({ ok: false, error: 'No such item.' })

    ok({ type: 'end_show' }, { type: 'delete_item', itemId: 'song-2' })
    expect(show.view().items.map((i) => i.title)).toEqual(['A'])
    expect(show.view().selectedItemId).toBe('song-1')
    expect(show.view().live).toBeNull()
    ok({ type: 'go_live' })
    expect(onScreen()).toBeUndefined()
  })

  it('deleting the last item leaves nothing selected', () => {
    const { show, ok } = setUp()
    ok(paste(HOLY, 'A'), { type: 'delete_item', itemId: 'song-1' })

    expect(show.view().items).toEqual([])
    expect(show.view().selectedItemId).toBeNull()
  })
})

it('3.1 and 13.5 present each blank-line block of a text item without interpreting song labels', () => {
  const { show, ok, onScreen } = setUp()
  ok({ type: 'add_text_item', title: 'Reading', text: 'Verse 1\r\nA\r\nB\r\n  \r\n\r\nC' }, addScreen, { type: 'go_live' }, { type: 'next' })
  expect(onScreen()).toMatchObject({ lines: ['Verse 1', 'A', 'B'] })
  const slide = show.view().items[0]?.sections[0]?.slides[1]
  ok({ type: 'update_slide', itemId: String(show.view().selectedItemId), slideId: String(slide?.id), lines: ['Edited'] }, { type: 'next' })
  expect(onScreen()).toMatchObject({ lines: ['Edited'] })
  expect(show.act({ type: 'add_text_item', title: '', text: '  ' }).ok).toBe(false)
})

it('13.5 skips countdowns, including a clock time, while stepping through the service', () => {
  const { show, ok, onScreen } = setUp()
  ok(paste('First'), { type: 'add_countdown', title: 'Welcome', seconds: 120 },
    { type: 'add_countdown', title: 'Start', until: '09:30' }, paste('Last'), addScreen,
    { type: 'go_to_cue', itemId: 'song-1', cueIndex: 0 }, { type: 'go_live' }, { type: 'next' })
  expect(onScreen()).toMatchObject({ lines: ['Last'] })
  expect(show.view().items.map(i => i.title)).toEqual(['First', 'Welcome', 'Start', 'Last'])
  ok({ type: 'prev' })
  expect(onScreen()).toMatchObject({ lines: ['First'] })
  for (const time of [{ seconds: 0 }, { seconds: -1 }, { until: '24:00' }, { seconds: 4, until: '13:00' }]) {
    expect(show.act({ type: 'add_countdown', title: 'Bad', ...time }).ok).toBe(false)
  }
})

it('13.9 rename, reorder and delete undo without stepping back through live cues', () => {
  const { show, ok, onScreen } = setUp()
  const titles = () => show.view().items.map(i => i.title)
  ok(addScreen, paste('One'), paste('Two'), paste('Three'),
    { type: 'rename_item', itemId: 'song-2', title: 'Welcome' },
    { type: 'move_item', itemId: 'song-2', before: 'song-1' })
  expect(titles()).toEqual(['Welcome', 'One', 'Three'])
  ok({ type: 'delete_item', itemId: 'song-1' }, { type: 'go_live' },
    { type: 'go_to_cue', itemId: 'song-2', cueIndex: 0 }, { type: 'next' }, { type: 'undo' })
  expect(titles()).toEqual(['Welcome', 'One', 'Three'])
  expect(onScreen()).toMatchObject({ lines: ['Three'] })
  ok({ type: 'undo' }, { type: 'undo' })
  expect(titles()).toEqual(['One', 'Two', 'Three'])
  ok({ type: 'redo' }, { type: 'redo' }, { type: 'redo' })
  expect(titles()).toEqual(['Welcome', 'Three'])
  expect(onScreen()).toMatchObject({ lines: ['Three'] })
  expect(show.act({ type: 'redo' }).ok).toBe(false)
})

it('undoing a rename keeps the current picture, and undo never removes an on-screen slide (13.9)', () => {
  const { show, ok, onScreen } = setUp()
  ok(addScreen, paste('Grace'), { type: 'next' }, { type: 'rename_item', itemId: 'song-1', title: 'Hymn' },
    { type: 'undo' }, { type: 'go_live' })
  expect(onScreen()).toMatchObject({ lines: ['Grace'] })
  ok({ type: 'redo' }, { type: 'set_arrangement', itemId: 'song-1', sectionIds: [] }, { type: 'undo' }, { type: 'undo' })
  expect(show.act({ type: 'undo' }).ok).toBe(false)
  expect(onScreen()).toMatchObject({ lines: ['Grace'] })
})

it('saving an unchanged title keeps Redo available', () => {
  const { show, ok } = setUp()
  ok(paste('A'), paste('B'), { type: 'undo' }, { type: 'rename_item', itemId: 'song-1', title: ' A ' }, { type: 'redo' })
  expect(show.view().items.map(i => i.title)).toEqual(['A', 'B'])
})

const words = (show: ReturnType<typeof setUp>['show']) => show.view().items[0]?.cues.map((c) => c.lines.join('/'))
const edit = (id: string, slides: { id?: string; copyOf?: string; lines: string[] }[], scope?: 'library'): Action => ({ type: 'edit_slides', itemId: 'song-1', ...(scope && { scope }), sections: [{ id, slides }] })

/** The library song's cues, seen by adding it to the end of the service. */
const libraryWords = ({ show, ok }: ReturnType<typeof setUp>) => {
  ok({ type: 'add_library_song', libraryId: String(show.view().library[0]?.id) })
  const cues = show.view().items.at(-1)?.cues.map((c) => c.lines.join('/'))
  ok({ type: 'undo' })
  return cues
}

describe('editing slides on the fly', () => {
  const SONG = 'Verse 1\na\n\nChorus\nc\nd\n\nVerse 2\nb\n\nChorus'
  /** Slides a, c, d, b, c, d, live on the second chorus's first slide. */
  function live() {
    const started = setUp()
    started.ok(addScreen, paste(SONG, 'Song', 1), { type: 'go_to_cue', itemId: 'song-1', cueIndex: 4 }, { type: 'go_live' })
    return started
  }
  const chorus = { c: { id: 'song-1-s2-1', lines: ['c'] }, d: { id: 'song-1-s2-2', lines: ['d'] } }

  it('adding slides around the live one keeps it on screen, in the same repeat of its section', () => {
    const { show, ok, onScreen } = live()
    ok(edit('song-1-s2', [{ lines: ['w'] }, { lines: ['x'] }, { lines: ['y'] }, { lines: ['z'] }, chorus.c, chorus.d]))
    expect(words(show)).toEqual(['a', 'w', 'x', 'y', 'z', 'c', 'd', 'b', 'w', 'x', 'y', 'z', 'c', 'd'])
    expect(onScreen()?.lines).toEqual(['c'])
    expect(show.view().live).toEqual({ itemId: 'song-1', cueIndex: 12 })
    expect(show.view().onScreen?.slideId ?? null).toBe('song-1-s2-1')
    expect(new Set(show.view().items[0]?.sections[1]?.slides.map((s) => s.id)).size).toBe(6)

    // An edit elsewhere in the live song can be undone while it is on screen.
    ok({ type: 'undo' })
    expect(words(show)).toEqual(['a', 'c', 'd', 'b', 'c', 'd'])
    expect(onScreen()?.lines).toEqual(['c'])
  })

  it('new words for the live slide reach the screen when saved, and undo will not swap them back on air', () => {
    const { show, ok, onScreen } = live()
    ok(edit('song-1-s2', [{ ...chorus.c, lines: [' C! ', ''] }, chorus.d]))
    expect(onScreen()?.lines).toEqual(['C!'])
    expect(show.act({ type: 'undo' })).toEqual({ ok: false, error: 'That item is on screen. Take another cue first.' })
    ok({ type: 'end_show' }, { type: 'undo' })
    expect(words(show)).toEqual(['a', 'c', 'd', 'b', 'c', 'd'])
  })

  it('a section with no slides left goes, with its places in the order; the slide on air cannot go', () => {
    const { show, ok, onScreen } = live()
    expect(show.act(edit('song-1-s2', [chorus.d]))).toEqual({ ok: false, error: 'That slide is on screen. Take another slide first.' })
    ok(edit('song-1-s1', []))
    expect(words(show)).toEqual(['c', 'd', 'b', 'c', 'd'])
    expect(show.view().live).toEqual({ itemId: 'song-1', cueIndex: 3 })
    ok({ type: 'end_show' }, edit('song-1-s2', []))
    expect(words(show)).toEqual(['b'])
    expect(show.view().live).toBeNull()
    expect(show.view().onScreen?.slideId ?? null).toBeNull()
    ok({ type: 'go_live' })
    expect(onScreen()).toBeUndefined()
    expect(show.act(edit('song-1-s3', []))).toEqual({ ok: false, error: 'Keep at least one slide.' })
  })

  it.each([
    [edit('nope', []), 'No such section.'],
    [edit('song-1-s2', [{ id: 'song-1-s1-1', lines: ['a'] }]), 'No such slide.'],
    [edit('song-1-s2', [chorus.c, chorus.c]), 'No such slide.'],
    [edit('song-1-s2', [chorus.c, { copyOf: 'song-1-s1-1', lines: ['x'] }]), 'No such slide.'],
    [edit('song-1-s2', [chorus.c, chorus.d, { lines: [' '] }]), 'A slide needs at least one line.'],
    [{ type: 'edit_slides', itemId: 'song-1', sections: [{ id: 'song-1-s1', slides: [] }, { id: 'song-1-s1', slides: [] }] } satisfies Action, 'Name each section once.'],
    [{ type: 'edit_slides', itemId: 'nope', sections: [] } satisfies Action, 'No such item.'],
  ])('refuses %j and changes nothing', (action, error) => {
    const { show } = live()
    const before = show.view()
    expect(show.act(action)).toEqual({ ok: false, error })
    expect(show.view()).toEqual(before)
  })

  it('saving without a change leaves Redo as it was', () => {
    const { show, ok } = live()
    ok({ type: 'rename_item', itemId: 'song-1', title: 'New' }, { type: 'undo' }, edit('song-1-s2', [chorus.c, chorus.d]))
    expect(show.view().canRedo).toBe(true)
  })

  it('works on text items and refuses items without slides', () => {
    const { show, ok } = setUp()
    ok({ type: 'add_text_item', title: 'Reading', text: 'One\n\nTwo' }, { type: 'add_countdown', title: 'Start', seconds: 60 })
    ok({ type: 'edit_slides', itemId: 'text-1', sections: [{ id: 'text-1', slides: [{ id: 'text-1-2', lines: ['Two'] }, { lines: ['Three'] }] }] })
    expect(words(show)).toEqual(['Two', 'Three'])
    expect(show.act({ type: 'edit_slides', itemId: 'countdown-2', sections: [] })).toEqual({ ok: false, error: 'Only songs and text have slides to edit.' })
  })

  it('a library update takes only the slides that changed, and leaves edits kept to this service out', () => {
    const { show, ok } = setUp()
    ok(paste(SONG, 'Song', 1), edit('song-1-s2', [{ ...chorus.c, lines: ['local'] }, chorus.d]))
    ok(edit('song-1-s2', [{ ...chorus.c, lines: ['local'] }, { ...chorus.d, lines: ['shared'] }, { lines: ['new'] }], 'library'))
    ok({ type: 'add_library_song', libraryId: String(show.view().library[0]?.id) })
    expect(words(show)).toEqual(['a', 'local', 'shared', 'new', 'b', 'local', 'shared', 'new'])
    expect(show.view().items[1]?.cues.map((c) => c.lines.join('/'))).toEqual(['a', 'c', 'shared', 'new', 'b', 'c', 'shared', 'new'])
    // The library now has the same slides, so its next section can go from both.
    ok(edit('song-1-s1', [], 'library'))
    ok({ type: 'add_library_song', libraryId: String(show.view().library[0]?.id) })
    expect(show.view().items[2]?.cues.map((c) => c.lines.join('/'))).toEqual(['c', 'shared', 'new', 'b', 'c', 'shared', 'new'])
  })

  it('after a section goes from the library too, later library edits reach the right section and order', () => {
    const run = setUp()
    run.ok(paste(SONG, 'Song', 1), edit('song-1-s1', [], 'library'))
    run.ok({ type: 'update_slide', scope: 'library', itemId: 'song-1', slideId: 'song-1-s3-1', lines: ['B'] })
    expect(libraryWords(run)).toEqual(['c', 'd', 'B', 'c', 'd'])
    run.ok({ type: 'set_arrangement', scope: 'library', itemId: 'song-1', sectionIds: ['song-1-s3', 'song-1-s2'] })
    expect(libraryWords(run)).toEqual(['B', 'c', 'd'])
    // Every section the saved order names exists, or the library could not be opened again.
    const [song] = run.show.state().library
    expect(song?.arrangement.every((id) => song.sections.some((s) => s.id === id))).toBe(true)
  })

  it('slides swapped in this service only do not overwrite others in the library', () => {
    const run = setUp()
    run.ok(paste(SONG, 'Song', 1), edit('song-1-s2', [chorus.d, { lines: ['e'] }]))
    const error = 'The library slides are split differently. Choose This service only or add the library version.'
    expect(run.show.act(edit('song-1-s2', [{ ...chorus.d, lines: ['D!'] }, { id: 'song-1-s2-3', lines: ['e'] }], 'library'))).toEqual({ ok: false, error })
    expect(run.show.act({ type: 'update_slide', scope: 'library', itemId: 'song-1', slideId: chorus.d.id, lines: ['D!'] })).toEqual({ ok: false, error })
    expect(libraryWords(run)).toEqual(['a', 'c', 'd', 'b', 'c', 'd'])
  })

  it('a slide added between others for the library stays matched for the next edit, here and in a copy', () => {
    const run = setUp()
    run.ok(paste(SONG, 'Song', 1), edit('song-1-s2', [chorus.c, { lines: ['x'] }, chorus.d], 'library'))
    run.ok({ type: 'update_slide', itemId: 'song-1', slideId: chorus.c.id, lines: ['local'] })
    run.ok({ type: 'update_slide', scope: 'library', itemId: 'song-1', slideId: chorus.d.id, lines: ['D'] })
    expect(libraryWords(run)).toEqual(['a', 'c', 'x', 'D', 'b', 'c', 'x', 'D'])
    run.ok({ type: 'add_library_song', libraryId: String(run.show.view().library[0]?.id) })
    const copy = run.show.view().items[1]
    run.ok({ type: 'update_slide', scope: 'library', itemId: String(copy?.id), slideId: String(copy?.sections[1]?.slides[1]?.id), lines: ['X'] })
    expect(libraryWords(run)).toEqual(['a', 'c', 'X', 'D', 'b', 'c', 'X', 'D'])
  })

  it('pasting a library song again links it, even when its slides were numbered another way', () => {
    const run = setUp()
    run.ok(paste(SONG, 'Song', 1), edit('song-1-s2', [chorus.c, { lines: ['x'] }, chorus.d], 'library'))
    run.ok(paste(SONG.replaceAll('c\n', 'c\n\nx\n'), 'Song', 1))
    expect(run.show.view().library).toHaveLength(1)
    run.ok({ type: 'update_slide', scope: 'library', itemId: 'song-2', slideId: 'song-2-s2-2', lines: ['X'] })
    expect(libraryWords(run)).toEqual(['a', 'c', 'X', 'd', 'b', 'c', 'X', 'd'])
  })

  it('undoing the slide that was last shown leaves nothing on screen, and the item can still be edited on air', () => {
    const { show, ok, onScreen } = setUp()
    ok(addScreen, paste('Verse 1\na\n\nVerse 2\nb', 'Song', 1), edit('song-1-s1', [{ id: 'song-1-s1-1', lines: ['a'] }, { lines: ['new'] }]))
    ok({ type: 'go_to_cue', itemId: 'song-1', cueIndex: 1 }, { type: 'undo' })
    expect(show.view().onScreen?.slideId ?? null).toBeNull()
    ok({ type: 'go_live' }, edit('song-1-s2', [{ id: 'song-1-s2-1', lines: ['B'] }]))
    // A new slide may get the id of the undone one; it does not go on air by itself.
    ok(edit('song-1-s1', [{ id: 'song-1-s1-1', lines: ['a'] }, { lines: ['other'] }]))
    expect(onScreen()).toBeUndefined()
  })

  it('an indented slide nobody touched stays as it is when another one changes, on air too', () => {
    const { show, ok, onScreen } = setUp()
    ok(addScreen, { type: 'add_text_item', title: 'Psalm', text: 'One\n  indented\n\nTwo' }, { type: 'go_to_cue', itemId: 'text-1', cueIndex: 0 }, { type: 'go_live' })
    ok({ type: 'edit_slides', itemId: 'text-1', sections: [{ id: 'text-1', slides: [{ id: 'text-1-1', lines: ['One', '  indented'] }, { id: 'text-1-2', lines: ['2'] }] }] })
    expect(onScreen()?.lines).toEqual(['One', '  indented'])
    ok({ type: 'undo' })
    expect(words(show)).toEqual(['One/  indented', 'Two'])
  })

  it('saving one slide without a change leaves Undo and Redo as they were', () => {
    const { show, ok } = setUp()
    ok(paste(SONG, 'Song', 1), { type: 'rename_item', itemId: 'song-1', title: 'New' }, { type: 'undo' }, { type: 'update_slide', itemId: 'song-1', slideId: 'song-1-s2-1', lines: [' c ', ''] })
    expect(show.view().canRedo).toBe(true)
    ok({ type: 'undo' })
    expect(show.view().items).toEqual([])
  })
})
