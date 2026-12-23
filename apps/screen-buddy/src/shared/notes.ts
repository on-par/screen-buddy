// Notes import (spec 9): notes in, a draft of text items out. Pure and deterministic: same input and options, same draft.
// The review sheet edits the draft with the functions here; nothing reaches the service until Add (`add_notes`).
import { isLyricLabel, type LinesPerSlide } from './lyrics'
import { findReferences, quotedText, referenceLine } from './scripture'

export const MAX_NOTES_BYTES = 10 * 1024 * 1024
export const MAX_NOTES_CHARS = 100_000
export const MAX_PDF_PAGES = 50

/** Spec 9.6 messages. */
export const NOTES_MESSAGE = {
  unsupported: "That file type isn't supported. Try .docx, .pdf, .md or .txt.",
  tooBig: "That's too big to import. Try a shorter section.",
  nothing: "We couldn't find any text to turn into slides.",
  noPdfText: "This PDF has no text we can read. Scanned pages aren't supported yet.",
  cantOpen: "We couldn't open that file. If it has a password, remove it and try again.",
} as const

export type NotesFormat = 'txt' | 'md' | 'docx' | 'pdf'
const EXTENSIONS: Record<string, NotesFormat> = { txt: 'txt', text: 'txt', md: 'md', markdown: 'md', docx: 'docx', pdf: 'pdf' }

/** The file's format, or the message that refuses it (spec 9.2: type first, then the 10 MB limit). */
/** The two refusals a file gets before it is read (spec 9.6: shown as a toast). */
export type FileRefusal = (typeof NOTES_MESSAGE)['unsupported' | 'tooBig']

export function checkNotesFile(name: string, size: number): NotesFormat | FileRefusal {
  const format = EXTENSIONS[/\.([^./]+)$/.exec(name)?.[1]?.toLowerCase() ?? '']
  if (!format) return NOTES_MESSAGE.unsupported
  return size > MAX_NOTES_BYTES ? NOTES_MESSAGE.tooBig : format
}

/** One .docx paragraph as the reader found it (spec 9.2): its style, its final text, and whether all of it is bold. */
export interface DocxParagraph {
  style: 'title' | 'h1' | 'h2' | 'h3' | 'list' | 'row' | 'para'
  text: string
  bold: boolean
}

/** What a file had that does not become slide text; each kind is reported (spec 9.2, AC 64). */
export interface Skipped {
  images: number
  comments: number
  footnotes: number
  headersFooters: number
  tables: number
}
export const NOTHING_SKIPPED: Skipped = { images: 0, comments: 0, footnotes: 0, headersFooters: 0, tables: 0 }

export type NotesSource = { format: 'txt' | 'md' | 'pdf' | 'paste'; text: string } | { format: 'docx'; paragraphs: DocxParagraph[] }

/** Notes read from a file or a paste, waiting in the review sheet. */
export interface NotesDoc {
  name: string
  source: NotesSource
  skipped: Skipped
}

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null
const STYLES: unknown[] = ['title', 'h1', 'h2', 'h3', 'list', 'row', 'para'] satisfies DocxParagraph['style'][]
const TEXT_FORMATS: unknown[] = ['txt', 'md', 'pdf', 'paste']
const isParagraph = (p: unknown): p is DocxParagraph =>
  isRecord(p) && STYLES.includes(p['style']) && typeof p['text'] === 'string' && typeof p['bold'] === 'boolean'
const count = (v: unknown): number => (Number.isSafeInteger(v) && Number(v) >= 0 ? Number(v) : 0)

/**
 * The `import_notes` action's input as notes, or why not (spec 10.6: `name, text, format?`).
 * The file door also sends .docx paragraphs and skipped counts.
 */
