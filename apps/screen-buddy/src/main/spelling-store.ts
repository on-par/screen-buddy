// spelling.json in the app's data folder: the spelling settings and the personal dictionary (spec 12.3, 16 SpellSettings).
// Its own file, so a damaged one is set aside without losing anything else, and nothing else can overwrite the words.
import { existsSync, readFileSync, renameSync } from 'node:fs'
import { join } from 'node:path'
import { isSpellingLanguage, personalWord } from '../shared/spelling'
import { warn } from '../shared/warn'
import { writeAtomic } from './saved'
import type { SavedSpelling, SpellingStore } from './spelling'

const DEFAULTS: SavedSpelling = { enabled: true, language: null, churchWords: true, words: [] }

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null

/** Each setting that checks out, and the default for each that does not. */
function parse(data: unknown): SavedSpelling {
  const { enabled, language, churchWords, words }: Record<string, unknown> = isRecord(data) ? data : {}
  const kept = Array.isArray(words) ? words.filter((w): w is string => typeof w === 'string' && personalWord(w) === w) : []
  if (typeof enabled !== 'boolean' || typeof churchWords !== 'boolean' || (language !== null && !isSpellingLanguage(language)) ||
      !Array.isArray(words) || kept.length !== words.length) {
    console.warn('[screen-buddy] spelling-read failed code=BAD_SETTINGS')
  }
  return {
    enabled: enabled !== false,
    language: isSpellingLanguage(language) ? language : null,
    churchWords: churchWords !== false,
    words: kept,
  }
}

export function spellingFile(folder: string): SpellingStore {
  const path = join(folder, 'spelling.json')
  // A file that is there but can't be read or set aside still holds the operator's words: it is never written over.
  let keep = false
  return {
    load() {
      if (!existsSync(path)) return DEFAULTS
      try {
        return parse(JSON.parse(readFileSync(path, 'utf8')))
      } catch (error) {
        warn('spelling-read', error)
        if (!(error instanceof SyntaxError)) {
          keep = true
          return DEFAULTS
        }
      }
      try {
        renameSync(path, path + '.bad')
      } catch (error) {
        warn('spelling-set-aside', error)
        keep = true
      }
      return DEFAULTS
    },
    save(settings) {
      if (keep) {
        console.warn('[screen-buddy] spelling-write failed code=UNREADABLE_FILE')
        return
      }
      try {
        writeAtomic(path, JSON.stringify(settings, null, 2))
      } catch (error) {
        warn('spelling-write', error)
      }
    },
  }
}
