// Scripture references in notes (spec 9.4). The app finds and names references; the Bible text is in resources/bible/, and passage.ts splits it.

/** The 66 books: canonical name, then the other names and abbreviations people write. */
const BOOKS: [string, ...string[]][] = [
  ['Genesis', 'Gen', 'Gn'],
  ['Exodus', 'Exod', 'Exo', 'Ex'],
  ['Leviticus', 'Lev', 'Lv'],
  ['Numbers', 'Num', 'Nm'],
  ['Deuteronomy', 'Deut', 'Dt'],
  ['Joshua', 'Josh'],
  ['Judges', 'Judg', 'Jdg'],
  ['Ruth', 'Rth'],
  ['1 Samuel', 'Sam'],
  ['2 Samuel', 'Sam'],
  ['1 Kings', 'Kgs'],
  ['2 Kings', 'Kgs'],
  ['1 Chronicles', 'Chron', 'Chr'],
  ['2 Chronicles', 'Chron', 'Chr'],
  ['Ezra', 'Ezr'],
  ['Nehemiah', 'Neh'],
  ['Esther', 'Esth', 'Est'],
  ['Job'],
  ['Psalms', 'Psalm', 'Psa', 'Pss', 'Ps'],
  ['Proverbs', 'Prov', 'Prv'],
  ['Ecclesiastes', 'Eccles', 'Eccl', 'Ecc'],
  ['Song of Solomon', 'Song of Songs', 'Song'],
  ['Isaiah', 'Isa'],
  ['Jeremiah', 'Jer'],
  ['Lamentations', 'Lam'],
  ['Ezekiel', 'Ezek', 'Eze', 'Ezk'],
  ['Daniel', 'Dan'],
  ['Hosea', 'Hos'],
  ['Joel'],
  ['Amos'],
  ['Obadiah', 'Obad'],
  ['Jonah', 'Jon'],
  ['Micah', 'Mic'],
  ['Nahum', 'Nah'],
  ['Habakkuk', 'Hab'],
  ['Zephaniah', 'Zeph'],
  ['Haggai', 'Hag'],
  ['Zechariah', 'Zech', 'Zec'],
  ['Malachi', 'Mal'],
  ['Matthew', 'Matt', 'Mt'],
  ['Mark', 'Mk'],
  ['Luke', 'Lk'],
  ['John', 'Jn'],
  ['Acts'],
  ['Romans', 'Rom'],
  ['1 Corinthians', 'Cor'],
  ['2 Corinthians', 'Cor'],
  ['Galatians', 'Gal'],
  ['Ephesians', 'Eph'],
  ['Philippians', 'Phil', 'Php'],
  ['Colossians', 'Col'],
  ['1 Thessalonians', 'Thess', 'Thes'],
  ['2 Thessalonians', 'Thess', 'Thes'],
  ['1 Timothy', 'Tim'],
  ['2 Timothy', 'Tim'],
  ['Titus'],
  ['Philemon', 'Philem', 'Phlm', 'Phm'],
  ['Hebrews', 'Heb'],
  ['James', 'Jas'],
  ['1 Peter', 'Pet', 'Pt'],
  ['2 Peter', 'Pet', 'Pt'],
  ['1 John', 'Jn'],
  ['2 John', 'Jn'],
  ['3 John', 'Jn'],
  ['Jude'],
  ['Revelation', 'Rev'],
]

/** Also ordinary words, so a chapter alone ("Mark 4") is not a reference; they need a verse (spec 9.4). */
const NEEDS_VERSE = new Set(['job', 'mark', 'acts', 'ruth', 'numbers', 'judges', 'kings', 'amos', 'song'])
const ROMAN: Record<string, string> = { I: '1', II: '2', III: '3' }

interface Book {
  name: string
  /** Full names may stand with a chapter alone; abbreviations always need a verse. */
  full: boolean
}

