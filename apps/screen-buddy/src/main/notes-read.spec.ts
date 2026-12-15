import { strToU8, zipSync } from 'fflate'
import { describe, expect, it, vi } from 'vitest'
import { NOTES_MESSAGE, NOTHING_SKIPPED, noticesOf, parseNotes, type NotesDoc } from '../shared/notes'
import { docx, docxParagraph, IMAGE_RUN, pdf, SERMON, sermonDocx, sermonPdf, sermonText } from './notes.fixture'
import { readNotes, type NotesRead } from './notes-read'

const doc = (read: NotesRead): NotesDoc => {
  if (!read.ok) throw new Error(read.error)
  return read.doc
}
const slideText = (d: NotesDoc) => parseNotes(d).items.flatMap((i) => i.sections.map((s) => [s.name, ...s.slides.map((x) => x.lines.join(' / '))]))
const paragraphs = (d: NotesDoc) => (d.source.format === 'docx' ? d.source.paragraphs : [])

describe('reading notes files (spec 9.2)', () => {
  it('reads .txt and .md as text', async () => {
    expect(await readNotes('a.txt', strToU8('Hello'))).toEqual({
      ok: true, doc: { name: 'a.txt', source: { format: 'txt', text: 'Hello' }, skipped: NOTHING_SKIPPED },
    })
    expect(doc(await readNotes('a.md', strToU8('# Hi'))).source).toEqual({ format: 'md', text: '# Hi' })
  })

  it('a .docx with a title, three level-2 headings, bullets, paragraphs and one image reads as the same slides as the text, with "1 image skipped" (AC 56)', async () => {
    const read = doc(await readNotes('Sunday sermon notes.docx', sermonDocx()))
    expect(read.skipped.images).toBe(1)
    expect(slideText(read)).toEqual(slideText({ name: 'Sunday sermon notes.txt', source: { format: 'txt', text: sermonText() }, skipped: read.skipped }))
    expect(parseNotes(read).items.map((i) => i.title)).toEqual([SERMON.title])
    expect(noticesOf(parseNotes(read))).toEqual(['1 image skipped'])
  })

  it('.docx: final text of tracked changes, bold-only paragraphs, tabs and breaks, table rows joined with " · "', async () => {
    const tracked = '<w:r><w:t>Grace </w:t></w:r><w:ins><w:r><w:t>always</w:t></w:r></w:ins><w:del><w:r><w:delText>never</w:delText></w:r></w:del><w:r><w:t xml:space="preserve"> wins&amp;more</w:t></w:r>'
    const table = '<w:tbl><w:tr><w:tc><w:p><w:r><w:t>Mon</w:t></w:r></w:p></w:tc><w:tc><w:p><w:r><w:t>Pray</w:t></w:r></w:p><w:p><w:r><w:t>and read</w:t></w:r></w:p></w:tc></w:tr>' +
      '<w:tr><w:tc><w:p/></w:tc><w:tc><w:p><w:r><w:t>Rest</w:t></w:r></w:p></w:tc></w:tr></w:tbl>'
    const body = [
      docxParagraph({ runs: tracked }),
      docxParagraph({ text: 'Bold heading', bold: true }),
      docxParagraph({ runs: '<w:r><w:rPr><w:b w:val="0"/></w:rPr><w:t>Not bold</w:t></w:r>' }),
      docxParagraph({ runs: '<w:r><w:t>a</w:t><w:tab/><w:t>b</w:t><w:br/><w:t>c</w:t></w:r>' }),
      table,
      docxParagraph({ style: 'Heading3', text: 'Deep' }),
      docxParagraph({ style: 'ListParagraph', text: 'Styled list' }),
      docxParagraph({ style: 'Heading1', text: 'One' }),
      docxParagraph({ style: 'CustomStyle', text: 'Custom' }),
    ].join('')
    const read = doc(await readNotes('a.docx', docx(body)))
    expect(paragraphs(read)).toEqual([
      { style: 'para', text: 'Grace always wins&more', bold: false },
      { style: 'para', text: 'Bold heading', bold: true },
      { style: 'para', text: 'Not bold', bold: false },
      { style: 'para', text: 'a b\nc', bold: false },
      { style: 'row', text: 'Mon · Pray and read', bold: false },
      { style: 'row', text: 'Rest', bold: false },
      { style: 'h3', text: 'Deep', bold: false },
      { style: 'list', text: 'Styled list', bold: false },
      { style: 'h1', text: 'One', bold: false },
      { style: 'para', text: 'Custom', bold: false },
    ])
    expect(read.skipped.tables).toBe(1)
  })

  it('.docx: counts images, comments, footnotes and headers or footers, and reads none of their text', async () => {
    const fallback = '<w:r><mc:AlternateContent><mc:Choice><w:drawing><w:t>x</w:t></w:drawing></mc:Choice><mc:Fallback><w:pict><w:t>y</w:t></w:pict></mc:Fallback></mc:AlternateContent></w:r>'
    const body = [
      docxParagraph({ runs: `<w:r><w:t>Text</w:t></w:r>${IMAGE_RUN}${fallback}<w:r><w:footnoteReference w:id="1"/></w:r>` }),
      docxParagraph({ runs: '<w:r><w:pict/></w:r>' }),
    ].join('')
    const read = doc(await readNotes('a.docx', docx(body, {
      'word/comments.xml': '<w:comments><w:comment w:id="0"><w:p><w:r><w:t>c</w:t></w:r></w:p></w:comment><w:comment w:id="1"/></w:comments>',
      'word/footnotes.xml': '<w:footnotes><w:footnote w:type="separator" w:id="-1"/><w:footnote w:type="continuationSeparator" w:id="0"/><w:footnote w:id="1"><w:p><w:r><w:t>f</w:t></w:r></w:p></w:footnote></w:footnotes>',
      'word/header1.xml': '<w:hdr><w:p><w:r><w:t>Church</w:t></w:r></w:p></w:hdr>',
      'word/header2.xml': '<w:hdr><w:p/></w:hdr>',
      'word/footer1.xml': '<w:ftr><w:p><w:r><w:t xml:space="preserve">Page</w:t></w:r></w:p></w:ftr>',
    })))
    expect(paragraphs(read)).toEqual([{ style: 'para', text: 'Text', bold: false }, { style: 'para', text: '', bold: false }])
    expect(read.skipped).toEqual({ images: 3, comments: 2, footnotes: 1, headersFooters: 2, tables: 0 })
  })

  it('a .pdf with a text layer reads line by line, with gaps as blank lines (AC 58)', async () => {
    const read = doc(await readNotes('Sermon.pdf', sermonPdf()))
    expect(read.source.format).toBe('pdf')
    expect(slideText(read)).toEqual(slideText({ name: 'Sermon.txt', source: { format: 'txt', text: sermonText() }, skipped: read.skipped }))
    const pages = doc(await readNotes('two.pdf', pdf([['Page one.'], ['Page two.']])))
    expect(pages.source).toEqual({ format: 'pdf', text: 'Page one.\n\nPage two.' })
  })

  it('refuses a scanned PDF, one over 50 pages, and a damaged or password-protected file (AC 58, 59)', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    expect(await readNotes('scan.pdf', pdf([[], []]))).toEqual({ ok: false, error: NOTES_MESSAGE.noPdfText })
    expect(await readNotes('long.pdf', pdf(Array.from({ length: 51 }, () => ['x'])))).toEqual({ ok: false, error: NOTES_MESSAGE.tooBig })
    expect((await readNotes('fifty.pdf', pdf(Array.from({ length: 50 }, () => ['x'])))).ok).toBe(true)
    expect(await readNotes('broken.pdf', strToU8('not a pdf'))).toEqual({ ok: false, error: NOTES_MESSAGE.cantOpen })
    // An encrypted .docx is an OLE file, not a zip.
    const ole = new Uint8Array([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1, 0, 0, 0, 0])
    expect(await readNotes('locked.docx', ole)).toEqual({ ok: false, error: NOTES_MESSAGE.cantOpen })
    expect(await readNotes('empty.docx', zipSync({ 'word/other.xml': strToU8('<x/>') }))).toEqual({ ok: false, error: NOTES_MESSAGE.cantOpen })
    expect(warn.mock.calls.map((c) => String(c[0]))).toEqual([
      expect.stringMatching(/^\[screen-buddy\] notes-pdf failed code=/),
      expect.stringMatching(/^\[screen-buddy\] notes-docx failed code=/),
    ])
    warn.mockRestore()
  })

  it('refuses unsupported types, files over 10 MB and text over 100,000 characters (AC 59)', async () => {
    for (const name of ['a.doc', 'a.pages', 'a.rtf', 'a.png']) expect(await readNotes(name, strToU8('x'))).toEqual({ ok: false, error: NOTES_MESSAGE.unsupported })
    expect(await readNotes('big.txt', new Uint8Array(10 * 1024 * 1024 + 1))).toEqual({ ok: false, error: NOTES_MESSAGE.tooBig })
    expect(await readNotes('long.txt', strToU8('x'.repeat(100_001)))).toEqual({ ok: false, error: NOTES_MESSAGE.tooBig })
    expect(await readNotes('long.docx', docx(docxParagraph({ text: 'x'.repeat(100_001) })))).toEqual({ ok: false, error: NOTES_MESSAGE.tooBig })
    expect(await readNotes('long.pdf', pdf(Array.from({ length: 50 }, () => Array.from({ length: 30 }, () => 'y'.repeat(70)))))).toEqual({ ok: false, error: NOTES_MESSAGE.tooBig })
  })

  it('reads a 10-page file well inside 2 seconds (AC 68)', async () => {
    const pages = Array.from({ length: 10 }, (_, p) => Array.from({ length: 40 }, (__, l) => `Page ${p} line ${l} of the sermon notes.`))
    const started = performance.now()
    const read = doc(await readNotes('ten.pdf', pdf(pages)))
    parseNotes(read)
    expect(performance.now() - started).toBeLessThan(2000)
  })
})
