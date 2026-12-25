import { describe, expect, it } from 'vitest'
import { parseBible, passageOf } from './passage'

const numbered = (book: string, chapter: number, count: number) =>
  Array.from({ length: count }, (_, n) => `${book} ${chapter}:${n + 1}\t${book} ${chapter} verse ${n + 1}.`)

/** A small made-up Bible: the text says where it is from, so a wrong or missing verse shows. */
const bible = parseBible([
  'A heading line',
  'Verse\tSome Bible',
  ...numbered('Genesis', 1, 201),
  ...numbered('Psalm', 1, 6),
  ...numbered('Psalm', 2, 2),
  ...numbered('Mark', 1, 3),
  'Mark 1:4\t',
  'Mark 1:5\tOne sentence. “Is this a second?” A third!',
  ...numbered('John', 1, 3),
  `John 2:1\tA verse of ${'many '.repeat(30)}words, which goes on; and ends.`,
  'John 2:2\tShort end.',
  ...numbered('1 John', 1, 2),
  ...numbered('Jude', 1, 8),
].join('\r\n'))

const find = (typed: string) => passageOf(bible, typed)
const titleOf = (typed: string) => {
  const found = find(typed)
  return typeof found === 'string' ? found : found.title
}
const slidesOf = (typed: string) => {
  const found = find(typed)
  if (typeof found === 'string') throw new Error(found)
  return found.slides
}

describe('finding a passage', () => {
  it('reads a verse, a range, a chapter and a range across chapters, however they are typed', () => {
    expect(titleOf('John 1:2')).toBe('John 1:2 (BSB)')
    expect(titleOf('  john 1 : 1 - 3 ')).toBe('John 1:1–3 (BSB)')
    expect(titleOf('Jn. 1.1–3')).toBe('John 1:1–3 (BSB)')
    expect(titleOf('John 1:2-2:1')).toBe('John 1:2–2:1 (BSB)')
    expect(titleOf('John 1-2:1')).toBe('John 1:1–2:1 (BSB)')
    expect(titleOf('John 1-1:2')).toBe('John 1:1–2 (BSB)')
    expect(titleOf('ps 1')).toBe('Psalm 1 (BSB)')
    expect(titleOf('Psalm 1-2')).toBe('Psalm 1:1–2:2 (BSB)')
    expect(titleOf('mark 1')).toBe('Mark 1 (BSB)')
    for (const typed of ['1 John 1:1', '1john 1:1', 'I Jn 1:1', '1  jn 1:1']) expect(titleOf(typed)).toBe('1 John 1:1 (BSB)')
  })

  it('reads a book of one chapter without its chapter', () => {
    expect(titleOf('Jude 5')).toBe('Jude 1:5 (BSB)')
    expect(titleOf('Jude 3-5')).toBe('Jude 1:3–5 (BSB)')
    expect(titleOf('Jude 1-5')).toBe('Jude 1:1–5 (BSB)')
    expect(titleOf('Jude 1-1:5')).toBe('Jude 1:1–5 (BSB)')
    expect(titleOf('Jude 1:5')).toBe('Jude 1:5 (BSB)')
    expect(titleOf('Jude 1')).toBe('Jude 1 (BSB)')
  })

  it('takes the title it gives back as a reference, and names a translation it does not have', () => {
    expect(titleOf('John 1:1–3 (BSB)')).toBe('John 1:1–3 (BSB)')
    expect(titleOf('John 1:1 bsb')).toBe('John 1:1 (BSB)')
    expect(titleOf('John 1:1 NIV')).toBe('NIV is not available. Leave it out to use the Berean Standard Bible (BSB).')
  })

  it('says how to correct a reference it cannot use', () => {
    for (const typed of ['', 'John', '3:16', 'John 1:1, 3', 'John 1:1-', 'see John 1:1!']) expect(find(typed)).toBe('Type a reference like John 3:16-18.')
    expect(find('Jhon 1:1')).toBe('We don\'t know the book "Jhon". Check the spelling.')
    expect(find('John 3:16')).toBe('John has 2 chapters.')
    expect(find('John 0:1')).toBe('John has 2 chapters.')
    expect(find('Jude 2:1')).toBe('Jude has 1 chapter.')
    expect(find('John 1:4')).toBe('John 1 has 3 verses.')
    expect(find('John 1:0')).toBe('John 1 has 3 verses.')
    expect(find('John 1:2-9')).toBe('John 1 has 3 verses.')
    expect(find('John 1:2-3:1')).toBe('John has 2 chapters.')
    expect(find('Psalm 1:7')).toBe('Psalm 1 has 6 verses.')
    expect(find('John 1:3-2')).toBe('Put the earlier verse first, like John 3:16-18.')
    expect(find('John 2:1-1:3')).toBe('Put the earlier verse first, like John 3:16-18.')
    expect(find('Mark 1:4')).toBe('The Berean Standard Bible leaves out Mark 1:4.')
    expect(find('Genesis 1')).toBe('That is 201 verses. Add up to 200 at a time.')
    expect(titleOf('Genesis 1:1-200')).toBe('Genesis 1:1–200 (BSB)')
  })
})

