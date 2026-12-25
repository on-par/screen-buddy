import { mkdtempSync, truncateSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { Action, DisplayInfo } from '../shared/model'
import type { ImportedSong } from '../shared/song-import'
import { FakeDisplays } from './fake-displays'
import { runShow } from './outputs'
import { workspaceFiles } from './saved'
import { readSongFiles } from './song-files'
import { emptyService } from './songs'
import { PROPRESENTER_TXT, SONGSELECT_TXT, SONGSELECT_USR } from './songs-import.fixture'

const laptop: DisplayInfo = { id: '1', label: 'Built-in', bounds: { x: 0, y: 0, width: 1512, height: 982 } }

afterEach(() => vi.restoreAllMocks())

/** The app over a data folder, with files to import from. */
function setUp(folder = mkdtempSync(join(tmpdir(), 'screen-buddy-songs-'))) {
  const files = workspaceFiles(folder)
  const windows = { open: () => ({ show: () => undefined, close: () => undefined }) }
  const control = { getBounds: () => laptop.bounds, setBounds: () => undefined }
  const show = runShow(new FakeDisplays([laptop]), windows, control, emptyService(), () => 1_000, files.appStyle, files.screens, files.library)
  show.onChange(() => files.save(show.state()))
  const file = (name: string, content: string | Uint8Array) => {
    const path = join(folder, name)
    writeFileSync(path, content)
    return path
  }
  const read = (...paths: string[]) => readSongFiles(paths, show.state().library)
  const titles = () => show.view().library.map((song) => song.title)
  return { folder, show, file, read, titles }
}

const importing = (songs: ImportedSong[]): Action => ({
  type: 'import_songs',
  songs: songs.map(({ title, lyrics, linesPerSlide, credits }) => ({ title, lyrics, linesPerSlide, credits })),
})

describe('importing songs', () => {
  it('adds reviewed songs to the library with their credits, leaves the service alone, and keeps them after a relaunch', async () => {
    const { folder, show, file, read, titles } = setUp()
    const { songs, problems } = await read(file('Grace.txt', SONGSELECT_TXT), file('holy.USR', SONGSELECT_USR), file('pp.txt', PROPRESENTER_TXT))
    expect(problems).toEqual([])
    expect(songs.map((s) => [s.file, s.title, s.match.kind])).toEqual([
      ['Grace.txt', 'Amazing Grace', 'new'], ['holy.USR', 'Holy Holy Holy', 'new'], ['pp.txt', 'Doxology', 'new'], ['pp.txt', 'Blest Be the Tie', 'new'],
    ])
    expect(titles()).toEqual([])

    expect(show.act(importing(songs))).toEqual({ ok: true })
    expect(show.view().notice?.text).toBe('Added 4 songs to the song library.')
    expect(show.view().items).toEqual([])

    const again = setUp(folder)
    expect(again.titles()).toEqual(['Amazing Grace', 'Holy Holy Holy', 'Doxology', 'Blest Be the Tie'])
    expect(again.show.act({ type: 'add_library_song', libraryId: 'library-1' })).toEqual({ ok: true })
    expect(again.show.state().service.items[0]).toMatchObject({
      title: 'Amazing Grace', credits: { authors: 'John Newton, John P. Rees', copyright: '© Public Domain', ccli: '1234567' },
    })
  })

  it('importing the same file again finds every song and adds none', async () => {
    const { show, file, read, titles } = setUp()
    const path = file('Grace.txt', SONGSELECT_TXT)
    show.act(importing((await read(path)).songs))

    const { songs } = await read(path)
    expect(songs[0]?.match).toEqual({ kind: 'same', title: 'Amazing Grace' })
    expect(show.act(importing(songs))).toEqual({ ok: true })
    expect(show.view().notice?.text).toBe('1 was already there.')
    expect(titles()).toEqual(['Amazing Grace'])
  })

  it('finds an edited, renamed song by its CCLI number and never overwrites it', async () => {
    const { show, file, read, titles } = setUp()
    const path = file('Grace.txt', SONGSELECT_TXT)
    show.act(importing((await read(path)).songs))
    show.act({ type: 'add_library_song', libraryId: 'library-1' })
    show.act({ type: 'edit_lyrics', scope: 'library', itemId: 'song-1', lyrics: 'Verse 1\nOur own words', linesPerSlide: 2 })
    show.act({ type: 'rename_item', scope: 'library', itemId: 'song-1', title: 'Grace (ours)' })

    const { songs } = await read(path)
    expect(songs[0]?.match).toEqual({ kind: 'different', title: 'Grace (ours)' })
    show.act(importing(songs))
    expect(show.view().library.map((s) => [s.title, s.firstLine])).toEqual([
      ['Grace (ours)', 'Our own words'], ['Amazing Grace', 'Amazing grace how sweet the sound'],
    ])
    expect(titles()).toHaveLength(2)
  })

  it('finds a song by title when it has no CCLI number, whatever its case', async () => {
    const { show, file, read } = setUp()
    show.act({ type: 'add_song_from_lyrics', title: 'Something else', lyrics: 'Other' })
    show.act({ type: 'add_song_from_lyrics', title: 'DOXOLOGY', lyrics: 'Our words' })
    const { songs } = await read(file('pp.txt', PROPRESENTER_TXT))
    expect(songs.map((s) => s.match)).toEqual([{ kind: 'different', title: 'DOXOLOGY' }, { kind: 'new' }])
  })

  it('finds a song retitled in the review by its words, so importing the file again does not offer a second copy', async () => {
    const { show, file, read } = setUp()
    const path = file('pp.txt', PROPRESENTER_TXT)
    show.act(importing((await read(path)).songs.slice(0, 1).map((song) => ({ ...song, title: 'Old Hundredth' }))))
    expect((await read(path)).songs.map((s) => s.match)).toEqual([{ kind: 'different', title: 'Old Hundredth' }, { kind: 'new' }])
  })

  it('adds a song once when two files hold it, and says so', async () => {
    const { show, file, read } = setUp()
    const { songs } = await read(file('a.txt', SONGSELECT_TXT), file('b.txt', SONGSELECT_TXT), file('c.txt', SONGSELECT_TXT))
    show.act(importing(songs))
    expect(show.view().notice?.text).toBe('Added 1 song to the song library. 2 were already there.')
  })

  it('reports what it cannot import and still reads the rest', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    const { file, read, folder } = setUp()
    const big = file('big.txt', '')
    truncateSync(big, 10 * 1024 * 1024 + 1)
    const { songs, problems } = await read(
      file('old.pro', 'x'), big, file('photo.bin', 'x'), join(folder, 'gone.txt'), file('empty.txt', 'Title: Blank\n'),
      file('long.txt', `Title: Long\n${'la '.repeat(7000)}`), file('good.txt', SONGSELECT_TXT),
    )
    expect(songs.map((s) => s.title)).toEqual(['Amazing Grace'])
    expect(problems).toEqual([
      { name: 'old.pro', error: "That file type isn't supported. Export the song as a text file, or download it from SongSelect as .txt or .usr." },
      { name: 'big.txt', error: "That's too big to import. Export fewer songs at a time." },
      { name: 'photo.bin', error: "This doesn't look like a SongSelect file." },
      { name: 'gone.txt', error: "We couldn't open that file." },
      { name: 'Blank', error: 'No lyrics found.' },
      { name: 'Long', error: "That's longer than a song. Split it into more than one item." },
    ])
    expect(console.warn).toHaveBeenCalledWith('[screen-buddy] song-read failed code=ENOENT')
  })

  it.each([
    ['UTF-8', Buffer.from('Verse 1\nSeñor')],
    ['UTF-16 little endian', Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from('Verse 1\nSeñor', 'utf16le')])],
    ['UTF-16 big endian', Buffer.concat([Buffer.from([0xfe, 0xff]), Buffer.from('Verse 1\nSeñor', 'utf16le').swap16()])],
    ['Windows', Buffer.from('Verse 1\nSeñor', 'latin1')],
  ])('reads accents in a %s file', async (_name, bytes) => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    const { file, read } = setUp()
    expect((await read(file('x.txt', bytes))).songs[0]?.lyrics).toBe('Verse 1\nSeñor')
  })

  it('adds all or nothing, and refuses input that is not songs', () => {
    const { show, titles } = setUp()
    const good = { title: 'Good', lyrics: 'Words', linesPerSlide: 2 as const }
    expect(show.act({ type: 'import_songs', songs: [good, { ...good, title: 'Bad', lyrics: ' ' }] })).toEqual({ ok: false, error: 'Bad: Nothing to split yet' })
    for (const songs of [undefined, [], [null], [{ ...good, title: 1 }], [{ ...good, lyrics: 1 }], [{ ...good, linesPerSlide: 5 }],
      [{ ...good, credits: 'x' }], [{ ...good, credits: { ccli: 1 } }]]) {
      expect(show.act({ type: 'import_songs', songs })).toEqual({ ok: false, error: 'Unknown action.' })
    }
    expect(titles()).toEqual([])
  })

  it('sets a library with damaged credits aside', () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    const { folder, show } = setUp()
    show.act({ type: 'import_songs', songs: [{ title: 'Good', lyrics: 'Words', linesPerSlide: 2, credits: { ccli: '1' } }] })
    writeFileSync(join(folder, 'songs.json'), JSON.stringify(show.state().library).replace('"ccli":"1"', '"ccli":1'))
    expect(setUp(folder).titles()).toEqual([])
  })
})
