import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import type { FileRef } from '../shared/media'
import type { Action, DisplayInfo, Snapshot } from '../shared/model'
import { AMAZING_GRACE } from './amazing-grace.fixture'
import { FakeDisplays } from './fake-displays'
import { runShow, type Show } from './outputs'
import { parseSaved, serviceFile } from './saved'
import { emptyService } from './songs'

const laptop: DisplayInfo = { id: '1', label: 'Built-in', bounds: { x: 0, y: 0, width: 1512, height: 982 } }
const projector: DisplayInfo = { id: '2', label: 'Projector', bounds: { x: 1512, y: 0, width: 1920, height: 1080 } }
const LOOP: FileRef = { type: 'file', path: '/media/loop.mp4', kind: 'video', name: 'loop.mp4' }
const CLIP: FileRef = { type: 'file', path: '/media/announce.mp4', kind: 'video', name: 'announce.mp4' }

/** The app as main starts it: the saved service if there is one, else an empty one, saved after every change. */
function start(path: string) {
  const file = serviceFile(path)
  const saved = file.load()
  const shown: Snapshot[] = []
  const windows = { open: () => ({ show: (s: Snapshot) => shown.push(s), close: () => undefined }) }
  const control = { getBounds: () => ({ x: 10, y: 10, width: 1440, height: 900 }), setBounds: () => undefined }
  const show: Show = runShow(new FakeDisplays([laptop, projector]), windows, control, saved?.service ?? emptyService(), () => 1_000, saved?.appStyle, file.screens, file.library)
  show.onChange(() => file.save(show.state()))
  const ok = (...actions: Action[]) => {
    for (const action of actions) expect(show.act(action)).toEqual({ ok: true })
  }
  const onScreen = () => shown.at(-1)?.layers.find((l) => l.kind === 'slide')
  return { show, ok, onScreen }
}

const folder = () => mkdtempSync(join(tmpdir(), 'screen-buddy-saved-'))
const quiet = () => vi.spyOn(console, 'warn').mockImplementation(() => undefined)

