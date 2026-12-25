// Spell check (spec 12): which words of a text are checked, and the settings the control window shows. The dictionaries
// live in main (src/main/spelling.ts), so live underlines and Check service always agree.
import { isLyricLabel } from './lyrics'

/** The bundled languages (spec 12.2), the only ones Settings lists. */
export const SPELLING_LANGUAGES = { 'en-US': 'English (US)', 'en-GB': 'English (UK)' } as const
export type SpellingLanguage = keyof typeof SPELLING_LANGUAGES
export const isSpellingLanguage = (value: unknown): value is SpellingLanguage =>
  typeof value === 'string' && Object.hasOwn(SPELLING_LANGUAGES, value)

/** Suggestions a misspelled word gets at most (spec 12.2). */
export const MAX_SUGGESTIONS = 5

export interface SpellingSettings {
  /** Check spelling as I type: the underlines. Check service checks spelling either way. */
  enabled: boolean
  language: SpellingLanguage
  churchWords: boolean
  /** The personal dictionary, in alphabetical order. */
  words: string[]
}

export interface SpellingView extends SpellingSettings {
  /** The language's name when its dictionary can't load: nothing is checked then. */
  unavailable: string | null
}

/** One word of a text, at UTF-16 offsets. */
export interface Word {
  text: string
  start: number
  end: number
}

// Web addresses, e-mail addresses, @names and #tags are not words.
const NOT_WORDS = /\S+@\S+|(?:https?:\/\/|www\.)\S+|(?<![\p{L}\d])[@#][\p{L}\d_]+|\b[\w-]+(?:\.[\w-]+)*\.(?:com|org|net|edu|gov|church|tv|io|app|info|co|uk|ca|au|nz)\b(?:\/\S*)?/giu
// A word keeps its apostrophes and hyphens ("wouldn't", "Pre-Chorus"); quote marks around it stay outside.
const WORD = /[\p{L}\p{M}\p{N}]+(?:['’-][\p{L}\p{M}\p{N}]+)*/gu
const ACRONYM = /^\p{Lu}{2,4}$/u
/** No word, or run of words joined by dashes, is this long. Looking for addresses takes time that grows with the square of a run's length. */
const LONG_RUN = /\S{201,}/gu
const LATIN = /^[\p{Script=Latin}\p{M}'’-]+$/u

const blank = (match: string) => ' '.repeat(match.length)

/**
 * The words of `text` to check (spec 12.2, 12.4). Left out: section label lines, addresses, anything with a digit,
 * 2 to 4 capitals, single letters, runs of over 200 characters without a space, and words in scripts the bundled dictionaries do not cover.
 */
export function wordsToCheck(text: string): Word[] {
  const found: Word[] = []
  let offset = 0
  for (const line of text.split('\n')) {
    if (!isLyricLabel(line)) {
      const plain = line.replace(LONG_RUN, blank).replace(NOT_WORDS, blank)
      for (const match of plain.matchAll(WORD)) {
        const [word] = match
        if (word.length < 2 || ACRONYM.test(word) || !LATIN.test(word)) continue
        found.push({ text: word, start: offset + match.index, end: offset + match.index + word.length })
      }
    }
    offset += line.length + 1
  }
  return found
}

/** How two spellings of a word are compared: curly apostrophes and capitals do not matter. */
export const wordKey = (word: string): string => word.replace(/’/g, "'").toLowerCase()

/** A word for the personal dictionary, trimmed, or null when it is not one word. */
export function personalWord(input: string): string | null {
  const word = input.trim()
  return word.length <= 60 && /^\p{L}[\p{L}\p{M}'’-]*$/u.test(word) ? word : null
}
