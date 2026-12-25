// The bundled Bible text, read from the app's own files on the first lookup, so it works offline.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { parseBible, passageOf, type Bible, type Passage } from '../shared/passage'
import { warn } from '../shared/warn'

// The same place from src/main (tests) and out/main (the app).
const FILE = join(import.meta.dirname, '../../resources/bible/bsb.txt')
let bible: Bible | null = null

/** The passage as slides, or a message for the operator. */
export function findPassage(reference: string): Passage | string {
  try {
    bible ??= parseBible(readFileSync(FILE, 'utf8'))
  } catch (error) {
    warn('bible-read', error)
    return "We couldn't open the Bible text. Reinstall Screen Buddy."
  }
  return passageOf(bible, reference)
}

/** Whether `line` is the bundled text of `reference`, or whole words of one line of it (a split slide): right as it stands, however rare its names. */
export function isBibleText(reference: string, line: string): boolean {
  const passage = findPassage(reference)
  return typeof passage !== 'string' && passage.slides.some(({ lines }) => lines.some((text) => ` ${text} `.includes(` ${line} `)))
}
