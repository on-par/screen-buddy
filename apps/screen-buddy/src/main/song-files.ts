// Reads the song files the operator picked, for the import review. It only reads: the library changes in `import_songs`.
import { readFile, stat } from 'node:fs/promises'
import { basename } from 'node:path'
import { splitLyrics } from '../shared/lyrics'
import type { SongItem } from '../shared/model'
import { MAX_SONG_BYTES, parseSongs, SONG_EXTENSIONS, type SongFiles } from '../shared/song-import'
import { warn } from '../shared/warn'
import { matchSong } from './songs'

/** UTF-16 when marked, else UTF-8, else the Windows encoding older SongSelect files use. */
function decode(bytes: Uint8Array): string {
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return new TextDecoder('utf-16le').decode(bytes)
  if (bytes[0] === 0xfe && bytes[1] === 0xff) return new TextDecoder('utf-16be').decode(bytes)
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes)
  } catch (error) {
    warn('song-decode', error)
    return new TextDecoder('windows-1252').decode(bytes)
  }
}

export async function readSongFiles(paths: string[], library: SongItem[]): Promise<SongFiles> {
  const result: SongFiles = { songs: [], problems: [] }
  for (const path of paths) {
    const file = basename(path)
    const refuse = (error: string, name = file) => result.problems.push({ name, error })
    if (!SONG_EXTENSIONS.some((extension) => file.toLowerCase().endsWith('.' + extension))) {
      refuse("That file type isn't supported. Export the song as a text file, or download it from SongSelect as .txt or .usr.")
      continue
    }
    try {
      if ((await stat(path)).size > MAX_SONG_BYTES) {
        refuse("That's too big to import. Export fewer songs at a time.")
        continue
      }
      const songs = parseSongs(file, decode(await readFile(path)))
      if (!songs?.length) {
        refuse("This doesn't look like a SongSelect file.")
        continue
      }
      for (const song of songs) {
        const split = splitLyrics(song.lyrics, song.linesPerSlide)
        if (split.ok) result.songs.push({ ...song, file, match: matchSong(library, song) })
        else refuse(song.lyrics ? split.error : 'No lyrics found.', song.title || file)
      }
    } catch (error) {
      warn('song-read', error)
      refuse("We couldn't open that file.")
    }
  }
  return result
}