export function notesDocOf(input: Record<string, unknown>): NotesDoc | string {
  const { name, text, format = 'txt', paragraphs, skipped } = input
  if (typeof name !== 'string') return 'Name the notes.'
  const kinds = isRecord(skipped) ? skipped : {}
  const counts: Skipped = {
    images: count(kinds['images']), comments: count(kinds['comments']), footnotes: count(kinds['footnotes']),
    headersFooters: count(kinds['headersFooters']), tables: count(kinds['tables']),
  }
  let source: NotesSource
  if (Array.isArray(paragraphs)) {
    if (!paragraphs.every(isParagraph)) return 'Those notes could not be read.'
    source = { format: 'docx', paragraphs }
  } else if (typeof text === 'string' && TEXT_FORMATS.includes(format)) {
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- checked against TEXT_FORMATS above
    source = { format: format as 'txt', text }
  } else return 'Those notes could not be read.'
  if (sourceLength(source) > MAX_NOTES_CHARS) return NOTES_MESSAGE.tooBig
  return { name: name.trim() || 'Pasted notes', source, skipped: counts }
}

const sourceLength = (source: NotesSource): number =>
  source.format === 'docx' ? source.paragraphs.reduce((n, p) => n + p.text.length, 0) : source.text.length

// ——— Options and the draft ———

export interface NotesOptions {
  titleSlides: boolean
  /** Keep speaker notes off the slides (default on). */
  notesOff: boolean
  /** Treat ALL CAPS lines as headings (default off). */
  caps: boolean
  lines: LinesPerSlide
}
export const DEFAULT_NOTES_OPTIONS: NotesOptions = { titleSlides: true, notesOff: true, caps: false, lines: 3 }

export interface DraftSlide {
  lines: string[]
  kind: 'title' | 'text' | 'quote' | 'scripture'
  /** Canonical reference of a scripture slide, shown as its caption. */
  reference?: string
  /** A scripture slide with only its reference: flagged "No verse text" until the operator types the verse. */
  noVerse?: boolean
  /** References inside the slide's sentences: highlighted, no slide of their own. */
  mentions?: string[]
}

export interface DraftSection {
  name: string
  level: 1 | 2 | 3 | null
  checked: boolean
  slides: DraftSlide[]
}

export interface DraftItem {
  title: string
  checked: boolean
  notes: string[]
  sections: DraftSection[]
}

export interface NotesDraft {
  items: DraftItem[]
  skipped: Skipped
  /** A slide was changed by hand: re-parsing asks first (spec 9.5). */
  edited: boolean
}

// ——— Blocks: each format read into the same shapes ———

type Block = { kind: 'heading'; level: 1 | 2 | 3 | null; text: string } | { kind: 'para' | 'list' | 'quote'; lines: string[] }

/** Spec 8.1 normalising: line endings, tabs, trimmed lines. Words, case and punctuation are never changed. */
const normalize = (text: string): string[] => text.replace(/\r\n?/g, '\n').replace(/\t/g, ' ').split('\n').map((l) => l.trim())

function groupsOf(lines: string[]): string[][] {
  const groups: string[][] = [[]]
  for (const line of lines) {
    if (line) groups.at(-1)?.push(line)
    else groups.push([])
  }
  return groups.filter((g) => g.length > 0)
}

const LIST = /^(?:[-*•·–]|\d{1,3}[.)])\s+(.+)$/
const MARKED_HEADING = /^(?:\d{1,3}[.)]|[IVXLC]{1,6}[.)]|Point \d{1,3}:?)\s+\S/
const isCaps = (line: string) => /\p{Lu}.*\p{Lu}/u.test(line) && !/\p{Ll}/u.test(line)
const capsHeading = (line: string, caps: boolean) => caps && isCaps(line) && line.length <= 60

/** Collects consecutive lines of one kind into blocks. */
function blockBuilder() {
  const blocks: Block[] = []
  let open: Extract<Block, { lines: string[] }> | null = null
  return {
    blocks,
    add(kind: 'para' | 'list' | 'quote', line: string) {
      if (open?.kind !== kind) {
        open = { kind, lines: [] }
        blocks.push(open)
      }
      open.lines.push(line)
    },
    heading(level: 1 | 2 | 3 | null, text: string) {
      blocks.push({ kind: 'heading', level, text })
      open = null
    },
    end() {
      open = null
    },
  }
}

