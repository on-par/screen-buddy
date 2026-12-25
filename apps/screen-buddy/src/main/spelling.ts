// The one spelling engine (spec 12): nspell with a bundled Hunspell dictionary, used by the live underlines, the word
// menu and Check service, so they never disagree. Local only: nothing here can reach a network.
import nspell from 'nspell'
import { BOOK_WORDS } from '../shared/scripture'
import {
  MAX_SUGGESTIONS, personalWord, SPELLING_LANGUAGES, wordKey, wordsToCheck,
  type SpellingLanguage, type SpellingSettings, type SpellingView, type Word,
} from '../shared/spelling'
import { warn } from '../shared/warn'
import { BIBLE_NAMES, CHURCH_WORDS, HYMN_WORDS, LYRIC_WORDS } from './church-words'
import type { Dictionary, LoadDictionary } from './dictionaries'

interface Checker {
  correct(word: string): boolean
  suggest(word: string): string[]
}

/** Splits off a possessive: "Boaz's" is "Boaz" and "'s". */
const possessive = (word: string): [string, string] => (/^.{2,}'s$/i.test(word) ? [word.slice(0, -2), word.slice(-2)] : [word, ''])

const plain = (word: string) => word.replace(/’/g, "'")

/** Longer than any word: looking for near matches takes time that grows with the square of the length. */
const LONGEST = 40
const lyricWords = new Set(LYRIC_WORDS)
const letters = (word: string) => Array.from(word.toLowerCase()).toSorted().join('')

/** Best first: everyday lyric words, then the same letters in another order ("thier"), then as the dictionary has them. */
function ranked(word: string, found: string[]): string[] {
  const own = letters(word)
  const rank = (s: string) => (lyricWords.has(s.toLowerCase()) ? 0 : 2) + (letters(s) === own ? 0 : 1)
  return found.toSorted((a, b) => rank(a) - rank(b))
}

/** A dictionary plus the words it should also know. `extra` words are offered as suggestions too. */
function checker({ aff, dic }: Dictionary, extra: Iterable<string>): Checker {
  const speller = nspell(aff, dic)
  const known = new Set<string>()
  for (const word of extra) {
    known.add(wordKey(word))
    if (!speller.correct(word)) speller.add(word)
  }
  const whole = (word: string) => known.has(wordKey(word)) || speller.correct(word)
  const single = (word: string) => whole(word) || whole(possessive(word)[0])
  // Asked once per word: a word with no near match can take the dictionary a while.
  const asked = new Map<string, string[]>()
  const near = (word: string): string[] => {
    const cached = asked.get(word)
    if (cached) return cached
    const [base, ending] = possessive(word)
    const found = word.length > LONGEST ? [] : [...new Set([
      ...ranked(word, speller.suggest(word)), ...(ending ? ranked(base, speller.suggest(base)).map((s) => s + ending) : []),
    ])]
    asked.set(word, found)
    return found
  }
  /** A piece of a hyphenated word: "Pre-Chorus" is right although "pre" is no word by itself. */
  const piece = (part: string) => part.length < 2 || part.toLowerCase() === 'pre' || single(part)
  const correct = (word: string) => {
    const text = plain(word)
    return single(text) || (text.includes('-') && text.split('-').every(piece))
  }
  return {
    correct,
    suggest(word) {
      const text = plain(word)
      let found = near(text)
      if (!found.length && text.includes('-')) {
        // One wrong part of a hyphenated word: offer the word with that part put right.
        const parts = text.split('-')
        const wrong = parts.findIndex((part) => !piece(part))
        found = near(parts[wrong] ?? '').map((s) => parts.with(wrong, s).join('-'))
      }
      const curly = word.includes('’')
      return found.slice(0, MAX_SUGGESTIONS).map((s) => (curly ? s.replace(/'/g, '’') : s))
    },
  }
}

/** What is kept on this Mac. No language means the system's. */
export interface SavedSpelling extends Omit<SpellingSettings, 'language'> {
  language: SpellingLanguage | null
}

export interface SpellingStore {
  load(): SavedSpelling
  save(settings: SavedSpelling): void
}

/** The open service, as far as spelling needs it: a new `documentId` means another service. */
export interface SpellingService {
  documentId: number
  ignoredWords: readonly string[]
}

export interface Spelling {
  view(): SpellingView
  /** The misspelled words of `text`; none while the language is unavailable. */
  misspellings(text: string): Promise<Word[]>
  /** Up to 5 replacements, best first. */
  suggest(word: string): Promise<string[]>
  set(change: Partial<Omit<SpellingSettings, 'words'>>): void
  /** Adds to the personal dictionary: every service on this Mac. False when it is not one word. */
  add(input: string): boolean
  remove(word: string): void
  /** Quiet until the service closes. */
  ignore(word: string): void
  onChange(listener: () => void): () => void
}

/** English UK where people write it, else English US: only bundled languages can be used (spec 12.2). */
export const languageFor = (locale: string): SpellingLanguage =>
  /^en[-_](GB|UK|IE|AU|NZ|ZA|IN)\b/i.test(locale) ? 'en-GB' : 'en-US'

export function runSpelling(load: LoadDictionary, store: SpellingStore, locale: string, service: () => SpellingService): Spelling {
  let saved = store.load()
  let unavailable: string | null = null
  let ignored = { documentId: service().documentId, words: new Set<string>() }
  const listeners = new Set<() => void>()
  const dictionaries = new Map<SpellingLanguage, Promise<Dictionary>>()
  const language = () => saved.language ?? languageFor(locale)

  const build = async (): Promise<Checker | null> => {
    const wanted = language()
    try {
      const loading = dictionaries.get(wanted) ?? load(wanted)
      dictionaries.set(wanted, loading)
      const made = checker(await loading, [
        ...BOOK_WORDS, ...HYMN_WORDS, ...BIBLE_NAMES, ...(saved.churchWords ? CHURCH_WORDS : []), ...saved.words,
      ])
      if (wanted === language()) unavailable = null
      return made
    } catch (error) {
      warn(`dictionary ${wanted}`, error)
      dictionaries.delete(wanted) // choosing the language again tries again
      if (wanted === language()) unavailable = SPELLING_LANGUAGES[wanted]
      return null
    }
  }
  let current = build()
  const changed = () => {
    for (const listener of listeners) listener()
  }
  /** Listeners hear about a change once the new checker is ready, so what they ask next is already right. */
  const rebuild = () => {
    const next = build()
    current = next
    void next.then(() => {
      if (current === next) changed()
    })
  }
  void current.then(changed)

  const quiet = (): Set<string> => {
    const { documentId, ignoredWords } = service()
    if (documentId !== ignored.documentId) ignored = { documentId, words: new Set() }
    return new Set([...ignored.words, ...ignoredWords.map(wordKey)])
  }
  const save = (next: SavedSpelling) => {
    saved = next
    store.save(next)
    rebuild()
  }

  return {
    view: () => ({ ...saved, language: language(), unavailable }),
    async misspellings(text) {
      const check = await current
      if (!check) return []
      const skip = quiet()
      return wordsToCheck(text).filter((word) => !skip.has(wordKey(word.text)) && !check.correct(word.text))
    },
    suggest: async (word) => (await current)?.suggest(word) ?? [],
    set: (change) => save({ ...saved, ...change }),
    add(input) {
      const word = personalWord(input)
      if (!word) return false
      if (!saved.words.some((w) => wordKey(w) === wordKey(word))) {
        save({ ...saved, words: [...saved.words, word].toSorted((a, b) => a.localeCompare(b)) })
      }
      return true
    },
    remove(word) {
      save({ ...saved, words: saved.words.filter((w) => w !== word) })
    },
    ignore(word) {
      quiet() // starts a new list when another service has opened
      ignored.words.add(wordKey(word))
      changed()
    },
    onChange(listener) {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
  }
}
