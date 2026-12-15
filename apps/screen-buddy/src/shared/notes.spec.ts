import { describe, expect, it } from 'vitest'
import { SERMON, sermonMarkdown, sermonText } from '../main/notes.fixture'
import {
  addInput, checkNotesFile, DEFAULT_NOTES_OPTIONS, deleteSlide, editSlide, looksLikeSong, mergeNext, moveSlide, noticesOf,
  notesDocOf, NOTES_MESSAGE, NOTHING_SKIPPED, parseNotes, scriptureCounts, splitSlide, summaryOf, toggle,
  type DocxParagraph, type NotesDoc, type NotesDraft, type NotesOptions,
} from './notes'

const text = (t: string, name = 'notes.txt', format: 'txt' | 'md' | 'paste' | 'pdf' = 'txt'): NotesDoc => ({
  name, source: { format, text: t }, skipped: NOTHING_SKIPPED,
})
const docxDoc = (paragraphs: Partial<DocxParagraph>[], name = 'notes.docx'): NotesDoc => ({
  name, source: { format: 'docx', paragraphs: paragraphs.map((p) => ({ style: 'para', text: '', bold: false, ...p })) }, skipped: NOTHING_SKIPPED,
})
const parse = (doc: NotesDoc, options: Partial<NotesOptions> = {}) => parseNotes(doc, { ...DEFAULT_NOTES_OPTIONS, ...options })
/** Each item as its title and sections, each section as its name and slides' text. */
const outline = (draft: NotesDraft) =>
  draft.items.map((i) => ({ title: i.title, sections: i.sections.map((s) => [s.name, ...s.slides.map((sl) => sl.lines.join(' / '))]) }))
const slidesOf = (draft: NotesDraft) => draft.items.flatMap((i) => i.sections.flatMap((s) => s.slides))

const headings = (t: string) => parse(text(t)).items.flatMap((i) => i.sections.filter((s) => s.slides[0]?.kind === 'title').map((s) => s.name))
const names = (t: string) => parse(text(t, 'n.txt')).items[0]?.sections.map((s) => s.name)
/** A sentence of n characters. */
const sentence = (n: number) => `${'w'.repeat(n - 1)}.`
const slideLines = (t: string, lines: 1 | 2 | 3 | 4 = 4) => parse(text(t), { lines }).items[0]?.sections[0]?.slides.map((x) => x.lines)
const base = () => parse(text('# T\n## A\nOne.\nTwo.\nThree.\n## B\nFour.', 'x.md', 'md'), { titleSlides: false, lines: 4 })
const at = (section: number, slide: number) => ({ item: 0, section, slide })

const SERMON_SECTIONS = [
  [SERMON.headings[0], SERMON.headings[0], 'It finds us / It frees us / It forms us', 'Grace is not earned. / It is given before we ask. / That is the whole point.'],
  [SERMON.headings[1], SERMON.headings[1], 'Grace is not earned. / It is given before we ask. / That is the whole point.'],
  [SERMON.headings[2], SERMON.headings[2], 'Grace is not earned. / It is given before we ask. / That is the whole point.'],
]

describe('file checks (spec 9.2, AC 59)', () => {
  it('accepts .txt, .md, .docx and .pdf, refuses other types, then anything over 10 MB', () => {
    expect(['a.txt', 'b.MD', 'c.markdown', 'd.docx', 'e.pdf'].map((n) => checkNotesFile(n, 10))).toEqual(['txt', 'md', 'md', 'docx', 'pdf'])
    for (const name of ['a.doc', 'b.pages', 'c.rtf', 'd.png', 'e.jpg', 'noextension', 'f.docx.zip']) {
      expect(checkNotesFile(name, 10)).toBe(NOTES_MESSAGE.unsupported)
    }
    expect(checkNotesFile('big.docx', 10 * 1024 * 1024)).toBe('docx')
    expect(checkNotesFile('big.docx', 10 * 1024 * 1024 + 1)).toBe(NOTES_MESSAGE.tooBig)
    expect(checkNotesFile('big.doc', 50 * 1024 * 1024)).toBe(NOTES_MESSAGE.unsupported)
  })
})