/** Plain text, pasted text and PDF text (spec 9.3 headings rule 2 and 4). */
function textBlocks(text: string, caps: boolean): Block[] {
  const groups = groupsOf(normalize(text))
  const out = blockBuilder()
  groups.forEach((group, g) => {
    group.forEach((line, i) => {
      const listed = LIST.test(line)
      const inRun = listed && (LIST.test(group[i - 1] ?? '') || LIST.test(group[i + 1] ?? ''))
      const nextLength = (groups[g + 1] ?? []).join(' ').length
      const alone = group.length === 1 && line.length <= 60 && !/[.?!,;]$/.test(line) && nextLength > line.length && !isCaps(line) && !referenceLine(line)
      if (capsHeading(line, caps) || (!inRun && MARKED_HEADING.test(line) && line.length <= 80 && !line.endsWith('.')) || alone) {
        out.heading(null, line)
      } else if (listed) out.add('list', LIST.exec(line)?.[1] ?? line)
      else out.add('para', line)
    })
    out.end()
  })
  return out.blocks
}

/** Markdown inline marks: images dropped (counted), link text kept, emphasis and code marks dropped (spec 9.2). */
function inline(line: string, skip: () => void): string {
  return line
    .replace(/!\[[^\]]*\]\([^)]*\)/g, () => {
      skip()
      return ''
    })
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/(\*\*|__)(?=\S)(.+?)(?<=\S)\1/g, '$2')
    .replace(/(?<![\p{L}\d*])\*(?=\S)(.+?)(?<=\S)\*(?![\p{L}\d*])/gu, '$1')
    .replace(/(?<![\p{L}\d_])_(?=\S)(.+?)(?<=\S)_(?![\p{L}\d_])/gu, '$1')
    .replace(/`([^`]+)`/g, '$1')
    .trim()
}

function mdBlocks(text: string): { blocks: Block[]; title: string | null; images: number } {
  let lines = normalize(text)
  let title: string | null = null
  if (lines[0] === '---') {
    const end = lines.indexOf('---', 1)
    if (end > 0) {
      const found = lines.slice(1, end).find((l) => /^title:/i.test(l))
      title = found?.replace(/^title:\s*/i, '').replace(/^(["'])(.*)\1$/, '$2').trim() || null
      lines = lines.slice(end + 1)
    }
  }
  let images = 0
  const out = blockBuilder()
  let code = false
  for (const line of lines) {
    if (/^(```|~~~)/.test(line)) {
      code = !code
      out.end()
      continue
    }
    if (code) {
      if (line) out.add('para', line)
      continue
    }
    if (!line || /^(-{3,}|\*{3,}|_{3,})$/.test(line)) {
      out.end()
      continue
    }
    const heading = /^(#{1,6})\s+(.+?)(?:\s+#+)?$/.exec(line)
    const quote = /^>\s?(.*)$/.exec(line)
    const item = /^(?:[-*+]|\d{1,3}[.)])\s+(.+)$/.exec(line)
    const body = inline(quote?.[1] ?? item?.[1] ?? heading?.[2] ?? line, () => (images += 1))
    if (!body) continue
    const hashes = heading?.[1]?.length ?? 0
    if (heading) out.heading(hashes === 1 ? 1 : hashes === 2 ? 2 : 3, body)
    else out.add(quote ? 'quote' : item ? 'list' : 'para', body)
  }
  return { blocks: out.blocks, title, images }
}

const LEVEL = { title: 1, h1: 1, h2: 2, h3: 3 } as const

