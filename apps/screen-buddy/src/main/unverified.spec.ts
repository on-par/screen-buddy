import { describe, expect, it } from 'vitest'
import type { SongItem } from '../shared/model'
import { fixtureShow } from './assistant/assistant.fixture'
import { fileText, parseFile } from './service-file'
import { pageMayAct } from './media/media-show'
import { buildView } from './view'

const lyrics = 'One line here\n\nTwo lines here'

function setUp() {
  const { show, ok } = fixtureShow()
  ok({ type: 'add_song_from_lyrics', title: 'New', lyrics, linesPerSlide: 1, unverified: true })
  const song = (): SongItem => {
    const item = show.state().service.items.at(-1)
    if (item?.kind !== 'song') throw new Error('no song')
    return item
  }
  const flags = (of: SongItem = song()) => of.sections.flatMap((s) => s.slides.map((slide) => slide.unverified === true))
  const library = () => show.state().library.find((s) => s.id === song().libraryId) ?? song()
  return { show, ok, song, flags, library, slideId: (n: number) => song().sections.flatMap((s) => s.slides)[n]?.id }
}

describe('unverified lyrics', () => {
  it('are marked slide by slide, shown to the operator, and still marked when the song comes back from the library', () => {
    const t = setUp()
    expect(t.flags()).toEqual([true, true])
    expect(buildView(t.show.state()).items.at(-1)?.cues.map((c) => c.unverified)).toEqual([true, true])
    expect(buildView(t.show.state()).items[0]?.cues.some((c) => c.unverified)).toBe(false)
    t.ok({ type: 'add_library_song', libraryId: t.library().id })
    expect(t.flags()).toEqual([true, true])
  })

  it('clear on the slide the operator edits', () => {
    const t = setUp()
    t.ok({ type: 'update_slide', itemId: t.song().id, slideId: t.slideId(0), lines: ['My line'] })
    expect(t.flags()).toEqual([false, true])
  })

  it('clear on a slide changed in the slide editor, and stay on the others and on a copy nobody has read', () => {
    const t = setUp()
    const [section] = t.song().sections
    if (!section) throw new Error('no section')
    const [one, two] = section.slides.map(({ id, content }) => ({ id, lines: content.lines }))
    if (!one) throw new Error('no slide')
    const rest = two ? [two] : []
    t.ok({ type: 'edit_slides', itemId: t.song().id, sections: [{ id: section.id, slides: [one, { lines: one.lines }, { lines: ['Typed by hand'] }, ...rest] }] })
    expect(t.flags().slice(0, 3)).toEqual([true, true, false])
    t.ok({ type: 'edit_slides', itemId: t.song().id, sections: [{ id: section.id, slides: [{ id: one.id, lines: ['Now mine'] }, ...rest] }] })
    expect(t.flags()[0]).toBe(false)
    expect(t.flags().at(-1)).toBe(true)
  })

  it('stay on a slide saved without a change, and through media put on it', () => {
    const t = setUp()
    const ids = { itemId: t.song().id, slideId: t.slideId(0) }
    t.ok({ type: 'update_slide', ...ids, lines: ['One line here'] },
      { type: 'set_slide_background', ...ids, spec: { media: { type: 'color', value: '#102030' }, dim: 0 } })
    expect(t.flags()).toEqual([true, true])
    t.ok({ type: 'verify_lyrics', itemId: ids.itemId })
    expect(t.song().sections[0]?.slides[0]).toMatchObject({ background: { media: { value: '#102030' } } })
    expect(t.flags()).toEqual([false, false])
  })

  it('clear when the operator replaces the lyrics', () => {
    const t = setUp()
    t.ok({ type: 'edit_lyrics', scope: 'service', itemId: t.song().id, lyrics, linesPerSlide: 1 })
    expect(t.flags()).toEqual([false, false])
  })

  it('clear when the operator marks them reviewed, in the library too, and Undo brings the mark back', () => {
    const t = setUp()
    t.ok({ type: 'verify_lyrics', itemId: t.song().id })
    expect(t.flags()).toEqual([false, false])
    expect(t.flags(t.library())).toEqual([false, false])
    t.ok({ type: 'undo' })
    expect(t.flags()).toEqual([true, true])
  })

  it('clear in the library when the operator writes the same words themselves', () => {
    const t = setUp()
    t.ok({ type: 'undo' }, { type: 'add_song_from_lyrics', title: 'New', lyrics, linesPerSlide: 1 })
    expect(t.flags()).toEqual([false, false])
    expect(t.flags(t.library())).toEqual([false, false])
  })

  it('leave the slides a rewrite did not touch as they were', () => {
    const t = setUp()
    t.ok({ type: 'verify_lyrics', itemId: t.song().id })
    t.ok({ type: 'edit_lyrics', scope: 'service', itemId: t.song().id, lyrics: 'One line here\n\nChanged words', linesPerSlide: 1, unverified: true })
    expect(t.flags()).toEqual([false, true])
  })

  it('are saved in the service file and read back', () => {
    const t = setUp()
    const read = parseFile(fileText(t.show.state().service, null), '/tmp/a.screenbuddy')
    expect('service' in read && read.service.items.at(-1)).toEqual(t.song())
  })
})

describe('several edits as one step', () => {
  it('cannot come from the page, which may not name files', () => {
    const { show } = setUp()
    expect(pageMayAct({ type: 'apply_edits', from: null, actions: [] }, show.state().service)).toBe(false)
  })

  it('are all made or none', () => {
    const { show } = setUp()
    const before = show.state().service
    const result = show.act({ type: 'apply_edits', from: null, actions: [{ type: 'add_text_item', title: 'A', text: 'a' }, { type: 'delete_item', itemId: 'nope' }] })
    expect(result.ok).toBe(false)
    expect(show.state().service).toBe(before)
  })

  it('may not hold a live action, or another set of edits', () => {
    const { show } = setUp()
    for (const type of ['go_live', 'clear_all', 'undo', 'apply_edits', 'create_service']) {
      expect(show.act({ type: 'apply_edits', from: null, actions: [{ type, from: null, actions: [], name: 'x' }] }).ok).toBe(false)
    }
  })
})
