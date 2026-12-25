/** Lines per slide for a song item (spec 8.4). */
export type LinesPerSlide = 1 | 2 | 3 | 4

/** Pasted text longer than this is rejected (spec 8.1). */
export const MAX_LYRICS = 20_000

export interface SplitSection {
  name: string
  /** Each slide is its lines, in order. */
  slides: string[][]
}

export type SplitResult =
  | { ok: true; sections: SplitSection[]; arrangement: number[] }
  | { ok: false; error: string }

const TOO_LONG = "That's longer than a song. Split it into more than one item."
/** A line longer than this wraps on screen, so it counts as 2 lines for the budget. */
export const WRAP_AT = 50

/** Label words (lower case, spaces and hyphens removed) and their canonical names (spec 8.2). */
const WORDS: Record<string, string> = {
  verse: 'Verse',
  chorus: 'Chorus',
  prechorus: 'Pre-Chorus',
  bridge: 'Bridge',
  tag: 'Tag',
  intro: 'Intro',
  outro: 'Outro',
  interlude: 'Interlude',
  refrain: 'Refrain',
  ending: 'Ending',
  vamp: 'Vamp',
  turnaround: 'Turnaround',
  instrumental: 'Instrumental',
  misc: 'Misc',
  v: 'Verse',
  c: 'Chorus',
  pc: 'Pre-Chorus',
  b: 'Bridge',
}
const SHORT = new Set(['v', 'c', 'pc', 'b'])
const LABEL = /^([[(]?)\s*(pre[- ]?chorus|[a-z]+)\s*(\d+)?\s*([\])]?)\s*(:?)$/i

interface Label {
  word: string
  num: number | undefined
}

/** Reads a label line, or returns null for a lyric line. Short forms need a number, brackets or a colon. */
function parseLabel(line: string): Label | null {
  const m = LABEL.exec(line)
  if (!m) return null
  const [, open = '', raw = '', digits, close = '', colon = ''] = m
  if (!['', '[]', '()'].includes(open + close)) return null
  const key = raw.toLowerCase().replace(/[- ]/g, '')
  const word = WORDS[key]
  if (word === undefined) return null
  if (SHORT.has(key) && digits === undefined && open === '' && colon === '') return null
  return { word, num: digits === undefined ? undefined : Number(digits) }
}

/** A lyric section label line ("Verse 1", "[Chorus]") per spec 8.2: notes import uses it to spot a song (9.3). */
export const isLyricLabel = (line: string): boolean => parseLabel(line.trim()) !== null

/** Spec 8.1: line endings, tabs, trimmed lines (trim also drops a BOM). Words, case and punctuation stay as typed. */
function normalize(text: string): string[] {
  return text
    .replace(/\r\n?/g, '\n')
    .replace(/\t/g, ' ')
    .split('\n')
    .map((l) => l.trim())
}

/** Splits lines into stanzas at blank lines. A run of blank lines counts as one; leading and trailing ones vanish. */
function stanzas(lines: string[]): string[][] {
  const out: string[][] = [[]]
  for (const line of lines) {
    if (line === '') out.push([])
    else out.at(-1)?.push(line)
  }
  return out.filter((s) => s.length > 0)
}

/** Body text for "identical" checks: ignores case, punctuation and line breaks. */
function bodyKey(body: string[][]): string {
  return body
    .flat()
    .join(' ')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, '')
    .split(/\s+/)
    .filter((w) => w !== '')
    .join(' ')
}

const weight = (line: string): number => (line.length > WRAP_AT ? 2 : 1)
const sum = (xs: number[]): number => xs.reduce((a, b) => a + b, 0)

/**
 * Spec 8.4: one stanza into slides. L budget lines make ceil(L/N) slides with sizes spread evenly, bigger
 * first. Lines are packed greedily, in order, against those target sizes. Long lines (budget 2) can make an
 * exact target impossible; then a slide may grow past its target up to N, but only when the lines left would
 * not fit in the remaining targets. A line that fits nowhere starts a new slide, so extra slides (target N)
 * appear only when no packing could avoid them. A slide never exceeds N, except one long line alone at N=1,
 * so it never exceeds 4.
 */
function splitStanza(lines: string[], n: LinesPerSlide): string[][] {
  const total = sum(lines.map(weight))
  const count = Math.ceil(total / n)
  const targets = Array.from({ length: count }, (_, i) => Math.floor(total / count) + (i < total % count ? 1 : 0))
  const slides: string[][] = []
  let current: string[] = []
  let slide = 0
  let used = 0
  let placed = 0
  for (const line of lines) {
    const w = weight(line)
    const target = targets[slide] ?? n
    const later = sum(targets.slice(slide + 1))
    const fits = used + w <= target || (used + w <= n && total - placed > later)
    if (current.length > 0 && !fits) {
      slides.push(current)
      current = []
      used = 0
      slide++
    }
    current.push(line)
    used += w
    placed += w
  }
  slides.push(current)
  return slides
}

