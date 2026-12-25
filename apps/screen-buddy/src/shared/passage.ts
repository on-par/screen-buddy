// Bible passages as slides: a typed reference in, the passage split at sentence and verse ends out. Pure; main holds the text.
import { MAX_CHARS, pack, sentences } from './notes'
import { bookNamed } from './scripture'

/** The one bundled translation. Its source and licence are in resources/bible/README.md. */
export const TRANSLATION = { id: 'BSB', name: 'Berean Standard Bible' } as const

/** Psalm 119, the longest chapter, has 176 verses. */
const MAX_VERSES = 200
/** Budget lines per slide, as notes import counts them. */
const BUDGET = 3

/** Book name to its chapters, each a list of verse texts. A verse this translation leaves out is ''. */
export type Bible = Map<string, string[][]>

/** What a slide shows: the words, then the reference of the verses on it with the translation as the last line. */
export interface PassageSlide {
  lines: string[]
  reference: string
}

export interface Passage {
  title: string
  slides: PassageSlide[]
}

/** Reads lines of "Book 1:1<tab>text"; anything else (the file's heading) is not a verse. */
export function parseBible(text: string): Bible {
  const bible: Bible = new Map()
  for (const line of text.split(/\r?\n/)) {
    const [, written = '', chapter, verse, words = ''] = /^(.+) (\d+):(\d+)\t(.*)$/.exec(line) ?? []
    const book = bookNamed(written)
    if (!book) continue
    const chapters = bible.get(book) ?? []
    bible.set(book, chapters)
    const verses = (chapters[Number(chapter) - 1] ??= [])
    verses[Number(verse) - 1] = words.trim()
  }
  return bible
}

interface Place {
  chapter: number
  verse: number
}

const EXAMPLE = 'Type a reference like John 3:16-18.'
const TYPED = new RegExp(
  String.raw`^((?:[123]\s*)?[a-z][a-z ]*?)\.?\s*(\d{1,3})(?:\s*[:.]\s*(\d{1,3}))?` + // book, chapter, verse
  String.raw`(?:\s*[-–—]\s*(\d{1,3})(?:\s*[:.]\s*(\d{1,3}))?)?` + // to a verse, or to a chapter and verse
  String.raw`(?:\s+\(?([a-z]{2,5})\)?)?$`, // a translation
  'i',
)

/** "John 3:16", "John 3:16–18", "John 3:36–4:2", or "Psalm 23" for a whole chapter. */
function nameOf(book: string, from: Place, to: Place, wholeChapter = false): string {
  const start = `${book === 'Psalms' ? 'Psalm' : book} ${from.chapter}`
  if (wholeChapter) return start
  if (from.chapter !== to.chapter) return `${start}:${from.verse}–${to.chapter}:${to.verse}`
  return `${start}:${from.verse}${from.verse === to.verse ? '' : `–${to.verse}`}`
}

/** The passage a person asked for, split into slides, or a message that says how to correct the reference. */
export function passageOf(bible: Bible, typed: string): Passage | string {
  const [, written = '', first, second, third, fourth, translation] = TYPED.exec(typed.trim()) ?? []
  if (!first) return EXAMPLE
  if (translation && translation.toUpperCase() !== TRANSLATION.id) {
    return `${translation.toUpperCase()} is not available. Leave it out to use the ${TRANSLATION.name} (${TRANSLATION.id}).`
  }
  const book = bookNamed(written)
  const chapters = book ? bible.get(book) : undefined
  if (!book || !chapters) return `We don't know the book "${written}". Check the spelling.`

  // "Jude 5" and "Jude 1-5" are verses: a book with one chapter is cited without it. "Jude 1" is the whole book.
  const verseOnly = chapters.length === 1 && second === undefined && fourth === undefined && (first !== '1' || third !== undefined)
  const wholeChapters = second === undefined && fourth === undefined && !verseOnly
  const lengthOf = (chapter: number) => chapters[chapter - 1]?.length ?? 0
  const from: Place = verseOnly ? { chapter: 1, verse: Number(first) } : { chapter: Number(first), verse: Number(second ?? 1) }
  let to: Place
  if (fourth !== undefined) to = { chapter: Number(third), verse: Number(fourth) }
  else if (wholeChapters) {
    const chapter = Number(third ?? first)
    to = { chapter, verse: lengthOf(chapter) }
  } else to = { chapter: from.chapter, verse: Number(third ?? from.verse) }

  const shown = book === 'Psalms' ? 'Psalm' : book
  for (const { chapter, verse } of [from, to]) {
    if (!lengthOf(chapter)) return `${book} has ${chapters.length} ${chapters.length === 1 ? 'chapter' : 'chapters'}.`
    if (verse < 1 || verse > lengthOf(chapter)) return `${shown} ${chapter} has ${lengthOf(chapter)} verses.`
  }
  if (from.chapter > to.chapter || (from.chapter === to.chapter && from.verse > to.verse)) return 'Put the earlier verse first, like John 3:16-18.'

  const places = chapters.flatMap((verses, c) => verses.map((words, v) => ({ chapter: c + 1, verse: v + 1, words })))
    .filter(({ chapter, verse }) => (chapter > from.chapter || (chapter === from.chapter && verse >= from.verse)) &&
      (chapter < to.chapter || (chapter === to.chapter && verse <= to.verse)))
  if (places.length > MAX_VERSES) return `That is ${places.length} verses. Add up to ${MAX_VERSES} at a time.`

  const name = nameOf(book, from, to, wholeChapters && from.chapter === to.chapter)
  const pieces = places.flatMap((place) => sentences(place.words).map((text) => ({ ...place, text })))
  if (!pieces.length) return `The ${TRANSLATION.name} leaves out ${name}.`
  let used = 0
  const slides = pack(pieces.map((p) => p.text), BUDGET, MAX_CHARS).map((words): PassageSlide => {
    const start = pieces[used] ?? from
    used += words.length
    const reference = nameOf(book, start, pieces[used - 1] ?? to)
    return { lines: [...words, `${reference} (${TRANSLATION.id})`], reference }
  })
  return { title: `${name} (${TRANSLATION.id})`, slides }
}