describe('saving the service (13.11)', () => {
  it('songs, edits, arrangement, media cues, styles and the background come back after a relaunch', () => {
    const path = join(folder(), 'service.json')
    const first = start(path)
    first.ok(
      { type: 'add_song_from_lyrics', title: 'Amazing Grace', lyrics: AMAZING_GRACE, linesPerSlide: 2 },
      { type: 'update_slide', itemId: 'song-1', slideId: 'song-1-s1-1', lines: ['Amazing grace!', 'How sweet'] },
      { type: 'add_media', file: CLIP, duration: 42 },
      { type: 'set_cue_video', itemId: 'media-2', slideId: 'media-2-1', sound: false, volume: 0.5 },
      { type: 'set_default_background', spec: { media: { type: 'media', ref: LOOP }, dim: 0.2 } },
      { type: 'set_lyric_style', scope: 'item', itemId: 'song-1', style: { color: '#FFE27A' } },
      { type: 'set_lyric_style', scope: 'service', style: { caps: true } },
      { type: 'set_lyric_style', scope: 'app', style: { size: 6 } },
    )
    const sections = first.show.view().items[0]?.sections.map((s) => s.id) ?? []
    first.ok({ type: 'set_arrangement', itemId: 'song-1', sectionIds: [String(sections[1]), String(sections[0])] })
    const before = first.show.state()
    first.show.stop()

    const again = start(path)
    const after = again.show.state()
    expect(after.service.items).toEqual(before.service.items)
    expect(after.service.items[0]?.kind === 'song' && after.service.items[0].sections[0]?.slides[0]?.content.lines).toEqual(['Amazing grace!', 'How sweet'])
    expect([after.service.style, after.service.defaultBackground, after.appStyle]).toEqual([
      { caps: true },
      { media: { type: 'media', ref: LOOP }, dim: 0.2 },
      { size: 6 },
    ])
    expect(after.service.name).toBe(before.service.name)

    // The saved song runs as before, and a new song after the relaunch gets a fresh id (after the selected song).
    again.ok({ type: 'add_screen', name: 'Main', target: { type: 'display', displayId: projector.id } }, { type: 'go_live' })
    again.ok({ type: 'select_item', itemId: 'song-1' }, { type: 'next' })
    expect(again.onScreen()).toMatchObject({ lines: [expect.any(String), expect.any(String)], style: { color: '#FFE27A', caps: true, size: 6 } })
    again.ok({ type: 'add_song_from_lyrics', title: 'Doxology', lyrics: 'Praise God\nfrom whom', linesPerSlide: 2 })
    expect(again.show.view().items.map((i) => i.id)).toEqual(['song-1', 'song-2', 'media-2'])
  })

  it('nothing is live after a relaunch', () => {
    const path = join(folder(), 'service.json')
    const first = start(path)
    first.ok(
      { type: 'add_song_from_lyrics', title: 'A', lyrics: 'a\nb', linesPerSlide: 2 },
      { type: 'add_screen', name: 'Main', target: { type: 'display', displayId: projector.id } },
      { type: 'go_live' },
      { type: 'next' },
    )
    expect(first.show.view().live).not.toBeNull()

    const again = start(path)
    expect(again.show.view()).toMatchObject({ live: null, onAir: false, screens: [{ name: 'Main', status: 'ready' }] })
    again.ok({ type: 'add_screen', name: 'Booth', target: { type: 'window' } }, { type: 'go_live' })
    expect(again.show.view().screens.map(s => s.name)).toEqual(['Main', 'Booth'])
    expect(again.show.view().layers.every((l) => l.empty)).toBe(true)
  })

  it('a first start has no file and starts empty, without a warning', () => {
    const warn = quiet()
    const { show } = start(join(folder(), 'service.json'))
    expect(show.view().items).toEqual([])
    expect(warn).not.toHaveBeenCalled()
    warn.mockRestore()
  })

  it('a file that does not check out is set aside, says why in one line, and the app starts empty', () => {
    const cases: [string, string][] = [
      ['{not json', 'BAD_JSON'],
      ['{"version":2,"service":{"name":"x","items":[]}}', 'BAD_VERSION'],
      ['{"version":1,"service":{"name":"x","items":[{"kind":"song","id":"a"}]}}', 'BAD_SERVICE'],
      ['{"version":1,"service":{"name":"x","items":[{"kind":"media","id":"m","title":"m","loop":false,"slides":[{"id":"s","edited":false,"content":{"type":"media","media":{"type":"file","path":"relative.mp4","kind":"video","name":"x"}}}]}]}}', 'BAD_SERVICE'],
      ['{"version":1,"service":{"name":"x","items":[]},"appStyle":{"color":"red"}}', 'BAD_STYLE'],
      ['{"version":1,"service":{"name":"x","items":[],"defaultBackground":{"media":{"type":"color","value":"#000000"},"dim":2}}}', 'BAD_STYLE'],
    ]
    for (const [text, code] of cases) {
      const path = join(folder(), 'service.json')
      writeFileSync(path, text)
      const warn = quiet()
      const { show } = start(path)
      expect(show.view().items).toEqual([])
      expect(warn.mock.calls).toEqual([[`[screen-buddy] service-read failed code=${code}`]])
      warn.mockRestore()
      expect(readFileSync(`${path}.bad`, 'utf8')).toBe(text)
    }
  })

  it('a song whose arrangement names a missing section, or two items with one id, are refused', () => {
    const song = { kind: 'song', id: 'a', title: 'A', linesPerSlide: 2, themeId: 'deep', sections: [{ id: 'v', name: 'Verse 1', slides: [] }] }
    for (const items of [[{ ...song, arrangement: ['x'] }], [{ ...song, arrangement: ['v'] }, { ...song, arrangement: ['v'] }]]) {
      const path = join(folder(), 'service.json')
      writeFileSync(path, JSON.stringify({ version: 1, service: { name: 'x', items } }))
      const warn = quiet()
      expect(start(path).show.view().items).toEqual([])
      expect(warn.mock.calls).toEqual([['[screen-buddy] service-read failed code=BAD_SERVICE']])
      warn.mockRestore()
    }
  })

  it('a failed write says so in one line and the show goes on', () => {
    const path = join(folder(), 'missing-folder', 'service.json')
    const warn = quiet()
    const { show, ok } = start(path)
    ok({ type: 'add_song_from_lyrics', title: 'A', lyrics: 'a\nb', linesPerSlide: 2 })
    expect(show.view().items).toHaveLength(1)
    expect(warn).toHaveBeenCalledWith('[screen-buddy] service-write failed code=ENOENT')
    expect(warn).toHaveBeenCalledWith('[screen-buddy] library-write failed code=ENOENT')
    expect(existsSync(path)).toBe(false)
    warn.mockRestore()
  })
})

