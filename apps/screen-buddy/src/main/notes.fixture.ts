// Notes files for tests: the same sermon notes as .docx, .md, .txt and .pdf (AC 56, 57), built in memory.
import { strToU8, zipSync } from 'fflate'

export const SERMON = {
  title: 'Grace',
  headings: ['1. Grace goes first', '2. Grace keeps going', '3. Grace gets the last word'] as const,
  bullets: ['It finds us', 'It frees us', 'It forms us'],
  paragraph: 'Grace is not earned. It is given before we ask. That is the whole point.',
}

const esc = (t: string) => t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

export interface DocxPart {
  style?: string
  text?: string
  bold?: boolean
  list?: boolean
  /** Raw XML for the paragraph's runs (tracked changes, drawings). */
  runs?: string
}

export const docxParagraph = ({ style, text = '', bold, list, runs }: DocxPart) =>
  `<w:p><w:pPr>${style ? `<w:pStyle w:val="${style}"/>` : ''}${list ? '<w:numPr><w:ilvl w:val="0"/><w:numId w:val="1"/></w:numPr>' : ''}<w:rPr><w:b/></w:rPr></w:pPr>` +
  (runs ?? `<w:r>${bold ? '<w:rPr><w:b/></w:rPr>' : ''}<w:t xml:space="preserve">${esc(text)}</w:t></w:r>`) +
  '</w:p>'

const STYLES = `<w:styles>${[['Title', 'Title'], ['Heading1', 'heading 1'], ['Heading2', 'heading 2'], ['Heading3', 'heading 3'], ['ListParagraph', 'List Paragraph']]
  .map(([id, name]) => `<w:style w:type="paragraph" w:styleId="${id}"><w:name w:val="${name}"/></w:style>`)
  .join('')}</w:styles>`

/** A .docx file: the body XML, plus optional comments, footnotes and header parts. */
export function docx(body: string, extra: Record<string, string> = {}): Uint8Array {
  const document = `<?xml version="1.0"?><w:document xmlns:w="w"><w:body>${body}<w:sectPr/></w:body></w:document>`
  return zipSync({
    '[Content_Types].xml': strToU8('<Types/>'),
    'word/document.xml': strToU8(document),
    'word/styles.xml': strToU8(STYLES),
    ...Object.fromEntries(Object.entries(extra).map(([k, v]) => [k, strToU8(v)])),
  })
}

export const IMAGE_RUN = '<w:r><w:drawing><wp:inline><a:graphic><w:t>not text</w:t></a:graphic></wp:inline></w:drawing></w:r>'

/** AC 56: a title, three level-2 headings, bullets, paragraphs and one image. */
export function sermonDocx(): Uint8Array {
  const body = [
    docxParagraph({ style: 'Title', text: SERMON.title }),
    ...SERMON.headings.flatMap((heading, n) => [
      docxParagraph({ style: 'Heading2', text: heading }),
      ...(n === 0 ? SERMON.bullets.map((b) => docxParagraph({ text: b, list: true })) : []),
      ...(n === 1 ? [docxParagraph({ runs: IMAGE_RUN })] : []),
      docxParagraph({ text: SERMON.paragraph }),
    ]),
  ].join('')
  return docx(body)
}

export const sermonMarkdown = (): string =>
  [
    `# ${SERMON.title}`,
    '',
    ...SERMON.headings.flatMap((heading, n) => [
      `## ${heading}`,
      '',
      ...(n === 0 ? [...SERMON.bullets.map((b) => `- ${b}`), ''] : []),
      SERMON.paragraph,
      '',
    ]),
  ].join('\n')

export const sermonText = (): string =>
  SERMON.headings
    .flatMap((heading, n) => [heading, '', ...(n === 0 ? [...SERMON.bullets.map((b) => `- ${b}`), ''] : []), SERMON.paragraph, ''])
    .join('\n')

/** A minimal PDF with a text layer: each page is its lines (an empty string leaves a gap). No pages of text: a scanned PDF. */
export function pdf(pages: string[][]): Uint8Array {
  const objects: string[] = []
  const kids = pages.map((_, i) => `${3 + i * 2} 0 R`).join(' ')
  const font = 3 + pages.length * 2
  objects.push('<< /Type /Catalog /Pages 2 0 R >>', `<< /Type /Pages /Kids [${kids}] /Count ${pages.length} >>`)
  pages.forEach((lines, i) => {
    const ops = lines
      .map((line, n) => (line ? `BT /F1 12 Tf 72 ${720 - n * 16} Td (${line.replace(/[()\\]/g, '\\$&')}) Tj ET` : ''))
      .filter(Boolean)
      .join('\n')
    objects.push(
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 ${font} 0 R >> >> /Contents ${4 + i * 2} 0 R >>`,
      `<< /Length ${ops.length} >>\nstream\n${ops}\nendstream`,
    )
  })
  objects.push('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>')
  let out = '%PDF-1.4\n'
  const offsets: number[] = []
  objects.forEach((o, i) => {
    offsets.push(out.length)
    out += `${i + 1} 0 obj\n${o}\nendobj\n`
  })
  const xref = out.length
  out += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('')}`
  out += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`
  return new TextEncoder().encode(out)
}

/** The sermon as PDF lines: headings and paragraphs with gaps between them. */
export const sermonPdf = (): Uint8Array => pdf([sermonText().split('\n')])