describe('import_notes input (spec 10.6)', () => {
  it('takes a name and text, with an optional format; pasted notes are named "Pasted notes"', () => {
    expect(notesDocOf({ name: 'Notes.md', text: '# Hi', format: 'md' })).toEqual(text('# Hi', 'Notes.md', 'md'))
    expect(notesDocOf({ name: ' ', text: 'Hi', format: 'paste' })).toEqual(text('Hi', 'Pasted notes', 'paste'))
    expect(notesDocOf({ name: 'a', text: 'Hi' })).toEqual(text('Hi', 'a'))
  })

  it('takes .docx paragraphs and skipped counts from the file door', () => {
    const paragraphs = [{ style: 'h1', text: 'Hi', bold: false }]
    expect(notesDocOf({ name: 'a.docx', paragraphs, skipped: { images: 2, tables: 1, comments: -1, footnotes: 'x' } })).toEqual({
      name: 'a.docx', source: { format: 'docx', paragraphs }, skipped: { ...NOTHING_SKIPPED, images: 2, tables: 1 },
    })
  })

  it('refuses a missing name, bad paragraphs, an unknown format and text over 100,000 characters', () => {
    expect(notesDocOf({ text: 'Hi' })).toBe('Name the notes.')
    expect(notesDocOf({ name: 'a', paragraphs: [{ style: 'h9', text: 'x', bold: false }] })).toBe('Those notes could not be read.')
    expect(notesDocOf({ name: 'a', text: 'x', format: 'docx' })).toBe('Those notes could not be read.')
    expect(notesDocOf({ name: 'a' })).toBe('Those notes could not be read.')
    expect(notesDocOf({ name: 'a', text: 'x'.repeat(100_000) })).not.toBeTypeOf('string')
    expect(notesDocOf({ name: 'a', text: 'x'.repeat(100_001) })).toBe(NOTES_MESSAGE.tooBig)
    expect(notesDocOf({ name: 'a', paragraphs: [{ style: 'para', text: 'x'.repeat(100_001), bold: false }] })).toBe(NOTES_MESSAGE.tooBig)
  })
})

describe('the same notes in every format give the same slides (AC 56, 57)', () => {
  const docx = docxDoc([
    { style: 'title', text: SERMON.title },
    { style: 'h2', text: SERMON.headings[0] },
    ...SERMON.bullets.map((b) => ({ style: 'list' as const, text: b })),
    { text: SERMON.paragraph },
    { style: 'h2', text: SERMON.headings[1] },
    { text: SERMON.paragraph },
    { style: 'h2', text: SERMON.headings[2] },
    { text: SERMON.paragraph },
  ], 'Sermon.docx')

  it('a .docx with a title and three level-2 headings is one item with three sections, each starting with a title slide', () => {
    expect(outline(parse(docx))).toEqual([{ title: SERMON.title, sections: SERMON_SECTIONS }])
    expect(slidesOf(parse(docx)).filter((s) => s.kind === 'title')).toHaveLength(3)
  })

  it('.md, .txt with numbered headings and pasted text give the same sections and slide text', () => {
    expect(outline(parse(text(sermonMarkdown(), 'Sermon.md', 'md')))).toEqual([{ title: SERMON.title, sections: SERMON_SECTIONS }])
    expect(outline(parse(text(sermonText(), 'Sermon.txt')))).toEqual([{ title: 'Sermon', sections: SERMON_SECTIONS }])
    expect(outline(parse(text(sermonText(), 'Pasted notes', 'paste')))).toEqual([{ title: 'Pasted notes', sections: SERMON_SECTIONS }])
  })

  it('is deterministic', () => {
    expect(parse(docx)).toEqual(parse(docx))
  })
})