describe('what a saved file must hold', () => {
  const PICTURE: FileRef = { type: 'file', path: '/media/welcome.png', kind: 'image', name: 'welcome.png' }
  const slide = { id: 'v-1', edited: false, content: { type: 'text', lines: ['a', 'b'] } }
  const song = { kind: 'song', id: 'song-1', title: 'A', linesPerSlide: 2, themeId: 'deep', sections: [{ id: 'v', name: 'Verse 1', slides: [slide] }], arrangement: ['v', 'v'] }
  const video = { id: 'm-1', edited: false, content: { type: 'media', media: CLIP }, video: { sound: true, volume: 0.5 }, duration: 42 }
  const picture = { id: 'p-1', edited: false, content: { type: 'media', media: PICTURE } }
  const media = { kind: 'media', id: 'media-2', title: 'Clip', loop: false, slides: [video, picture] }
  const valid = { version: 1, service: { name: 'Sunday', items: [song, media] }, appStyle: { size: 6 } }
  const GONE = Symbol('gone')
  type Path = (string | number)[]

  /** The valid file with the value at `path` replaced (or removed), as text. */
  function edited(path: Path, value: unknown): string {
    const file: unknown = structuredClone(valid)
    let node = file
    for (const key of path.slice(0, -1)) node = typeof node === 'object' && node !== null ? Reflect.get(node, key) : undefined
    const last = path.at(-1) ?? ''
    if (typeof node === 'object' && node !== null) {
      if (value === GONE) Reflect.deleteProperty(node, last)
      else Reflect.set(node, last, value)
    }
    return JSON.stringify(file)
  }
  const SONG: Path = ['service', 'items', 0]
  const SLIDE: Path = [...SONG, 'sections', 0, 'slides', 0]
  const MEDIA: Path = ['service', 'items', 1]
  const VIDEO: Path = [...MEDIA, 'slides', 0]

  it('takes a full file, and songs and media with their optional fields left out or set', () => {
    expect(parseSaved(JSON.stringify(valid))).toMatchObject({ service: { name: 'Sunday', items: [song, media], layers: emptyService().layers }, appStyle: { size: 6 } })
    expect(parseSaved(edited(['appStyle'], GONE))).toMatchObject({ appStyle: {} })
    const fine: [Path, unknown][] = [
      [[...SONG, 'background'], { type: 'builtin', id: 'aurora' }],
      [[...SONG, 'background'], PICTURE],
      [[...SONG, 'style'], { caps: true }],
      [[...SONG, 'linesPerSlide'], 1],
      [[...SONG, 'linesPerSlide'], 4],
      [[...VIDEO, 'video', 'volume'], 0],
      [[...VIDEO, 'video', 'volume'], 1],
      [[...VIDEO, 'duration'], 0],
      [[...VIDEO, 'fit'], 'fit'],
      [[...VIDEO, 'fit'], 'fill'],
      [[...SONG, 'background'], { media: { type: 'media', ref: LOOP }, dim: 0.2 }],
    ]
    for (const [path, value] of fine) expect(parseSaved(edited(path, value)), path.join('.')).not.toBeTypeOf('string')
    const plain = { media: { type: 'color', value: '#000000' }, dim: 0 }
    expect(parseSaved(edited(['service', 'defaultBackground'], plain))).toMatchObject({ service: { defaultBackground: plain } })
    expect(parseSaved(edited(['service', 'style'], { caps: true }))).toMatchObject({ service: { style: { caps: true } } })
  })

  it('refuses a file with any one field wrong', () => {
    const broken: [Path, unknown, string][] = [
      [['version'], [], 'BAD_VERSION'],
      [['service'], null, 'BAD_SERVICE'],
      [['service'], [], 'BAD_SERVICE'],
      [['service', 'name'], 3, 'BAD_SERVICE'],
      [['service', 'items'], {}, 'BAD_SERVICE'],
      [['service', 'items', 2], 'x', 'BAD_SERVICE'],
      [[...SONG, 'id'], 1, 'BAD_SERVICE'],
      [[...SONG, 'kind'], 'timer', 'BAD_SERVICE'],
      [[...SONG, 'title'], null, 'BAD_SERVICE'],
      [[...SONG, 'themeId'], GONE, 'BAD_SERVICE'],
      [[...SONG, 'linesPerSlide'], 5, 'BAD_SERVICE'],
      [[...SONG, 'linesPerSlide'], '2', 'BAD_SERVICE'],
      [[...SONG, 'sections'], {}, 'BAD_SERVICE'],
      [[...SONG, 'sections', 0, 'id'], GONE, 'BAD_SERVICE'],
      [[...SONG, 'sections', 0, 'name'], GONE, 'BAD_SERVICE'],
      [[...SONG, 'sections', 0, 'slides'], GONE, 'BAD_SERVICE'],
      [SLIDE, 'a', 'BAD_SERVICE'],
      [[...SLIDE, 'id'], GONE, 'BAD_SERVICE'],
      [[...SLIDE, 'edited'], 'no', 'BAD_SERVICE'],
      [[...SLIDE, 'content'], GONE, 'BAD_SERVICE'],
      [[...SLIDE, 'content', 'type'], 'media', 'BAD_SERVICE'],
      [[...SLIDE, 'content', 'lines'], ['a', 2], 'BAD_SERVICE'],
      [[...SLIDE, 'content', 'lines'], 'a', 'BAD_SERVICE'],
      [[...SONG, 'arrangement'], 'v', 'BAD_SERVICE'],
      [[...SONG, 'arrangement'], [1], 'BAD_SERVICE'],
      [[...SONG, 'background'], { type: 'builtin', id: 'ember' }, 'BAD_SERVICE'],
      [[...SONG, 'background'], { type: 'theme', id: 'aurora' }, 'BAD_SERVICE'],
      [[...SONG, 'background'], 'aurora', 'BAD_SERVICE'],
      [[...SONG, 'style'], { size: 99 }, 'BAD_SERVICE'],
      [[...MEDIA, 'title'], GONE, 'BAD_SERVICE'],
      [[...MEDIA, 'loop'], 'no', 'BAD_SERVICE'],
      [[...MEDIA, 'slides'], [], 'BAD_SERVICE'],
      [[...MEDIA, 'slides'], {}, 'BAD_SERVICE'],
      [VIDEO, 'x', 'BAD_SERVICE'],
      [[...VIDEO, 'id'], GONE, 'BAD_SERVICE'],
      [[...VIDEO, 'edited'], GONE, 'BAD_SERVICE'],
      [[...VIDEO, 'content'], GONE, 'BAD_SERVICE'],
      [[...VIDEO, 'content', 'type'], 'text', 'BAD_SERVICE'],
      [[...VIDEO, 'content', 'media'], GONE, 'BAD_SERVICE'],
      [[...VIDEO, 'video'], 'on', 'BAD_SERVICE'],
      [[...VIDEO, 'video', 'sound'], 'on', 'BAD_SERVICE'],
      [[...VIDEO, 'video', 'volume'], '1', 'BAD_SERVICE'],
      [[...VIDEO, 'video', 'volume'], -0.1, 'BAD_SERVICE'],
      [[...VIDEO, 'video', 'volume'], 1.1, 'BAD_SERVICE'],
      [[...VIDEO, 'fit'], 'zoom', 'BAD_SERVICE'],
      [[...VIDEO, 'duration'], '42', 'BAD_SERVICE'],
      [[...VIDEO, 'duration'], -1, 'BAD_SERVICE'],
      [['service', 'style'], { align: 'justify' }, 'BAD_STYLE'],
      [['appStyle'], 'big', 'BAD_STYLE'],
      [['service', 'defaultBackground'], { media: 'loop' }, 'BAD_STYLE'],
    ]
    for (const [path, value, code] of broken) expect(parseSaved(edited(path, value)), `${path.join('.')} = ${String(value)}`).toBe(code)
  })
})

