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
  if (!isRecord(data)) return DEFAULTS
  const { enabled, language, churchWords, words } = data
  return {
    enabled: enabled !== false,
    language: isSpellingLanguage(language) ? language : null,
    churchWords: churchWords !== false,
    words: Array.isArray(words) ? words.filter((w): w is string => typeof w === 'string' && personalWord(w) === w) : [],
  }
}

export function spellingFile(folder: string): SpellingStore {
  const path = join(folder, 'spelling.json')
  return {
    load() {
      if (!existsSync(path)) return DEFAULTS
      try {
        return parse(JSON.parse(readFileSync(path, 'utf8')))
      } catch (error) {
        warn('spelling-read', error)
        if (!(error instanceof SyntaxError)) return DEFAULTS
      }
      try {
        renameSync(path, path + '.bad')
      } catch (error) {
        warn('spelling-set-aside', error)
      }
      return DEFAULTS
    },
    save(settings) {
      try {
        writeAtomic(path, JSON.stringify(settings, null, 2))
      } catch (error) {
        warn('spelling-write', error)
      }
    },
  }
}
