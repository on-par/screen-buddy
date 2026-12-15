// Reads a notes file (spec 9.2) into notes for the review sheet. Main process only: it only reads the bytes it is given,
// never changes or uploads them, and opens no connection (pdf.js gets the bytes, never a URL).
// The browser build: sync unzip only, no worker_threads require (which clashes with the bundled main's own require).
import { strFromU8, unzipSync } from 'fflate/browser'
import { getDocumentProxy } from 'unpdf'
import {
  checkNotesFile, MAX_NOTES_CHARS, MAX_PDF_PAGES, NOTES_MESSAGE, NOTHING_SKIPPED,
  type DocxParagraph, type NotesDoc, type Skipped,
} from '../shared/notes'
import { warn } from '../shared/warn'

export type NotesRead = { ok: true; doc: NotesDoc } | { ok: false; error: string }

const fail = (error: string): NotesRead => ({ ok: false, error })

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" }
const decode = (text: string) =>
  text.replace(/&(#x[0-9a-f]+|#\d+|\w+);/gi, (whole, name: string) => {
    if (name.startsWith('#x') || name.startsWith('#X')) return String.fromCodePoint(Number.parseInt(name.slice(2), 16))
    if (name.startsWith('#')) return String.fromCodePoint(Number(name.slice(1)))
    return ENTITIES[name] ?? whole
  })

const attr = (attrs: string, name: string) => new RegExp(`${name}="([^"]*)"`).exec(attrs)?.[1]

/** Style ids to their names ("Heading2" → "heading 2"), so localised and custom ids still map (spec 9.3 rule 1). */
function styleNames(xml: string): Map<string, string> {
  const names = new Map<string, string>()
  for (const m of xml.matchAll(/<w:style\b([^>]*)>([\s\S]*?)<\/w:style>/g)) {
    const id = attr(m[1] ?? '', 'w:styleId')
    const name = attr(/<w:name\b([^>]*)\/?>/.exec(m[2] ?? '')?.[1] ?? '', 'w:val')
    if (id && name) names.set(id, name.toLowerCase())
  }
  return names
}

function paragraphStyle(styleId: string | undefined, names: Map<string, string>, listed: boolean): DocxParagraph['style'] {
  const name = (styleId && names.get(styleId)) ?? styleId?.toLowerCase() ?? ''
  if (name === 'title') return 'title'
  const heading = /^heading\s?([1-3])$/.exec(name)?.[1]
  if (heading === '1') return 'h1'
  if (heading === '2') return 'h2'
  if (heading === '3') return 'h3'
  return listed || name.startsWith('list') ? 'list' : 'para'
}

/** Walks document.xml: paragraphs with their final text (insertions kept, deletions dropped), tables as rows. */
export function docxParagraphs(document: string, styles = ''): { paragraphs: DocxParagraph[]; images: number; tables: number } {
  const names = styleNames(styles)
  const paragraphs: DocxParagraph[] = []
  let images = 0
  let tables = 0
  let skip = 0 // inside a drawing, picture, deletion or fallback: no text from here
  let table = 0
  let cells: string[] = []
  let cell: string[] = []
  let runs: { text: string; bold: boolean }[] = []
  let run: { text: string; bold: boolean } | null = null
  let styleId: string | undefined
  let listed = false
  let inText = false
  const SKIP = new Set(['w:drawing', 'w:pict', 'w:del', 'mc:Fallback', 'w:footnoteReference', 'w:commentReference'])
  for (const m of document.matchAll(/<(\/?)([\w:]+)([^>]*?)(\/?)>|([^<]+)/g)) {
    const [, close, tag = '', attrs = '', selfClose, text] = m
    if (text !== undefined) {
      if (inText && !skip && run) run.text += decode(text)
      continue
    }
    if (SKIP.has(tag)) {
      if (!close && (tag === 'w:drawing' || tag === 'w:pict') && !skip) images++
      if (!selfClose) skip += close ? -1 : 1
      continue
    }
    if (skip) continue
    if (close) {
      if (tag === 'w:t') inText = false
      else if (tag === 'w:r' && run) {
        runs.push(run)
        run = null
      } else if (tag === 'w:p') {
        const textOf = runs.map((r) => r.text).join('')
        const bold = runs.some((r) => r.text.trim()) && runs.every((r) => r.bold || !r.text.trim())
        if (table) cell.push(textOf.trim())
        else paragraphs.push({ style: paragraphStyle(styleId, names, listed), text: textOf, bold })
        runs = []
      } else if (tag === 'w:tc' && table) {
        cells.push(cell.filter(Boolean).join(' '))
        cell = []
      } else if (tag === 'w:tr' && table) {
        const row = cells.filter(Boolean).join(' · ')
        if (row) paragraphs.push({ style: 'row', text: row, bold: false })
        cells = []
      } else if (tag === 'w:tbl') table--
      continue
    }
    switch (tag) {
      case 'w:p':
        styleId = undefined
        listed = false
        runs = []
        break
      case 'w:pStyle':
        styleId = attr(attrs, 'w:val')
        break
      case 'w:numPr':
        listed = true
        break
      case 'w:r':
        run = { text: '', bold: false }
        break
      case 'w:b':
        if (run) run.bold = !/w:val="(0|false|off)"/.test(attrs)
        break
      case 'w:t':
        inText = !selfClose
        break
      case 'w:tab':
        if (run) run.text += ' '
        break
      case 'w:br':
      case 'w:cr':
        if (run) run.text += '\n'
        break
      case 'w:tbl':
        if (!table) tables++
        table++
        break
      case 'w:tr':
        cells = []
        break
    }
  }
  return { paragraphs, images, tables }
}