describe('headings (spec 9.3)', () => {
  it('several level-1 headings give several items; level 2 and 3 headings are sections; text before them is a section named after the item', () => {
    const draft = parse(text('# Morning\nWelcome all.\n## Prayer\nLord, hear us.\n### Quiet\nBe still.\n# Evening\n## Song\nSing.', 'x.md', 'md'))
    expect(outline(draft)).toEqual([
      { title: 'Morning', sections: [['Morning', 'Welcome all.'], ['Prayer', 'Prayer', 'Lord, hear us.'], ['Quiet', 'Quiet', 'Be still.']] },
      { title: 'Evening', sections: [['Song', 'Song', 'Sing.']] },
    ])
    expect(draft.items[0]?.sections.map((s) => s.level)).toEqual([null, 2, 3])
  })

  it('text before the first heading, with no level-1 heading, is a section named after the file', () => {
    expect(outline(parse(text('Welcome everyone here today.\n\n1. First point\nBody text.', 'Talk.txt')))).toEqual([
      { title: 'Talk', sections: [['Talk', 'Welcome everyone here today.'], ['1. First point', '1. First point', 'Body text.']] },
    ])
  })

  it('a numbered or point line in plain text is a heading when at most 80 characters with no closing period', () => {
    expect(headings('I. The first\nbody\n\nPoint 3: Last\nbody\n\n2) Second\nbody')).toEqual(['I. The first', 'Point 3: Last', '2) Second'])
    expect(headings('1. This one ends with a period.\nbody')).toEqual([])
    expect(headings(`1. ${'x'.repeat(77)}\nbody`)).toEqual([`1. ${'x'.repeat(77)}`])
    expect(headings(`1. ${'x'.repeat(78)}\nbody`)).toEqual([])
    expect(headings('1. Pray\n2. Read\n3. Rest')).toEqual([])
  })

  it('a short line on its own, before a longer block, is a heading; a sentence, a list or a longer line is not', () => {
    expect(names('Opening thought\n\nWe start with a longer paragraph here.')).toEqual(['Opening thought'])
    expect(names('Opening thought.\n\nWe start with a longer paragraph here.')).toEqual(['n'])
    for (const end of ['?', '!', ',', ';']) expect(names(`Opening${end}\n\nWe start with a longer paragraph.`)).toEqual(['n'])
    expect(names('Opening thought\n\nShort')).toEqual(['n'])
    expect(names('Opening thought\nnext line\n\nWe start with a longer paragraph here.')).toEqual(['n'])
    expect(names('Opening thought')).toEqual(['n'])
    expect(names(`${'x'.repeat(60)}\n\n${'y'.repeat(70)}`)).toEqual(['x'.repeat(60)])
    expect(names(`${'x'.repeat(61)}\n\n${'y'.repeat(70)}`)).toEqual(['n'])
  })

  it('an ALL CAPS line is a heading only with "Treat ALL CAPS lines as headings" on (AC 62)', () => {
    const notes = text('INTRODUCTION\n\nWe begin with a longer paragraph here.\nHOPE\nMore text.', 'n.txt')
    expect(outline(parse(notes))).toEqual([{ title: 'n', sections: [['n', 'INTRODUCTION', 'We begin with a longer paragraph here. / HOPE More text.']] }])
    expect(outline(parse(notes, { caps: true }))).toEqual([
      { title: 'n', sections: [['INTRODUCTION', 'INTRODUCTION', 'We begin with a longer paragraph here.'], ['HOPE', 'HOPE', 'More text.']] },
    ])
    const docx = docxDoc([{ text: 'HOPE' }, { text: 'We hope.' }])
    expect(parse(docx, { caps: true }).items[0]?.sections.map((s) => s.name)).toEqual(['HOPE'])
  })

  it('a .docx with no heading styles takes bold-only paragraphs of at most 60 characters as headings', () => {
    const doc = docxDoc([{ text: 'Grace goes first', bold: true }, { text: 'Body.' }, { text: 'x'.repeat(61), bold: true }])
    expect(outline(parse(doc))).toEqual([{ title: 'notes', sections: [['Grace goes first', 'Grace goes first', 'Body.', 'x'.repeat(61)]] }])
    const styled = docxDoc([{ style: 'h2', text: 'Real heading' }, { text: 'Bold line', bold: true }])
    expect(outline(parse(styled))).toEqual([{ title: 'notes', sections: [['Real heading', 'Real heading', 'Bold line']] }])
  })

  it('"Title slide for each heading" off leaves only the body slides; empty sections and items are left out', () => {
    expect(outline(parse(text('# Item\n## Empty\n## Full\nBody.', 'x.md', 'md'), { titleSlides: false }))).toEqual([
      { title: 'Item', sections: [['Full', 'Body.']] },
    ])
    expect(parse(text('   \n\n'))).toMatchObject({ items: [] })
  })
})