describe('screen workspace (24, 25, 27)', () => {
  it('restores a window without starting the show, then adds a second screen independently', () => {
    const path = join(folder(), 'service.json')
    const first = start(path)
    first.ok({ type: 'add_screen', name: 'Booth', target: { type: 'window' } })
    first.show.stop()
    const again = start(path)
    expect(again.show.view().screens).toMatchObject([{ name: 'Booth', status: 'ready' }])
    again.ok({ type: 'add_screen', name: 'Main', target: { type: 'display', displayId: projector.id } })
    expect(new Set(again.show.view().screens.map(s => s.id)).size).toBe(2)
  })

  it('keeps the service and opens no outputs when screen assignments are invalid', () => {
    const dir = folder()
    const path = join(dir, 'service.json')
    const first = start(path)
    first.ok({ type: 'add_song_from_lyrics', title: 'Grace', lyrics: 'Grace', linesPerSlide: 2 })
    first.show.stop()
    const main = { id: 'screen-1', layout: 'full', name: 'Main', target: { type: 'display', displayKey: { id: '2', label: 'Main', width: 1920, height: 1080 } } }
    const warn = quiet()
    for (const screens of [[main, { ...main, name: 'Second', id: 'screen-2' }], [{ ...main, target: null }],
      [{ ...main, layout: 'unknown' }], [{ ...main, name: ' ' }], [{ ...main, id: 'other' }],
      [main, { ...main, name: 'MAIN', target: { type: 'window' }, id: 'screen-2' }]]) {
      writeFileSync(join(dir, 'workspace.json'), JSON.stringify({ screens }))
      const again = start(path)
      expect(again.show.view()).toMatchObject({ screens: [], onAir: false, items: [{ title: 'Grace' }] })
      again.show.stop()
    }
    warn.mockRestore()
  })
})