/** .docx paragraphs (spec 9.2, 9.3 headings rules 1 and 3). Each paragraph is its own block; list and table runs stay together. */
function docxBlocks(paragraphs: DocxParagraph[], caps: boolean): Block[] {
  const styled = paragraphs.some((p) => p.style in LEVEL)
  const out = blockBuilder()
  let last: DocxParagraph['style'] | null = null
  for (const p of paragraphs) {
    const lines = normalize(p.text).filter(Boolean)
    const text = lines.join(' ')
    if (!text) continue
    if (p.style !== last) out.end()
    last = p.style
    if (p.style === 'title' || p.style === 'h1' || p.style === 'h2' || p.style === 'h3') out.heading(LEVEL[p.style], text)
    else if (p.style === 'list' || p.style === 'row') out.add('list', text)
    else if (capsHeading(text, caps) || (!styled && p.bold && text.length <= 60)) out.heading(null, text)
    else {
      for (const line of lines) out.add('para', line)
      out.end()
    }
  }
  return out.blocks
}

// ——— Speaker notes, slides and structure ———

const NOTE = /^(?:notes?:|speaker:|\/\/)/i

/** Spec 9.3 speaker notes: a block's note lines (or a paragraph wholly in brackets) leave the slides when the option is on. */
function splitNotes(block: Block, on: boolean): { block: Block | null; notes: string[] } {
  if (!on || block.kind === 'heading' || block.kind === 'quote') return { block, notes: [] }
  if (block.kind === 'para' && block.lines[0]?.startsWith('[') && block.lines.at(-1)?.endsWith(']')) {
    return { block: null, notes: [block.lines.join(' ')] }
  }
  const lines = block.lines.filter((l) => !NOTE.test(l))
  return { block: lines.length ? { ...block, lines } : null, notes: block.lines.filter((l) => NOTE.test(l)) }
}

/** The most characters a slide of prose holds. */
export const MAX_CHARS = 140
const weight = (line: string) => (line.length > 50 ? 2 : 1)

/** A sentence over 140 characters splits at the last ; : or , before the limit, else at the last space; never inside a word. */
function splitLong(sentence: string): string[] {
  const pieces: string[] = []
  let rest = sentence
  while (rest.length > MAX_CHARS) {
    const head = rest.slice(0, MAX_CHARS)
    const mark = Math.max(head.lastIndexOf(';'), head.lastIndexOf(':'), head.lastIndexOf(','))
    const space = rest.slice(0, MAX_CHARS + 1).lastIndexOf(' ')
    const cut = mark > 0 ? mark + 1 : space
    if (cut <= 0) break
    pieces.push(rest.slice(0, cut).trim())
    rest = rest.slice(cut).trim()
  }
  return [...pieces, rest]
}