const countOf = (xml: string | undefined, pattern: RegExp) => (xml ? [...xml.matchAll(pattern)].length : 0)

function readDocx(name: string, bytes: Uint8Array): NotesRead {
  let files: Record<string, Uint8Array>
  try {
    files = unzipSync(bytes, { filter: (f) => f.name.startsWith('word/') && f.name.endsWith('.xml') })
  } catch (error) {
    warn('notes-docx', error)
    return fail(NOTES_MESSAGE.cantOpen)
  }
  const text = (path: string) => (files[path] ? strFromU8(files[path]) : undefined)
  const document = text('word/document.xml')
  if (!document) return fail(NOTES_MESSAGE.cantOpen)
  const { paragraphs, images, tables } = docxParagraphs(document, text('word/styles.xml'))
  const parts = Object.keys(files).filter((f) => /^word\/(header|footer)\d*\.xml$/.test(f))
  const skipped: Skipped = {
    images,
    tables,
    comments: countOf(text('word/comments.xml'), /<w:comment\b/g),
    footnotes: countOf(text('word/footnotes.xml'), /<w:footnote\b(?![^>]*w:type="(?:separator|continuationSeparator|continuationNotice)")/g),
    headersFooters: parts.filter((f) => /<w:t[ >]/.test(text(f) ?? '')).length,
  }
  if (paragraphs.reduce((n, p) => n + p.text.length, 0) > MAX_NOTES_CHARS) return fail(NOTES_MESSAGE.tooBig)
  return { ok: true, doc: { name, source: { format: 'docx', paragraphs }, skipped } }
}

/** A PDF's text layer, line by line (spec 9.2); a gap wider than a line and a half reads as a blank line. */
async function readPdf(name: string, bytes: Uint8Array): Promise<NotesRead> {
  let pdf: Awaited<ReturnType<typeof getDocumentProxy>>
  try {
    pdf = await getDocumentProxy(bytes, { disableFontFace: true, useSystemFonts: false, verbosity: 0 })
  } catch (error) {
    warn('notes-pdf', error)
    return fail(NOTES_MESSAGE.cantOpen)
  }
  try {
    if (pdf.numPages > MAX_PDF_PAGES) return fail(NOTES_MESSAGE.tooBig)
    const pages: string[] = []
    for (let n = 1; n <= pdf.numPages; n++) {
      const content = await (await pdf.getPage(n)).getTextContent()
      const lines: string[] = []
      let line = ''
      let lineY: number | null = null
      for (const raw of content.items) {
        if (!('str' in raw)) continue
        const y = Number(raw.transform[5] ?? 0)
        const height = raw.height || 12
        if (line && lineY !== null && Math.abs(lineY - y) > 1) {
          lines.push(line)
          line = ''
        }
        if (!line && lineY !== null && Math.abs(lineY - y) > height * 1.6) lines.push('')
        line += raw.str
        lineY = y
        if (raw.hasEOL && line) {
          lines.push(line)
          line = ''
        }
      }
      lines.push(line)
      pages.push(lines.join('\n'))
    }
    const text = pages.join('\n\n')
    if (!text.trim()) return fail(NOTES_MESSAGE.noPdfText)
    if (text.length > MAX_NOTES_CHARS) return fail(NOTES_MESSAGE.tooBig)
    return { ok: true, doc: { name, source: { format: 'pdf', text }, skipped: NOTHING_SKIPPED } }
  } catch (error) {
    warn('notes-pdf', error)
    return fail(NOTES_MESSAGE.cantOpen)
  } finally {
    await pdf.loadingTask.destroy()
  }
}

/** Reads a notes file's bytes (spec 9.2, 9.6). Every refusal is one of the spec 9.6 messages. */
export async function readNotes(name: string, bytes: Uint8Array): Promise<NotesRead> {
  const format = checkNotesFile(name, bytes.byteLength)
  if (format === 'docx') return readDocx(name, bytes)
  if (format === 'pdf') return readPdf(name, bytes)
  if (format !== 'txt' && format !== 'md') return fail(format)
  const text = new TextDecoder().decode(bytes)
  if (text.length > MAX_NOTES_CHARS) return fail(NOTES_MESSAGE.tooBig)
  return { ok: true, doc: { name, source: { format, text }, skipped: NOTHING_SKIPPED } }
}