describe('slides from body text (spec 9.3, AC 60)', () => {
  it('bullets become slides of at most 4 (capped by lines per slide), one per line, markers removed; a long one counts 2', () => {
    const list = ['a', 'b', 'c', 'd', 'e'].map((x) => `- ${x}`).join('\n')
    expect(outline(parse(text(list), { lines: 4 }))[0]?.sections[0]?.slice(1)).toEqual(['a / b / c / d', 'e'])
    expect(outline(parse(text(list)))[0]?.sections[0]?.slice(1)).toEqual(['a / b / c', 'd / e'])
    const long = 'x'.repeat(51)
    expect(outline(parse(text(`* ${long}\n• b\n· c\n– d`), { lines: 4 }))[0]?.sections[0]?.slice(1)).toEqual([`${long} / b / c`, 'd'])
    expect(outline(parse(text('1. one\n2) two', 'n.txt'), { lines: 4 }))[0]?.sections[0]?.slice(1)).toEqual(['one / two'])
  })

  it('a paragraph packs sentences into slides of at most 140 characters and 4 budget lines', () => {
    expect(slideLines(`${sentence(50)} ${sentence(50)} ${sentence(38)}`)).toEqual([[sentence(50), sentence(50), sentence(38)]])
    expect(slideLines(`${sentence(50)} ${sentence(50)} ${sentence(39)}`)).toEqual([[sentence(50), sentence(50)], [sentence(39)]])
    expect(slideLines('A. B. C. D. E.')).toEqual([['A.', 'B.', 'C.', 'D.'], ['E.']])
    expect(slideLines(`${sentence(51)} ${sentence(51)} ${sentence(10)}`)).toEqual([[sentence(51), sentence(51)], [sentence(10)]])
    expect(slideLines('A. B. C.', 2)).toEqual([['A.', 'B.'], ['C.']])
    expect(slideLines('Is it? Yes! "Quoted." Done')).toEqual([['Is it?', 'Yes!', '"Quoted."', 'Done']])
    expect(slideLines('Line one\nline two.')).toEqual([['Line one line two.']])
  })

  it('a sentence over 140 characters splits at the last ; : or , before the limit, otherwise at a space, never inside a word', () => {
    const head = `${'a'.repeat(100)}, ${'b'.repeat(30)}`
    expect(slideLines(`${head} ${'c'.repeat(30)}`)).toEqual([[`${'a'.repeat(100)},`], [`${'b'.repeat(30)} ${'c'.repeat(30)}`]])
    const words = Array.from({ length: 30 }, (_, i) => `word${i}`).join(' ')
    const split = slideLines(words)?.flat() ?? []
    expect(split.every((piece) => piece.length <= 140)).toBe(true)
    expect(split.join(' ')).toBe(words)
    expect(split[0]?.length).toBeGreaterThan(130)
    const giant = 'z'.repeat(150)
    expect(slideLines(giant)).toEqual([[giant]])
    expect(slideLines(`${'a'.repeat(139)};${'b'.repeat(5)}`)).toEqual([[`${'a'.repeat(139)};`], ['bbbbb']])
  })

  it('a block quote gets its own slides, never merged with the text around it', () => {
    const draft = parse(text('# T\nBefore.\n> Quoted words.\n> More quoted.\nAfter.', 'x.md', 'md'))
    expect(slidesOf(draft).map((s) => [s.kind, s.lines.join(' / ')])).toEqual([
      ['text', 'Before.'], ['quote', 'Quoted words. / More quoted.'], ['text', 'After.'],
    ])
  })

  it('Markdown: emphasis marks dropped, link text kept, images skipped and counted, code kept as text, YAML title used', () => {
    const md = '---\ntitle: "Easter"\n---\nWe **rise** and _sing_, see [the plan](http://x.y) and `code`.\n![photo](a.png)\n\n```\nlet x = 1\n```\n---\n- *one*'
    const draft = parse(text(md, 'e.md', 'md'))
    expect(outline(draft)).toEqual([{ title: 'Easter', sections: [['Easter', 'We rise and sing, see the plan and code.', 'let x = 1', 'one']] }])
    expect(draft.skipped.images).toBe(1)
    expect(noticesOf(draft)).toEqual(['1 image skipped'])
    expect(outline(parse(text('snake_case and 2*3*4', 'e.md', 'md')))[0]?.sections[0]?.[1]).toBe('snake_case and 2*3*4')
  })

  it('.docx: table rows are list lines, paragraphs keep their line breaks, empty paragraphs vanish', () => {
    const draft = parse(docxDoc([{ text: 'A\nB.' }, { text: '' }, { style: 'row', text: 'Mon · Prayer' }, { style: 'row', text: 'Tue · Rest' }]))
    expect(outline(draft)).toEqual([{ title: 'notes', sections: [['notes', 'A B.', 'Mon · Prayer / Tue · Rest']] }])
  })
})