/** Text cut at sentence ends. Closing quotes and brackets, and an ellipsis at the start, stay with their sentence. */
export const sentences = (text: string): string[] =>
  (text.match(/(?:^[.!?]+)?[^.!?]+(?:(?:[.!?]+["'”’)\]]*)+|$)/g) ?? []).map((s) => s.trim()).filter(Boolean).flatMap(splitLong)

/** Packs lines into slides: at most `budget` budget lines and, for prose, `maxChars` characters (spec 9.3). */
export function pack(pieces: string[], budget: number, maxChars = Infinity): string[][] {
  const slides: string[][] = []
  let open: string[] = []
  for (const piece of pieces) {
    const used = open.reduce((n, l) => n + weight(l), 0)
    const chars = open.join(' ').length
    if (open.length && (used + weight(piece) > budget || chars + 1 + piece.length > maxChars)) {
      slides.push(open)
      open = []
    }
    open.push(piece)
  }
  return open.length ? [...slides, open] : slides
}

const withMentions = (lines: string[], kind: DraftSlide['kind']): DraftSlide => {
  const mentions = findReferences(lines.join(' ')).map((r) => r.text)
  return mentions.length ? { lines, kind, mentions } : { lines, kind }
}

const prose = (text: string, budget: number, kind: 'text' | 'quote'): DraftSlide[] =>
  pack(sentences(text), budget, MAX_CHARS).map((lines) => withMentions(lines, kind))

const scripture = (reference: string, quote: string | null, budget: number): DraftSlide[] =>
  quote
    ? pack(sentences(quote), budget, MAX_CHARS).map((lines) => ({ lines, kind: 'scripture', reference }))
    : [{ lines: [reference], kind: 'scripture', reference, noVerse: true }]

/** A paragraph's slides. A reference alone on a line (or with its quoted text) becomes a scripture slide (spec 9.4). */
function paragraphSlides(lines: string[], next: Block | undefined, budget: number): { slides: DraftSlide[]; usedNext: boolean } {
  const slides: DraftSlide[] = []
  let text: string[] = []
  const flush = () => {
    if (text.length) slides.push(...prose(text.join(' '), budget, 'text'))
    text = []
  }
  for (const [j, line] of lines.entries()) {
    const ref = referenceLine(line)
    if (!ref) {
      text.push(line)
      continue
    }
    flush()
    if (ref.quote) {
      slides.push(...scripture(ref.reference, ref.quote, budget))
      continue
    }
    const quoted = quotedText(lines.slice(j + 1).join(' '))
    if (quoted) return { slides: [...slides, ...scripture(ref.reference, quoted, budget)], usedNext: false }
    if (j === lines.length - 1 && next?.kind === 'quote') {
      return { slides: [...slides, ...scripture(ref.reference, next.lines.join(' '), budget)], usedNext: true }
    }
    slides.push(...scripture(ref.reference, null, budget))
  }
  flush()
  return { slides, usedNext: false }
}

function sectionSlides(name: string, heading: boolean, blocks: Block[], options: NotesOptions): DraftSlide[] {
  const budget = Math.min(4, options.lines)
  const slides: DraftSlide[] = heading && options.titleSlides ? [{ lines: [name], kind: 'title' }] : []
  for (let i = 0; i < blocks.length; i++) {
    const block = blocks[i]
    if (block?.kind === 'para') {
      const { slides: made, usedNext } = paragraphSlides(block.lines, blocks[i + 1], budget)
      slides.push(...made)
      if (usedNext) i++
    } else if (block?.kind === 'list') slides.push(...pack(block.lines, budget).map((lines) => withMentions(lines, 'text')))
    else if (block?.kind === 'quote') slides.push(...prose(block.lines.join(' '), budget, 'quote'))
  }
  return slides
}

/** The item title when there are no level-1 headings: the YAML title, the file name without its extension, or "Pasted notes". */
const titleOf = (doc: NotesDoc, yaml: string | null) =>
  yaml ?? (doc.source.format === 'paste' ? 'Pasted notes' : doc.name.replace(/\.[^.]+$/, '') || 'Notes')

/** Spec 9.3: parses notes into a draft of text items. */
export function parseNotes(doc: NotesDoc, options: NotesOptions = DEFAULT_NOTES_OPTIONS): NotesDraft {
  const { source } = doc
  const md = source.format === 'md' ? mdBlocks(source.text) : null
  const read = md?.blocks ?? (source.format === 'docx' ? docxBlocks(source.paragraphs, options.caps) : textBlocks(source.text, options.caps))
  const levels = read.some((b) => b.kind === 'heading' && b.level !== null)
  type Raw = { title: string; notes: string[]; sections: { name: string; level: DraftSection['level']; heading: boolean; blocks: Block[] }[] }
  let item: Raw = { title: titleOf(doc, md?.title ?? null), notes: [], sections: [] }
  const items: Raw[] = [item]
  for (const found of read) {
    const { block, notes } = splitNotes(found, options.notesOff)
    if (block?.kind === 'heading' && levels && block.level === 1) {
      item = { title: block.text, notes: [], sections: [] }
      items.push(item)
    } else if (block?.kind === 'heading') {
      item.sections.push({ name: block.text, level: block.level, heading: true, blocks: [] })
    } else if (block) {
      if (!item.sections.length) item.sections.push({ name: item.title, level: null, heading: false, blocks: [] })
      item.sections.at(-1)?.blocks.push(block)
    }
    item.notes.push(...notes)
  }
  return {
    edited: false,
    skipped: { ...doc.skipped, images: doc.skipped.images + (md?.images ?? 0) },
    items: items.flatMap((raw) => {
      const sections = raw.sections.flatMap((s) => {
        const slides = sectionSlides(s.name, s.heading, s.blocks, options)
        return slides.length ? [{ name: s.name, level: s.level, checked: true, slides }] : []
      })
      return sections.length ? [{ title: raw.title, checked: true, notes: raw.notes, sections }] : []
    }),
  }
}

/** The text as written, for "Import as a song instead" (spec 9.3). */
export const notesText = (doc: NotesDoc): string =>
  doc.source.format === 'docx' ? doc.source.paragraphs.map((p) => p.text).join('\n') : doc.source.text

/** Two or more lyric section labels: the review offers "Import as a song instead" (spec 9.3, AC 67). */
export const looksLikeSong = (doc: NotesDoc): boolean => normalize(notesText(doc)).filter(isLyricLabel).length >= 2

// ——— Counts and notices ———

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`
const allSlides = (draft: NotesDraft) => draft.items.flatMap((i) => i.sections.flatMap((s) => s.slides))

/** Scripture references in the draft and how many still need verse text (spec 9.4). */
export function scriptureCounts(draft: NotesDraft): { found: number; noVerse: number } {
  const slides = allSlides(draft)
  return {
    found: slides.reduce((n, s) => n + (s.reference ? 1 : 0) + (s.mentions?.length ?? 0), 0),
    noVerse: slides.filter((s) => s.noVerse).length,
  }
}

/** The notice strip (spec 9.5, AC 64): true counts of what was found, skipped or kept out. */
export function noticesOf(draft: NotesDraft): string[] {
  const { found, noVerse } = scriptureCounts(draft)
  const notes = draft.items.reduce((n, i) => n + i.notes.length, 0)
  const { images, comments, footnotes, headersFooters, tables } = draft.skipped
  return [
    found ? `${plural(found, 'scripture reference')} found${noVerse ? `, ${noVerse} ${noVerse === 1 ? 'needs' : 'need'} verse text` : ''}` : '',
    images ? `${plural(images, 'image')} skipped` : '',
    comments ? `${plural(comments, 'comment')} skipped` : '',
    footnotes ? `${plural(footnotes, 'footnote')} skipped` : '',
    headersFooters ? `${plural(headersFooters, 'header or footer', 'headers and footers')} skipped` : '',
    tables ? `${plural(tables, 'table')} flattened` : '',
    notes ? `${plural(notes, 'speaker note')} kept out` : '',
  ].filter(Boolean)
}

/** What Add would add: checked items and sections only (spec 9.5). */
export function chosen(draft: NotesDraft): DraftItem[] {
  return draft.items.flatMap((item) => {
    if (!item.checked) return []
    const sections = item.sections.filter((s) => s.checked && s.slides.length)
    return sections.length ? [{ ...item, sections }] : []
  })
}

/** "9 slides in 3 sections" for the summary card. */
export function summaryOf(draft: NotesDraft): { slides: number; text: string } {
  const sections = chosen(draft).flatMap((i) => i.sections)
  const slides = sections.reduce((n, s) => n + s.slides.length, 0)
  return { slides, text: `${plural(slides, 'slide')} in ${plural(sections.length, 'section')}` }
}

/** The `add_notes` input: each chosen item with its slides' screen lines (a scripture caption is the last line). */
export function addInput(draft: NotesDraft): NotesItemInput[] {
  return chosen(draft).map((item) => ({
    title: item.title,
    notes: item.notes,
    sections: item.sections.map((s) => ({
      name: s.name,
      slides: s.slides.map((slide) =>
        slide.reference
          ? { lines: slide.noVerse ? slide.lines : [...slide.lines, slide.reference], reference: slide.reference }
          : { lines: slide.lines },
      ),
    })),
  }))
}

export interface NotesItemInput {
  title: string
  notes: string[]
  sections: { name: string; slides: { lines: string[]; reference?: string }[] }[]
}

// ——— Draft edits (spec 9.5, AC 65): they change only the draft ———

export interface SlideAt {
  item: number
  section: number
  slide: number
}

type SectionChange = (slides: DraftSlide[]) => DraftSlide[]

function changeSections(draft: NotesDraft, item: number, change: (sections: DraftSection[]) => DraftSection[] | null): NotesDraft {
  const target = draft.items[item]
  const sections = target ? change(target.sections) : null
  if (!target || !sections) return draft
  return { ...draft, edited: true, items: draft.items.map((it, n) => (n === item ? { ...it, sections } : it)) }
}

const changeSlides = (draft: NotesDraft, at: SlideAt, change: SectionChange): NotesDraft =>
  changeSections(draft, at.item, (sections) =>
    sections[at.section]?.slides[at.slide] ? sections.map((s, n) => (n === at.section ? { ...s, slides: change(s.slides) } : s)) : null,
  )

/** Replaces a slide's text. A no-verse slide given other text is no longer flagged. */
export function editSlide(draft: NotesDraft, at: SlideAt, lines: string[]): NotesDraft {
  const clean = lines.map((l) => l.trim()).filter(Boolean)
  if (!clean.length) return draft
  return changeSlides(draft, at, (slides) =>
    slides.map((s, n) => {
      if (n !== at.slide) return s
      const noVerse = s.noVerse && clean.join('\n') === s.reference
      const { noVerse: _, mentions: __, ...rest } = s
      return noVerse ? { ...rest, lines: clean, noVerse } : { ...rest, lines: clean }
    }),
  )
}

/** Split here: the slide's lines become two slides, the first half first. */
export function splitSlide(draft: NotesDraft, at: SlideAt): NotesDraft {
  const slide = draft.items[at.item]?.sections[at.section]?.slides[at.slide]
  if (!slide || slide.lines.length < 2) return draft
  const half = Math.ceil(slide.lines.length / 2)
  return changeSlides(draft, at, (slides) =>
    slides.flatMap((s, n) => (n === at.slide ? [{ ...s, lines: s.lines.slice(0, half) }, { ...s, lines: s.lines.slice(half) }] : [s])),
  )
}

/** Merge with next: the next slide's lines join this one (in the same section only). */
export function mergeNext(draft: NotesDraft, at: SlideAt): NotesDraft {
  const next = draft.items[at.item]?.sections[at.section]?.slides[at.slide + 1]
  if (!next) return draft
  return changeSlides(draft, at, (slides) =>
    slides.flatMap((s, n) => (n === at.slide ? [{ ...s, lines: [...s.lines, ...next.lines] }] : n === at.slide + 1 ? [] : [s])),
  )
}

export const deleteSlide = (draft: NotesDraft, at: SlideAt): NotesDraft =>
  changeSlides(draft, at, (slides) => slides.filter((_, n) => n !== at.slide))

/** Moves a slide one place earlier or later; past a section's edge it moves into the next section of the same item. */
export function moveSlide(draft: NotesDraft, at: SlideAt, by: -1 | 1): NotesDraft {
  return changeSections(draft, at.item, (sections) => {
    const from = sections[at.section]
    const slide = from?.slides[at.slide]
    if (!from || !slide) return null
    const to = at.slide + by
    if (to >= 0 && to < from.slides.length) {
      const slides = from.slides.filter((_, n) => n !== at.slide)
      slides.splice(to, 0, slide)
      return sections.map((s, n) => (n === at.section ? { ...s, slides } : s))
    }
    const into = at.section + by
    if (!sections[into]) return null
    return sections.map((s, n) => {
      if (n === at.section) return { ...s, slides: s.slides.filter((_, k) => k !== at.slide) }
      if (n === into) return { ...s, slides: by === 1 ? [slide, ...s.slides] : [...s.slides, slide] }
      return s
    })
  })
}

/** Checks or unchecks an item, or one of its sections (not an edit: re-parsing does not ask). */
export function toggle(draft: NotesDraft, item: number, section?: number): NotesDraft {
  return {
    ...draft,
    items: draft.items.map((it, n) => {
      if (n !== item) return it
      if (section === undefined) return { ...it, checked: !it.checked }
      return { ...it, sections: it.sections.map((s, k) => (k === section ? { ...s, checked: !s.checked } : s)) }
    }),
  }
}
