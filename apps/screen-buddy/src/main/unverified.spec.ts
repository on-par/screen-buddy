import { describe, expect, it } from 'vitest'
import type { Action, DisplayInfo, SongItem } from '../shared/model'
import { findingsOf } from './check-rules'
import { FakeDisplays } from './fake-displays'
import { callTool } from './mcp-tools'
import { runShow } from './outputs'
import { savedFrom, savedText } from './saved'
import { emptyService } from './songs'
import type { Author } from './unverified'

const laptop: DisplayInfo = { id: '1', label: 'Built-in', bounds: { x: 0, y: 0, width: 1512, height: 982 } }
const LYRICS = 'Amazing grace\nHow sweet the sound\n\nI once was lost\nBut now am found'
const ADD: Action = { type: 'add_song_from_lyrics', title: 'Grace', lyrics: LYRICS, linesPerSlide: 2 }

const marked = (song: SongItem) => song.sections.flatMap((s) => s.slides).filter((s) => s.unverified).map((s) => s.content.lines[0])

function setUp() {
  const windows = { open: () => ({ show: () => undefined, close: () => undefined }) }
  const control = { getBounds: () => ({ x: 10, y: 10, width: 1440, height: 900 }), setBounds: () => undefined }
  const show = runShow(new FakeDisplays([laptop]), windows, control, emptyService(), () => 1000)
  const ok = (action: Action, by?: Author) => expect(show.act(action, by)).toEqual({ ok: true })
  return {
    show, ok,
    /** The first line of each slide still waiting for review, by song. */
    waiting: () => show.state().service.items.flatMap((i) => (i.kind === 'song' ? marked(i) : [])),
    waitingInLibrary: () => show.state().library.flatMap(marked),
    findings: () => findingsOf(show.state(), { media: [], misspellings: [], tooLong: new Set() }).filter((f) => f.kind === 'unverified_lyrics'),
  }
}

