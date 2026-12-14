import { describe, expect, it } from 'vitest'
import type { Action, DisplayInfo, Snapshot } from '../shared/model'
import { BUILT_IN_STYLE, type LyricStyle } from '../shared/style'
import { FakeDisplays } from './fake-displays'
import { runShow } from './outputs'
import { emptyService } from './songs'

const laptop: DisplayInfo = { id: '1', label: 'Built-in', bounds: { x: 0, y: 0, width: 1512, height: 982 } }
const projector: DisplayInfo = { id: '2', label: 'Projector', bounds: { x: 1512, y: 0, width: 1920, height: 1080 } }

/** Two songs, A (live on the projector) and B. `drawn()` is the style the projector draws the slide with. */
function setUp() {
  const shown: Snapshot[] = []
  const windows = { open: () => ({ show: (s: Snapshot) => shown.push(s), close: () => undefined }) }
  const control = { getBounds: () => ({ x: 10, y: 10, width: 1440, height: 900 }), setBounds: () => undefined }
  const show = runShow(new FakeDisplays([laptop, projector]), windows, control, emptyService(), () => 1_000)
  const ok = (...actions: Action[]) => {
    for (const action of actions) expect(show.act(action)).toEqual({ ok: true })
  }
  ok(
    { type: 'add_song_from_lyrics', title: 'A', lyrics: 'Alpha one\nAlpha two' },
    { type: 'add_song_from_lyrics', title: 'B', lyrics: 'Beta one\nBeta two' },
    { type: 'add_screen', name: 'Main', target: { type: 'display', displayId: '2' } },
    { type: 'go_to_cue', itemId: 'song-1', cueIndex: 0 },
    { type: 'go_live' },
  )
  const drawn = () => {
    const slide = shown.at(-1)?.layers.find((l) => l.kind === 'slide')
    return slide?.kind === 'slide' ? slide.style : null
  }
  const thumb = (itemId: string) => {
    const slide = show.view().items.find((i) => i.id === itemId)?.cues[0]?.thumb.layers.find((l) => l.kind === 'slide')
    return slide?.kind === 'slide' ? slide.style : null
  }
  return { show, ok, drawn, thumb }
}

const set = (scope: 'item' | 'service' | 'app', style: LyricStyle, itemId?: string): Action => ({
  type: 'set_lyric_style',
  scope,
  style,
  ...(itemId ? { itemId } : {}),
})