interface Draft {
  name: string
  key: string
  body: string[][]
}

/** "Chorus 2" belongs to the Chorus family. */
const family = (name: string): string => name.replace(/ \d+$/, '')

/** Smallest "{word} {n}" not taken yet, counting up from `from`. */
function nextName(drafts: Draft[], word: string, from: number): string {
  let n = from
  while (drafts.some((d) => d.name === `${word} ${n}`)) n++
  return `${word} ${n}`
}

/**
 * Spec 8.3 rule 4: unlabeled blocks are verses. Of the blocks that repeat, the one that appears first becomes
 * "Chorus"; any other repeated block is one verse referenced again.
 */
function unlabeled(blocks: string[][]): { drafts: Draft[]; arrangement: number[] } {
  const keys = blocks.map((b) => bodyKey([b]))
  const chorus = keys.find((k) => keys.indexOf(k) !== keys.lastIndexOf(k))
  const drafts: Draft[] = []
  const arrangement: number[] = []
  let verses = 0
  for (const block of blocks) {
    const key = bodyKey([block])
    const seen = drafts.findIndex((d) => d.key === key)
    if (seen >= 0) {
      arrangement.push(seen)
      continue
    }
    const name = key === chorus ? 'Chorus' : `Verse ${++verses}`
    arrangement.push(drafts.push({ name, key, body: [block] }) - 1)
  }
  return { drafts, arrangement }
}

/** Spec 8.3 rules 1, 2, 3 and 5: labelled text. `first` is the index of the first label line. */
function labelled(lines: string[], first: number): { drafts: Draft[]; arrangement: number[]; missing: string } {
  const drafts: Draft[] = []
  const arrangement: number[] = []
  let missing = ''
  const intro = stanzas(lines.slice(0, first))
  if (intro.length > 0) arrangement.push(drafts.push({ name: 'Verse 1', key: bodyKey(intro), body: intro }) - 1)
  const parts: { label: Label; lines: string[] }[] = []
  for (const line of lines.slice(first)) {
    const label = parseLabel(line)
    if (label) parts.push({ label, lines: [] })
    else parts.at(-1)?.lines.push(line)
  }
  for (const { label, lines: bodyLines } of parts) {
    const { word, num } = label
    let name = num !== undefined ? `${word} ${num}` : word === 'Verse' ? nextName(drafts, word, 1) : word
    const body = stanzas(bodyLines)
    const existing = drafts.findIndex((d) => d.name === name)
    if (body.length === 0) {
      if (existing >= 0) arrangement.push(existing)
      else missing ||= name
      continue
    }
    const key = bodyKey(body)
    if (existing >= 0) {
      const same = drafts.findIndex((d) => family(d.name) === word && d.key === key)
      if (same >= 0) {
        arrangement.push(same)
        continue
      }
      name = nextName(drafts, word, 2)
    }
    arrangement.push(drafts.push({ name, key, body }) - 1)
  }
  return { drafts, arrangement, missing }
}

/** Spec 8: deterministic. */
export function splitLyrics(text: string, linesPerSlide: LinesPerSlide): SplitResult {
  if (text.length > MAX_LYRICS) return { ok: false, error: TOO_LONG }
  const lines = normalize(text)
  const first = lines.findIndex((l) => parseLabel(l) !== null)
  const { drafts, arrangement, missing } =
    first < 0 ? { ...unlabeled(stanzas(lines)), missing: '' } : labelled(lines, first)
  if (drafts.length === 0) return { ok: false, error: missing ? `Add some lyrics under ${missing}` : 'Nothing to split yet' }
  const sections = drafts.map((d) => ({ name: d.name, slides: d.body.flatMap((s) => splitStanza(s, linesPerSlide)) }))
  return { ok: true, sections, arrangement }
}

/** Keep custom repeats when editing the same sections. Explicit repeats or a new structure define a new order. */
export function keepArrangement(before: { sections: { name: string }[] }, after: { sections: { name: string }[]; arrangement: unknown[] }): boolean {
  return before.sections.length === after.sections.length && after.sections.length === after.arrangement.length &&
    before.sections.every((section, index) => section.name === after.sections[index]?.name)
}