/** Lower-case written name ("1 cor", "psalm") to its book. */
const NAMES = new Map<string, Book>()
for (const [name, ...others] of BOOKS) {
  const number = /^(\d) (.+)$/.exec(name)
  const base = number?.[2] ?? name
  for (const written of [base, ...others]) {
    const book = { name, full: written === base || written.length >= 5 }
    NAMES.set((number ? `${number[1]} ${written}` : written).toLowerCase(), book)
  }
}
// Names with a number in front are written "1 Cor", "1Cor" or "I Cor"; the number is read separately.
const WORDS = [...new Set([...NAMES.keys()].map((k) => k.replace(/^\d /, '')))].toSorted((a, b) => b.length - a.length)
/** Every word people write in a book name, lower case: spell check never flags them (spec 12.2). */
export const BOOK_WORDS: ReadonlySet<string> = new Set(WORDS.flatMap((name) => name.split(' ')))
const NUMBER = String.raw`(?:([123])\s?|(III|II|I)\s)?`
const VERSES = String.raw`(?::(\d{1,3})(?:\s*[-–]\s*(\d{1,3})(?::(\d{1,3}))?)?((?:\s*,\s*\d{1,3}(?:\s*[-–]\s*\d{1,3})?)*))?`
const PATTERN = new RegExp(
  String.raw`(?<![\p{L}\d])${NUMBER}(${WORDS.map((w) => w.replace(/ /g, String.raw`\s+`)).join('|')})\.?\s+(\d{1,3})${VERSES}(?![\p{L}\d]|:\d)`,
  'giu',
)

/** The canonical name of a book as a person types it ("john", "1 cor", "ii tim"), in any case; null when unknown. */
export function bookNamed(typed: string): string | null {
  const written = typed.trim().toLowerCase().replace(/\s+/g, ' ')
  const [, digit, roman, base = ''] = /^(?:([123])\s?|(iii|ii|i)\s)?(.*)$/.exec(written) ?? []
  const number = digit ?? (roman ? ROMAN[roman.toUpperCase()] : undefined)
  return NAMES.get(number ? `${number} ${base}` : base)?.name ?? null
}

export interface Reference {
  /** Canonical form: full book name, en dash in ranges ("John 3:16–18"). */
  text: string
  start: number
  end: number
}

const dash = (range: string) => range.replace(/\s*[-–]\s*/g, '–').replace(/\s*,\s*/g, ', ')

/** Every scripture reference in `text`, in order (spec 9.4, AC 63). */
export function findReferences(text: string): Reference[] {
  const found: Reference[] = []
  for (const m of text.matchAll(PATTERN)) {
    const [whole, digit, roman, word = '', chapter = '', verse, to, toVerse, list = ''] = m
    if (!/^\p{Lu}/u.test(word) || (roman && roman !== roman.toUpperCase())) continue
    const number = digit ?? (roman ? ROMAN[roman.toUpperCase()] : undefined)
    const written = word.toLowerCase().replace(/\s+/g, ' ')
    const book = NAMES.get(number ? `${number} ${written}` : written)
    if (!book) continue
    const base = book.name.replace(/^\d /, '')
    if (verse === undefined && (!book.full || NEEDS_VERSE.has(base.toLowerCase()) || NEEDS_VERSE.has(written))) continue
    const name = book.name === 'Psalms' ? 'Psalm' : book.name
    const range = to === undefined ? '' : toVerse === undefined ? `–${to}` : `–${to}:${toVerse}`
    const verses = verse === undefined ? '' : `:${verse}${range}${dash(list)}`
    found.push({ text: `${name} ${chapter}${verses}`, start: m.index, end: m.index + whole.length })
  }
  return found
}

const QUOTED = /^[-–—:,]?\s*(["“'‘])(.+)(["”'’])[.,;]?$/u

/**
 * A line that is a reference and nothing else, or a reference followed by its quoted text (spec 9.4).
 * Returns the canonical reference and the quote (without quote marks), or null.
 */
export function referenceLine(line: string): { reference: string; quote: string | null } | null {
  const ref = findReferences(line)[0]
  if (ref?.start !== 0) return null
  const rest = line.slice(ref.end).trim()
  if (!rest || /^[.:;,]$/.test(rest)) return { reference: ref.text, quote: null }
  const quote = QUOTED.exec(rest)?.[2]?.trim()
  return quote ? { reference: ref.text, quote } : null
}

/** Text wholly in quote marks, without them ("“For God so loved…”" → "For God so loved…"), or null. */
export function quotedText(text: string): string | null {
  return QUOTED.exec(text.trim())?.[2]?.trim() ?? null
}