describe('lyric style', () => {
  it('slides start in the built-in style: Inter bold, 4.6%, white, centred, soft shadow', () => {
    const { drawn } = setUp()

    expect(drawn()).toEqual(BUILT_IN_STYLE)
  })

  it('a song\'s own style changes its live slide and its thumbnails, and no other song (A1 AC 1, 2)', () => {
    const { ok, drawn, thumb, show } = setUp()
    ok(set('item', { font: { family: 'Georgia', bold: false }, color: '#FFFBE8' }, 'song-1'))

    expect(drawn()).toMatchObject({ font: { family: 'Georgia', bold: false }, color: '#FFFBE8', size: 4.6 })
    expect(thumb('song-1')?.color).toBe('#FFFBE8')
    expect(thumb('song-2')).toEqual(BUILT_IN_STYLE)
    expect(show.view().items.map((i) => i.style)).toEqual([{ font: { family: 'Georgia', bold: false }, color: '#FFFBE8' }, null])
    expect(show.view().live).toEqual({ itemId: 'song-1', cueIndex: 0 })
  })

  it('resolves per field: song, then service, then all songs, then built-in (A1 AC 3)', () => {
    const { ok, drawn, thumb, show } = setUp()
    ok(set('app', { size: 6, color: '#000000', caps: true }), set('service', { color: '#FFE27A', align: 'left' }), set('item', { size: 5 }, 'song-1'))

    expect(drawn()).toMatchObject({ size: 5, color: '#FFE27A', align: 'left', caps: true, lineSpacing: 1.28 })
    expect(thumb('song-2')).toMatchObject({ size: 6, color: '#FFE27A', align: 'left', caps: true })
    expect(show.view().serviceStyle).toEqual({ color: '#FFE27A', align: 'left' })
    expect(show.view().appStyle).toEqual({ size: 6, color: '#000000', caps: true })
  })

  it('a later edit at a level merges with what that level already sets', () => {
    const { ok, show } = setUp()
    ok(set('service', { color: '#FFE27A' }), set('service', { position: { mode: 'custom', offset: 70 } }))

    expect(show.view().serviceStyle).toEqual({ color: '#FFE27A', position: { mode: 'custom', offset: 70 } })
  })

  it('reset removes one field or the whole level; the song then follows the service (A1 AC 5)', () => {
    const { ok, drawn, show } = setUp()
    ok(set('service', { color: '#9FF3DF' }), set('item', { size: 7, color: '#FFFFFF' }, 'song-1'))

    ok({ type: 'reset_lyric_style', scope: 'item', itemId: 'song-1', fields: ['color'] })
    expect(drawn()).toMatchObject({ size: 7, color: '#9FF3DF' })

    ok({ type: 'reset_lyric_style', scope: 'item', itemId: 'song-1' })
    expect(show.view().items[0]?.style).toBeNull()
    expect(drawn()).toMatchObject({ size: 4.6, color: '#9FF3DF' })

    ok(set('app', { size: 8 }), { type: 'reset_lyric_style', scope: 'service' }, { type: 'reset_lyric_style', scope: 'app', fields: ['size'] })
    expect(show.view().serviceStyle).toBeNull()
    expect(show.view().appStyle).toEqual({})
    expect(drawn()).toEqual(BUILT_IN_STYLE)
  })

  it('Apply to all songs from a song: every song draws that style and none keeps its own (A1 AC 4)', () => {
    const { ok, drawn, thumb, show } = setUp()
    ok(set('service', { align: 'right' }), set('item', { color: '#BCD0FF' }, 'song-1'), set('item', { size: 8 }, 'song-2'))

    ok({ type: 'apply_style_to_all_songs', from: 'item', itemId: 'song-1' })
    expect(show.view().items.map((i) => i.style)).toEqual([null, null])
    expect(show.view().serviceStyle).toEqual({ align: 'right', color: '#BCD0FF' })
    expect(drawn()).toMatchObject({ align: 'right', color: '#BCD0FF', size: 4.6 })
    expect(thumb('song-2')).toMatchObject({ align: 'right', color: '#BCD0FF', size: 4.6 })
  })

  it('Apply to all songs from the service keeps the service style; from all songs it drops the service style too', () => {
    const { ok, show } = setUp()
    ok(set('service', { align: 'right' }), set('item', { size: 8 }, 'song-2'), { type: 'apply_style_to_all_songs', from: 'service' })
    expect(show.view().serviceStyle).toEqual({ align: 'right' })
    expect(show.view().items[1]?.style).toBeNull()

    ok(set('app', { caps: true }), { type: 'apply_style_to_all_songs', from: 'app' })
    expect(show.view().serviceStyle).toBeNull()
    expect(show.view().appStyle).toEqual({ caps: true })
  })

  it('refuses a style field out of range by name, and a song style without a song (Q-V schema edge)', () => {
    const { show } = setUp()
    const before = show.view()

    expect(show.act(set('item', { color: 'red' }, 'song-1'))).toEqual({ ok: false, error: 'color must be #RRGGBB or #RRGGBBAA.' })
    expect(show.act(set('item', { size: 4 }))).toEqual({ ok: false, error: 'Pick a song to style.' })
    expect(show.act(set('item', { size: 4 }, 'nope'))).toEqual({ ok: false, error: 'Pick a song to style.' })
    expect(show.act({ type: 'reset_lyric_style', scope: 'item' })).toEqual({ ok: false, error: 'Pick a song to style.' })
    expect(show.view()).toEqual(before)
  })

  it.each([
    { type: 'set_lyric_style', scope: 'song', style: {} },
    { type: 'set_lyric_style', scope: 'app' },
    { type: 'set_lyric_style', scope: 'app', style: null },
    { type: 'set_lyric_style', scope: 'item', itemId: 1, style: {} },
    { type: 'reset_lyric_style', scope: 'app', fields: ['colour'] },
    { type: 'reset_lyric_style', scope: 'app', fields: 'color' },
    { type: 'reset_lyric_style', scope: 'everywhere' },
    { type: 'apply_style_to_all_songs', from: 'song' },
    { type: 'apply_style_to_all_songs', from: 'item', itemId: 2 },
  ])('answers a malformed style action instead of changing anything: %j', (malformed) => {
    const { show } = setUp()
    const before = show.view()

    expect(show.act(malformed)).toEqual({ ok: false, error: 'Unknown action.' })
    expect(show.view()).toEqual(before)
  })
})