describe('speaker notes (spec 9.3, AC 61)', () => {
  const notes = text('Welcome.\nNote: smile\nNotes: breathe\nSpeaker: Pat\n// cue band\n\n[Pause for prayer here]\n\nAmen.', 'n.txt')

  it('note lines and bracketed paragraphs stay off the slides and are kept as the item notes', () => {
    const draft = parse(notes)
    expect(outline(draft)).toEqual([{ title: 'n', sections: [['n', 'Welcome.', 'Amen.']] }])
    expect(draft.items[0]?.notes).toEqual(['Note: smile', 'Notes: breathe', 'Speaker: Pat', '// cue band', '[Pause for prayer here]'])
    expect(noticesOf(draft)).toEqual(['5 speaker notes kept out'])
  })

  it('with "Keep speaker notes off the slides" off they are ordinary text', () => {
    const draft = parse(notes, { notesOff: false })
    expect(draft.items[0]?.notes).toEqual([])
    expect(slidesOf(draft).flatMap((s) => s.lines)).toContain('[Pause for prayer here]')
    expect(slidesOf(draft).flatMap((s) => s.lines).join(' ')).toContain('Note: smile')
  })

  it('a block of notes alone leaves no empty slide', () => {
    expect(outline(parse(text('Note: only this')))).toEqual([])
  })
})