it('a local library song survives removal from a service, relaunch and repeat adds', () => {
  const path = join(folder(), 'service.json')
  const first = start(path)
  const song = { type: 'add_song_from_lyrics' as const, title: 'Grace', lyrics: AMAZING_GRACE }
  first.ok(song, song)
  expect(first.show.view().library).toMatchObject([{ title: 'Grace', firstLine: 'Amazing grace! How sweet the sound' }])
  first.ok({ type: 'delete_item', itemId: 'song-1' }, { type: 'delete_item', itemId: 'song-2' })
  first.show.stop()
  const again = start(path)
  const libraryId = String(again.show.view().library[0]?.id)
  again.ok({ type: 'add_library_song', libraryId }, { type: 'add_library_song', libraryId })
  expect(again.show.view().items.map(i => i.title)).toEqual(['Grace', 'Grace'])
  expect(again.show.view().items[0]?.id).not.toEqual(again.show.view().items[1]?.id)
})

it('service-only edits stay local while a library edit changes future copies and can be undone', () => {
  const path = join(folder(), 'service.json')
  const { show, ok } = start(path)
  ok({ type: 'add_song_from_lyrics', title: 'Grace', lyrics: 'One\nTwo\nThree\nFour' })
  const libraryId = String(show.view().library[0]?.id)
  const copy = { type: 'add_library_song' as const, libraryId }
  const edit = { type: 'update_slide' as const, itemId: 'song-1', slideId: 'song-1-s1-1', lines: ['Local'] }
  ok(edit, copy)
  expect(show.view().items[1]?.cues[0]?.lines).toEqual(['One', 'Two'])
  ok({ ...edit, lines: ['Shared'], scope: 'library' })
  expect(show.view().library[0]?.firstLine).toBe('Shared')
  ok({ type: 'undo' })
  expect(show.view().library[0]?.firstLine).toBe('One')
  ok({ type: 'redo' })
  const again = start(path)
  again.ok(copy)
  expect(again.show.view().items.find(i => i.id === 'song-3')?.cues[0]?.lines).toEqual(['Shared'])
  expect(again.show.view().items.find(i => i.id === 'song-2')?.cues[0]?.lines).toEqual(['One', 'Two'])
})

