// Song import: the text of a ProPresenter text export or a SongSelect file in, songs with labelled lyrics out. Pure.
// The lyrics go through the same split as pasted ones (lyrics.ts), so an imported song edits like any other song.
import { isLyricLabel, WRAP_AT, type LinesPerSlide } from './lyrics'
import type { SongCredits } from './model'

export const MAX_SONG_BYTES = 10 * 1024 * 1024
export const SONG_EXTENSIONS = ['txt', 'usr', 'bin']

export interface ParsedSong {
  title: string
  lyrics: string
  /** Keeps the file's own slide breaks when it has them, up to four lines a slide. */
  linesPerSlide: LinesPerSlide
  credits: SongCredits
}

/** How an imported song relates to the library: not there, there word for word, or there with differences. */
export type SongMatch = { kind: 'new' } | { kind: 'same' | 'different'; title: string }

/** A song waiting in the import review. */
export interface ImportedSong extends ParsedSong {
  file: string
  match: SongMatch
}

export interface SongFiles {
  songs: ImportedSong[]
  /** What could not be imported, and why. */
  problems: { name: string; error: string }[]
}

const TITLE = /^title:\s*(.*)$/i
const HEADER = /^(artist|authors?|writers?|copyright):\s*(.*)$/i
/** "CCLI Song # 22025", "CCLI-Liednummer: 22025"; never the church's own licence line. */
const CCLI_SONG = /^ccli(?!.*(?:licen[cs]e|lizenz))\D*(\d+)/i
const COPYRIGHT = /^(?:©|copyright\b|public domain\b|\(c\)\s*\d{4})/i
const TERMS = /^(?:for use solely|all rights reserved|note:|ccli\b)/i
const WRITTEN_BY = /^(?:words|music|lyrics|written)\b.*\bby\b:?\s*/i

const DEFAULT_LINES = 2

/** Two or more blank-line blocks under one label are that section's slides; the tallest one sets the lines per slide. */
function linesFor(lyrics: string): LinesPerSlide {
  let tallest = 0
  let breaks = false
  let labelled = false
  let blocks = 0
  let height = 0
  for (const line of lyrics.split('\n')) {
    if (isLyricLabel(line)) {
      labelled = true
      blocks = 0
      height = 0
    } else if (!line) height = 0
    else {
      if (!height && ++blocks > 1 && labelled) breaks = true
      height += line.length > WRAP_AT ? 2 : 1
      tallest = Math.max(tallest, height)
    }
  }
  if (!breaks) return DEFAULT_LINES
  return tallest >= 4 ? 4 : tallest === 3 ? 3 : tallest === 2 ? 2 : 1
}

function song(title: string, lines: string[], credits: SongCredits): ParsedSong {
  const lyrics = lines.join('\n').trim()
  const known = Object.fromEntries(Object.entries(credits).filter(([, value]) => value))
  return { title: title.trim(), lyrics, linesPerSlide: linesFor(lyrics), credits: known }
}

/** "Newton, John | Rees, John P." reads "John Newton, John P. Rees". */
const usrAuthors = (value: string) =>
  value.split('|').map((author) => author.split(',').map((part) => part.trim()).toReversed().join(' ').trim()).filter(Boolean).join(', ')

/** A SongSelect .usr file (also saved as .bin): `Fields` names the sections, `Words` holds them in the same order. */
function parseUsr(lines: string[]): ParsedSong[] {
  const starts = lines.flatMap((line, i) => (/^\[S [^\]]*\]/i.test(line) ? [i] : []))
  return starts.map((start, n) => {
    const values = new Map<string, string>()
    for (const line of lines.slice(start + 1, starts[n + 1])) {
      const at = line.indexOf('=')
      if (at > 0) values.set(line.slice(0, at).toLowerCase(), line.slice(at + 1).trim())
    }
    const value = (key: string) => values.get(key) ?? ''
    const words = value('words')
    const fields = value('fields').split('/t').map((field) => field.trim())
    // Sections end in "/n/t". Splitting on "/t" only when there is no other way keeps a lyric such as "and/then" whole.
    const bodies = words.split(words.includes('/n/t') || fields.length < 2 ? '/n/t' : '/t')
    const lyrics = bodies.flatMap((body, i) => {
      if (!body.trim()) return []
      const field = fields[i] ?? ''
      return [isLyricLabel(field) ? field : `Misc ${i + 1}`, ...body.split('/n').map((line) => line.trim()), '']
    })
    const ccli = /\d+/.exec(lines[start] ?? '')?.[0]
    return song(value('title'), lyrics, {
      authors: usrAuthors(value('author')),
      copyright: value('copyright'),
      ...(Number(ccli) ? { ccli } : {}),
    })
  })
}

