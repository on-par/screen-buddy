// The bundled Hunspell dictionaries (spec 1.1 Q-R), as text inside out/ so the packaged app has them without a network.
// Each package exports only a loader that reads its own folder, so its folder is an alias (dictionary-alias.ts). Loaded on first use.
import type { SpellingLanguage } from '../shared/spelling'

export interface Dictionary {
  aff: string
  dic: string
}

export type LoadDictionary = (language: SpellingLanguage) => Promise<Dictionary>

export const bundledDictionary: LoadDictionary = async (language) => {
  const [aff, dic] = await (language === 'en-GB'
    ? Promise.all([
        import('#dictionary-en-gb/index.aff?raw'),
        import('#dictionary-en-gb/index.dic?raw'),
      ])
    : Promise.all([
        import('#dictionary-en/index.aff?raw'),
        import('#dictionary-en/index.dic?raw'),
      ]))
  return { aff: aff.default, dic: dic.default }
}