describe('scripture slides (spec 9.4, AC 63, 64)', () => {
  it('a reference alone becomes a slide with the reference, flagged "No verse text"', () => {
    const draft = parse(text('Ephesians 2:8\n\nPsalm 23\n\nMark 4'))
    expect(slidesOf(draft)).toEqual([
      { lines: ['Ephesians 2:8'], kind: 'scripture', reference: 'Ephesians 2:8', noVerse: true },
      { lines: ['Psalm 23'], kind: 'scripture', reference: 'Psalm 23', noVerse: true },
      { lines: ['Mark 4'], kind: 'text' },
    ])
    expect(scriptureCounts(draft)).toEqual({ found: 2, noVerse: 2 })
    expect(slidesOf(parse(text('John 3:16\n\nA longer paragraph follows this reference.')))[0]).toMatchObject({ kind: 'scripture', noVerse: true })
    expect(noticesOf(draft)).toEqual(['2 scripture references found, 2 need verse text'])
  })

  it('a reference followed by its quoted text, on the same line, in the same paragraph or in a block quote, shows the text with the reference', () => {
    const verse = { lines: ['For God so loved the world.'], kind: 'scripture', reference: 'John 3:16' }
    expect(slidesOf(parse(text('John 3:16 "For God so loved the world."')))).toEqual([verse])
    expect(slidesOf(parse(text('Intro words.\nJohn 3:16\n“For God so loved the world.”')))).toEqual([{ lines: ['Intro words.'], kind: 'text' }, verse])
    expect(slidesOf(parse(text('John 3:16\n> For God so loved the world.', 'x.md', 'md')))).toEqual([verse])
    expect(scriptureCounts(parse(text('John 3:16 "For God so loved the world."')))).toEqual({ found: 1, noVerse: 0 })
    expect(noticesOf(parse(text('John 3:16 "For God."')))).toEqual(['1 scripture reference found'])
  })

  it('a long verse spreads over slides that all carry the reference', () => {
    const quote = 'Love is patient. Love is kind. It does not envy. It does not boast. It is not proud.'
    const slides = slidesOf(parse(text(`1 Cor 13:4 "${quote}"`), { lines: 2 }))
    expect(slides.map((s) => [s.lines.join(' '), s.reference])).toEqual([
      ['Love is patient. Love is kind.', '1 Corinthians 13:4'],
      ['It does not envy. It does not boast.', '1 Corinthians 13:4'],
      ['It is not proud.', '1 Corinthians 13:4'],
    ])
  })

  it('a reference inside a sentence stays in the sentence, is counted and gets no slide of its own', () => {
    const draft = parse(text('As Paul wrote in Romans 8:28, all things work together.\n- See John 3:16'))
    expect(slidesOf(draft)).toEqual([
      { lines: ['As Paul wrote in Romans 8:28, all things work together.'], kind: 'text', mentions: ['Romans 8:28'] },
      { lines: ['See John 3:16'], kind: 'text', mentions: ['John 3:16'] },
    ])
    expect(scriptureCounts(draft)).toEqual({ found: 2, noVerse: 0 })
  })
})

describe('looks like a song (spec 9.3, AC 67)', () => {
  it('two or more lyric labels offer song import', () => {
    expect(looksLikeSong(text('Verse 1\nAmazing grace\n\nChorus\nHow sweet'))).toBe(true)
    expect(looksLikeSong(text('Verse 1\nAmazing grace'))).toBe(false)
    expect(looksLikeSong(docxDoc([{ text: '[Verse 1]' }, { text: 'line' }, { text: 'Chorus:' }]))).toBe(true)
  })
})

describe('notices (spec 9.5, AC 64)', () => {
  it('lists true counts of what was skipped or flattened', () => {
    const draft = parse({ ...text('Hi.'), skipped: { images: 2, comments: 1, footnotes: 3, headersFooters: 2, tables: 1 } })
    expect(noticesOf(draft)).toEqual([
      '2 images skipped', '1 comment skipped', '3 footnotes skipped', '2 headers and footers skipped', '1 table flattened',
    ])
    expect(noticesOf(parse({ ...text('Hi.'), skipped: { images: 1, comments: 2, footnotes: 1, headersFooters: 1, tables: 2 } }))).toEqual([
      '1 image skipped', '2 comments skipped', '1 footnote skipped', '1 header or footer skipped', '2 tables flattened',
    ])
    expect(noticesOf(parse(text('Hi.')))).toEqual([])
  })
})