it('a damaged library is preserved before saving any new song', () => {
  const dir = folder()
  const path = join(dir, 'songs.json')
  writeFileSync(path, '[broken')
  const log = quiet()
  const session = start(join(dir, 'service.json'))
  session.ok({ type: 'add_song_from_lyrics', title: 'Grace', lyrics: AMAZING_GRACE })
  log.mockRestore()
  expect(readFileSync(path + '.bad', 'utf8')).toBe('[broken')
  expect(start(join(dir, 'service.json')).show.view().library).toMatchObject([{ title: 'Grace' }])
})

it('does not replace unrelated library lines when another service has split slides differently', () => {
  const { show, ok } = start(join(folder(), 'service.json'))
  const song = { type: 'add_song_from_lyrics' as const, title: 'Grace', lyrics: 'A\nB\nC\nD' }
  ok({ ...song, linesPerSlide: 2 }, { ...song, linesPerSlide: 1 })
  expect(show.view().library).toHaveLength(1)
  const edit = { type: 'update_slide' as const, itemId: 'song-2', slideId: 'song-2-s1-2', lines: ['X'], scope: 'library' as const }
  expect(show.act(edit)).toMatchObject({ ok: false })
  ok({ ...edit, scope: 'service' }, { type: 'add_library_song', libraryId: String(show.view().library[0]?.id) })
  expect(show.view().items[2]?.cues.map(cue => cue.lines)).toEqual([['A', 'B'], ['C', 'D']])
})

it('rebuilds a missing library from a reordered service without crossing song links', () => {
  const path = join(folder(), 'service.json')
  const first = start(path)
  first.ok({ type: 'add_song_from_lyrics', title: 'One', lyrics: 'First' },
    { type: 'add_song_from_lyrics', title: 'Two', lyrics: 'Second' },
    { type: 'move_item', itemId: 'song-2', before: 'song-1' })
  const moved = join(folder(), 'service.json')
  writeFileSync(moved, readFileSync(path))
  const again = start(moved)
  expect(again.show.view().library.map(s => s.title).toSorted()).toEqual(['One', 'Two'])
  again.ok({ type: 'rename_item', itemId: 'song-1', title: 'First song', scope: 'library' })
  expect(again.show.view().library).toContainEqual(expect.objectContaining({ title: 'First song', firstLine: 'First' }))
})

it('refuses a library edit that would duplicate an existing title and lyrics', () => {
  const { show, ok } = start(join(folder(), 'service.json'))
  ok({ type: 'add_song_from_lyrics', title: 'One', lyrics: 'Same' },
    { type: 'add_song_from_lyrics', title: 'Two', lyrics: 'Same' })
  expect(show.act({ type: 'rename_item', itemId: 'song-2', title: 'One', scope: 'library' }).ok).toBe(false)
  expect(show.view().library.map(s => s.title)).toEqual(['One', 'Two'])
})
