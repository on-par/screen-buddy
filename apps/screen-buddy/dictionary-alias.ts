import { createRequire } from 'node:module'
import { dirname } from 'node:path'

const { resolve } = createRequire(import.meta.url)

/** The dictionary packages export only a loader, not their files, so the build and the tests find their folders this way. */
export const dictionaryAlias = {
  '#dictionary-en': dirname(resolve('dictionary-en')),
  '#dictionary-en-gb': dirname(resolve('dictionary-en-gb')),
}