describe('splitting a passage into slides', () => {
  it('shows on each slide the verses it holds and the translation', () => {
    expect(slidesOf('Psalm 1:2-6')).toEqual([
      { lines: ['Psalm 1 verse 2.', 'Psalm 1 verse 3.', 'Psalm 1 verse 4.', 'Psalm 1:2–4 (BSB)'], reference: 'Psalm 1:2–4' },
      { lines: ['Psalm 1 verse 5.', 'Psalm 1 verse 6.', 'Psalm 1:5–6 (BSB)'], reference: 'Psalm 1:5–6' },
    ])
    expect(slidesOf('John 1:3')).toEqual([{ lines: ['John 1 verse 3.', 'John 1:3 (BSB)'], reference: 'John 1:3' }])
    expect(slidesOf('Psalm 1:6-2:1').map((s) => s.reference)).toEqual(['Psalm 1:6–2:1'])
  })

  it('splits at sentence ends, and skips a verse the translation leaves out', () => {
    expect(slidesOf('Mark 1:3-5').map((s) => s.lines)).toEqual([
      ['Mark 1 verse 3.', 'One sentence.', '“Is this a second?”', 'Mark 1:3–5 (BSB)'],
      ['A third!', 'Mark 1:5 (BSB)'],
    ])
  })

  it('keeps the full stop after a quote that closes inside brackets, and an ellipsis at the start', () => {
    const aside = parseBible('Mark 1:1\t... He said, “Ephphatha!” (which means, “Be opened!”). At once he heard.')
    expect(passageOf(aside, 'Mark 1:1')).toMatchObject({
      slides: [{ lines: ['... He said, “Ephphatha!”', '(which means, “Be opened!”).', 'At once he heard.', 'Mark 1:1 (BSB)'] }],
    })
  })

  it('splits a long verse without cutting a number or stranding a closing quote', () => {
    const start = 'many '.repeat(24)
    const long = parseBible([
      `Mark 1:1\tHe came, and ${start}180,000 men.`,
      `Mark 1:2\t${start}‘Move there,’ and it will move away.`,
    ].join('\n'))
    const linesOf = (typed: string) => {
      const found = passageOf(long, typed)
      if (typeof found === 'string') throw new Error(found)
      return found.slides.map((s) => s.lines[0])
    }
    expect(linesOf('Mark 1:1')).toEqual(['He came,', `and ${start}180,000 men.`])
    expect(linesOf('Mark 1:2')).toEqual([`${start}‘Move there,’`, 'and it will move away.'])
  })

  it('splits a long verse without cutting a word, and repeats its reference', () => {
    const slides = slidesOf('John 2')
    expect(slides.length).toBeGreaterThan(1)
    expect(slides[0]?.reference).toBe('John 2:1')
    for (const { lines } of slides) expect(lines.slice(0, -1).join(' ').length).toBeLessThanOrEqual(140)
    expect(slides.flatMap((s) => s.lines.slice(0, -1)).join(' ')).toBe(`A verse of ${'many '.repeat(30)}words, which goes on; and ends. Short end.`)
  })
})