describe('review edits change only the draft (spec 9.5, AC 65)', () => {

  it('editing a slide changes its text and marks the draft edited', () => {
    const draft = editSlide(base(), at(0, 0), [' New ', '', 'text'])
    expect(outline(draft)).toEqual([{ title: 'T', sections: [['A', 'New / text'], ['B', 'Four.']] }])
    expect(draft.edited).toBe(true)
    expect(base().edited).toBe(false)
    expect(editSlide(base(), at(0, 0), ['  '])).toEqual(base())
    expect(editSlide(base(), at(0, 5), ['x'])).toEqual(base())
  })

  it('typing the verse into a no-verse slide clears its flag; leaving the reference keeps it', () => {
    const draft = parse(text('John 3:16'))
    const where = { item: 0, section: 0, slide: 0 }
    expect(slidesOf(editSlide(draft, where, ['For God so loved']))).toEqual([{ lines: ['For God so loved'], kind: 'scripture', reference: 'John 3:16' }])
    expect(slidesOf(editSlide(draft, where, ['John 3:16']))[0]?.noVerse).toBe(true)
  })

  it('Split here, Merge with next and Delete', () => {
    const split = splitSlide(base(), at(0, 0))
    expect(outline(split)[0]?.sections[0]).toEqual(['A', 'One. / Two.', 'Three.'])
    expect(split.edited).toBe(true)
    expect(splitSlide(base(), at(1, 0))).toEqual(base())
    expect(outline(mergeNext(split, at(0, 0)))[0]?.sections[0]).toEqual(['A', 'One. / Two. / Three.'])
    expect(mergeNext(base(), at(0, 0))).toEqual(base())
    expect(outline(deleteSlide(split, at(0, 1)))[0]?.sections[0]).toEqual(['A', 'One. / Two.'])
  })

  it('moves a slide within its section and across into the next or previous section', () => {
    const split = splitSlide(base(), at(0, 0))
    expect(outline(moveSlide(split, at(0, 1), -1))[0]?.sections).toEqual([['A', 'Three.', 'One. / Two.'], ['B', 'Four.']])
    expect(outline(moveSlide(split, at(0, 1), 1))[0]?.sections).toEqual([['A', 'One. / Two.'], ['B', 'Three.', 'Four.']])
    expect(outline(moveSlide(split, at(1, 0), -1))[0]?.sections).toEqual([['A', 'One. / Two.', 'Three.', 'Four.'], ['B']])
    expect(moveSlide(split, at(0, 0), -1)).toEqual(split)
    expect(moveSlide(split, at(1, 0), 1)).toEqual(split)
    expect(moveSlide(split, at(4, 0), 1)).toEqual(split)
  })

  it('unchecking an item or a section leaves it out of Add, without counting as an edit', () => {
    const draft = parse(text('# One\nA.\n# Two\n## X\nB.\n## Y\nC.', 'x.md', 'md'))
    expect(summaryOf(draft)).toEqual({ slides: 5, text: '5 slides in 3 sections' })
    const less = toggle(toggle(draft, 0), 1, 0)
    expect(less.edited).toBe(false)
    expect(summaryOf(less)).toEqual({ slides: 2, text: '2 slides in 1 section' })
    expect(addInput(less).map((i) => i.title)).toEqual(['Two'])
    expect(summaryOf(toggle(less, 1, 1)).text).toBe('0 slides in 0 sections')
    expect(toggle(less, 0)).toMatchObject({ items: [{ checked: true }, { checked: true }] })
  })
})

describe('Add input', () => {
  it('a scripture slide shows its reference as the last line; a no-verse slide shows the reference once', () => {
    const draft = parse(text('# Talk\nNote: smile\nJohn 3:16 "For God."\n\nPsalm 23', 'x.md', 'md'), { titleSlides: false })
    expect(addInput(draft)).toEqual([{
      title: 'Talk',
      notes: ['Note: smile'],
      sections: [{ name: 'Talk', slides: [{ lines: ['For God.', 'John 3:16'], reference: 'John 3:16' }, { lines: ['Psalm 23'], reference: 'Psalm 23' }] }],
    }])
  })
})