/** Takes the credits off the end of a song: a SongSelect footer around its CCLI number, or a last block with a © line. */
function takeFooter(lines: string[], tagged: boolean): { lines: string[]; credits: SongCredits; songSelect: boolean } {
  const at = lines.findLastIndex((line) => CCLI_SONG.test(line))
  // A number above the words is a header: only one below them, with no section after it, starts a footer.
  // With no "Title:" line, a lone line above the number is the title, not words.
  const above = lines.slice(0, Math.max(0, at)).filter((line) => line && !HEADER.test(line)).length
  if (above > (tagged ? 0 : 1) && !lines.slice(at).some(isLyricLabel)) {
    const after = lines.slice(at + 1).filter(Boolean)
    const follows = after[0] !== undefined && !COPYRIGHT.test(after[0]) && !TERMS.test(after[0])
    // Files since 2023 name the authors just above the number, after a blank line; older ones just below it.
    const names = follows || lines[at - 2] !== '' ? '' : (lines[at - 1] ?? '')
    const notice = after.slice(follows ? 1 : 0)
    const terms = notice.findIndex((line) => TERMS.test(line))
    return {
      lines: lines.slice(0, names ? at - 1 : at),
      credits: {
        authors: (follows ? String(after[0]) : names).replaceAll(' | ', ', '),
        copyright: (terms < 0 ? notice : notice.slice(0, terms)).join(' | '),
        ccli: CCLI_SONG.exec(lines[at] ?? '')?.[1],
      },
      songSelect: true,
    }
  }
  const end = lines.findLastIndex(Boolean) + 1
  const block = lines.lastIndexOf('', end - 1) + 1
  const section = lines.findLastIndex(isLyricLabel)
  const notice = lines.findIndex((line, i) => i >= block && i > section && COPYRIGHT.test(line))
  if (notice < 0) return { lines, credits: {}, songSelect: false }
  // In a block with a section label, only the lines right above the notice can be credits: "Written in the book by grace" is a lyric.
  const words = section < block ? block : lines.findLastIndex((line, i) => i < notice && !WRITTEN_BY.test(line)) + 1
  const by = lines.findIndex((line, i) => i >= words && i < notice && WRITTEN_BY.test(line))
  return {
    lines: lines.slice(0, by < 0 ? notice : by),
    credits: {
      authors: by < 0 ? '' : lines.slice(by, notice).map((line) => line.replace(WRITTEN_BY, '')).join(', '),
      copyright: lines.slice(notice, end).join(' | '),
    },
    songSelect: false,
  }
}

/** One song's text. `tagged` is its "Title:" line, if it had one; otherwise a title line, else the file's name. */
function parseText(all: string[], fileTitle: string, tagged: string | null): ParsedSong {
  let title = tagged
  const footer = takeFooter(all, tagged !== null)
  let lines = footer.lines.slice(Math.max(0, footer.lines.findIndex(Boolean)))
  const [first = ''] = lines
  if (title === null && first && !isLyricLabel(first) && !HEADER.test(first) && !CCLI_SONG.test(first)) {
    const next = lines.slice(1).find(Boolean)
    const alone = next !== undefined && (CCLI_SONG.test(next) || (lines[1] === '' && isLyricLabel(next)))
    if (footer.songSelect || alone || first.toLowerCase() === fileTitle.toLowerCase()) {
      title = first
      lines = lines.slice(1)
    }
  }
  const credits = { ...footer.credits }
  const body = lines.findIndex((line) => {
    const header = HEADER.exec(line)
    if (header) {
      if (header[1]?.toLowerCase() === 'copyright') credits.copyright ||= header[2]
      else credits.authors ||= header[2]
    }
    const ccli = CCLI_SONG.exec(line)?.[1]
    if (ccli) credits.ccli ||= ccli
    return line !== '' && !header && !ccli
  })
  return song(title || fileTitle, body < 0 ? [] : lines.slice(body), credits)
}

/**
 * The songs in a file. SongSelect's .usr is known by its content. In plain text, each "Title:" line starts a song, as in
 * ProPresenter. Null when `name` says SongSelect but the content does not.
 */
export function parseSongs(name: string, text: string): ParsedSong[] | null {
  const lines = text.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').replace(/\t/g, ' ').split('\n').map((line) => line.trim())
  if (lines.some((line) => /^type=songselect import file$/i.test(line))) return parseUsr(lines)
  if (/\.(?:usr|bin)$/i.test(name)) return null
  const fileTitle = name.replace(/\.[^.]*$/, '')
  const starts = lines.flatMap((line, i) => (TITLE.test(line) ? [i] : []))
  const before = lines.slice(0, starts[0])
  return [
    ...(starts.length && !before.some(Boolean) ? [] : [parseText(before, fileTitle, null)]),
    ...starts.map((start, n) => parseText(lines.slice(start + 1, starts[n + 1]), fileTitle, TITLE.exec(lines[start] ?? '')?.[1] ?? '')),
  ]
}