describe('unverified lyrics: created or edited by the assistant and not yet reviewed', () => {
  it('a song the assistant adds waits for review; one the operator adds does not', () => {
    const { show, ok, waiting, findings } = setUp()
    ok(ADD)
    expect(waiting()).toEqual([])
    expect(findings()).toEqual([])
    void callTool(show, () => Promise.reject(new Error('unused')), 'add_song_from_lyrics', { title: 'New', lyrics: 'Holy holy\n\nForever', linesPerSlide: 2 })
    expect(waiting()).toEqual(['Holy holy', 'Forever'])
    expect(findings()).toMatchObject([{ group: 'look', itemId: 'song-2', slideId: 'song-2-s1-1', slideIds: ['song-2-s1-1', 'song-2-s2-1'], location: expect.stringContaining('New · 2') as unknown }])
  })

  it('only the slide the assistant edits waits', () => {
    const { ok, waiting, findings } = setUp()
    ok(ADD)
    ok({ type: 'update_slide', itemId: 'song-1', slideId: 'song-1-s2-1', lines: ['I once was blind'] }, 'assistant')
    expect(waiting()).toEqual(['I once was blind'])
    expect(findings()).toMatchObject([{ slideId: 'song-1-s2-1', slideIds: ['song-1-s2-1'] }])
  })

  it('a slide the assistant gives the words of another, reviewed slide still waits', () => {
    const { ok, waiting } = setUp()
    ok(ADD)
    ok({ type: 'update_slide', itemId: 'song-1', slideId: 'song-1-s1-1', lines: ['I once was lost', 'But now am found'] }, 'assistant')
    expect(waiting()).toEqual(['I once was lost'])
    // Again, now that both slides read the same: the one that waits still does.
    ok({ type: 'edit_lyrics', itemId: 'song-1', linesPerSlide: 2, scope: 'service', lyrics: 'I once was lost\nBut now am found\n\nI once was lost\nBut now am found' })
    expect(waiting()).toEqual(['I once was lost'])
  })

  it('an assistant rewrite marks the changed slides and leaves the others; saving the same words marks nothing', () => {
    const { ok, waiting } = setUp()
    ok(ADD)
    ok({ type: 'edit_lyrics', itemId: 'song-1', linesPerSlide: 2, scope: 'service', lyrics: LYRICS }, 'assistant')
    expect(waiting()).toEqual([])
    ok({ type: 'edit_lyrics', itemId: 'song-1', linesPerSlide: 2, scope: 'service', lyrics: `Was blind\n\n${LYRICS}` }, 'assistant')
    expect(waiting()).toEqual(['Was blind'])
  })

  it('renaming, moving and rearranging are not lyric edits', () => {
    const { ok, waiting } = setUp()
    ok(ADD)
    ok({ type: 'rename_item', itemId: 'song-1', title: 'Other' }, 'assistant')
    ok({ type: 'set_arrangement', itemId: 'song-1', sectionIds: ['song-1-s2'] }, 'assistant')
    expect(waiting()).toEqual([])
  })

  it('an operator edit is not a review, however the slide is cut', () => {
    const { ok, waiting } = setUp()
    ok(ADD, 'assistant')
    ok({ type: 'update_slide', itemId: 'song-1', slideId: 'song-1-s1-1', lines: ['Amazing Grace!'] })
    expect(waiting()).toEqual(['Amazing Grace!', 'I once was lost'])
    ok({ type: 'edit_lyrics', itemId: 'song-1', linesPerSlide: 1, scope: 'service', lyrics: 'My own line\n\nI once was lost\nBut now am found' })
    expect(waiting()).toEqual(['I once was lost', 'But now am found'])
  })

  it('touching up a waiting line in Edit lyrics is not a review; replacing it with other words is', () => {
    const { ok, waiting } = setUp()
    ok({ ...ADD, lyrics: 'Halelujah\n\nPraise the Lrod\n\nForever and ever' }, 'assistant')
    ok({ type: 'edit_lyrics', itemId: 'song-1', linesPerSlide: 1, scope: 'service', lyrics: 'Hallelujah!\n\nPraise the Lord\n\nCome thou fount' })
    expect(waiting()).toEqual(['Hallelujah!', 'Praise the Lord'])
  })

  it('Mark reviewed clears the listed slides, or the whole song, and Undo brings the mark back', () => {
    const { ok, waiting, findings } = setUp()
    ok(ADD, 'assistant')
    ok({ type: 'mark_lyrics_reviewed', itemId: 'song-1', slideIds: ['song-1-s1-1'] })
    expect(waiting()).toEqual(['I once was lost'])
    ok({ type: 'mark_lyrics_reviewed', itemId: 'song-1' })
    expect(findings()).toEqual([])
    ok({ type: 'mark_lyrics_reviewed', itemId: 'song-1' })
    ok({ type: 'undo' })
    expect(waiting()).toEqual(['I once was lost'])
  })

  it('reviewing the song on screen does not block Undo, which leaves the words on screen alone', () => {
    const { show, ok, waiting } = setUp()
    ok(ADD, 'assistant')
    ok({ type: 'add_screen', name: 'Main', target: { type: 'window' } }, 'operator')
    ok({ type: 'add_text_item', title: 'Welcome', text: 'Hello' })
    ok({ type: 'rename_item', itemId: 'text-2', title: 'Greeting' })
    ok({ type: 'go_live' })
    ok({ type: 'go_to_cue', itemId: 'song-1', cueIndex: 0 })
    ok({ type: 'mark_lyrics_reviewed', itemId: 'song-1' })
    expect(waiting()).toEqual([])
    const live = show.view().live
    ok({ type: 'undo' })
    expect(show.view().live).toEqual(live)
  })

  it('a later assistant edit needs a new review', () => {
    const { ok, waiting } = setUp()
    ok(ADD, 'assistant')
    ok({ type: 'mark_lyrics_reviewed', itemId: 'song-1' })
    ok({ type: 'update_slide', itemId: 'song-1', slideId: 'song-1-s1-1', lines: ['Changed'] }, 'assistant')
    expect(waiting()).toEqual(['Changed'])
  })

  it('the assistant cannot review, and a review needs a song', () => {
    const { show, ok, waiting } = setUp()
    ok(ADD, 'assistant')
    expect(show.act({ type: 'mark_lyrics_reviewed', itemId: 'song-1' }, 'assistant')).toMatchObject({ ok: false })
    expect(show.act({ type: 'mark_lyrics_reviewed', itemId: 'nope' })).toMatchObject({ ok: false })
    expect(show.act({ type: 'mark_lyrics_reviewed', itemId: 'song-1', slideIds: [1] })).toEqual({ ok: false, error: 'Unknown action.' })
    expect(waiting()).toHaveLength(2)
  })

  it('the library copy waits too, brings the mark along, and is reviewed with the song', () => {
    const { show, ok, waiting, waitingInLibrary } = setUp()
    ok(ADD, 'assistant')
    expect(waitingInLibrary()).toHaveLength(2)
    ok({ type: 'add_library_song', libraryId: String(show.state().library[0]?.id) })
    expect(waiting()).toHaveLength(4)
    ok({ type: 'mark_lyrics_reviewed', itemId: 'song-1' })
    expect(waitingInLibrary()).toEqual([])
    expect(waiting()).toHaveLength(2)
    ok({ type: 'add_library_song', libraryId: String(show.state().library[0]?.id) }, 'assistant')
    expect(waiting()).toHaveLength(2)
  })

  it('the mark is saved with the service, and a damaged one is refused', () => {
    const { show, ok } = setUp()
    ok(ADD, 'assistant')
    const text = savedText(show.state())
    expect(savedFrom(JSON.parse(text))).toMatchObject({ service: { items: [{ sections: [{ slides: [{ unverified: true }] }, { slides: [{ unverified: true }] }] }] } })
    expect(savedFrom(JSON.parse(text.replace('"unverified":true', '"unverified":"yes"')))).toBe('BAD_SERVICE')
  })
})
