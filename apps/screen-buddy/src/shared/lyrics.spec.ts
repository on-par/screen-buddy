import { describe, expect, it } from 'vitest'
import { MAX_LYRICS, splitLyrics, type LinesPerSlide, type SplitSection } from './lyrics'

/** Amazing Grace, John Newton, 1779 (public domain). */
const AMAZING_GRACE = `Verse 1
Amazing grace! How sweet the sound
That saved a wretch like me!
I once was lost, but now am found;
Was blind, but now I see.

Verse 2
'Twas grace that taught my heart to fear,
And grace my fears relieved;
How precious did that grace appear
The hour I first believed.

Verse 3
Through many dangers, toils and snares,
I have already come;
'Tis grace hath brought me safe thus far,
And grace will lead me home.

Verse 4
The Lord has promised good to me,
His word my hope secures;
He will my shield and portion be,
As long as life endures.`

/** Holy, Holy, Holy, Reginald Heber, 1826 (public domain). */
const HOLY = `Verse 1
Holy, holy, holy! Lord God Almighty!
Early in the morning our song shall rise to Thee;
Holy, holy, holy, merciful and mighty!
God in three Persons, blessed Trinity!

Verse 2
Holy, holy, holy! All the saints adore Thee,
Casting down their golden crowns around the glassy sea;
Cherubim and seraphim falling down before Thee,
Which wert, and art, and evermore shalt be.`

const A = 'Glory be to God\nOn high and on earth\nPeace to all people\nOf good will'
const B = 'Alleluia, sing\nAlleluia, praise\nAlleluia, all\nAlleluia, amen'

/** Splits and expects success. */
function split(text: string, n: LinesPerSlide = 2): { sections: SplitSection[]; arrangement: number[] } {
  const result = splitLyrics(text, n)
  if (!result.ok) throw new Error(`expected slides, got "${result.error}"`)
  return { sections: result.sections, arrangement: result.arrangement }
}

const names = (text: string): string[] => split(text).sections.map((s) => s.name)
/** Slides of a one-stanza song made of the given lines. */
const slidesOf = (lines: string[], n: LinesPerSlide): string[][] => split(lines.join('\n'), n).sections[0]?.slides ?? []
const lyric = (n: number): string[] => Array.from({ length: n }, (_, i) => `line ${i + 1}`)
const long = (tag: string, length = 51): string => tag.padEnd(length, '.')

describe('Lyric paste: labelled songs', () => {
  it('Amazing Grace at 2 lines per slide gives 8 slides in Verse 1 to Verse 4, 2 each, in order (AC 1, 8.8)', () => {
    const { sections, arrangement } = split(AMAZING_GRACE, 2)
    expect(sections.map((s) => s.name)).toEqual(['Verse 1', 'Verse 2', 'Verse 3', 'Verse 4'])
    expect(sections[0]?.slides).toEqual([
      ['Amazing grace! How sweet the sound', 'That saved a wretch like me!'],
      ['I once was lost, but now am found;', 'Was blind, but now I see.'],
    ])
    expect(sections[3]?.slides).toEqual([
      ['The Lord has promised good to me,', 'His word my hope secures;'],
      ['He will my shield and portion be,', 'As long as life endures.'],
    ])
    expect(sections.map((s) => s.slides.length)).toEqual([2, 2, 2, 2])
    expect(arrangement).toEqual([0, 1, 2, 3])
  })

  it('Amazing Grace gives 4 slides at 4 lines per slide and 16 at 1 (AC 2, 8.8)', () => {
    const four = split(AMAZING_GRACE, 4).sections
    expect(four.map((s) => s.slides.map((slide) => slide.length))).toEqual([[4], [4], [4], [4]])
    expect(four[1]?.slides[0]?.[0]).toBe("'Twas grace that taught my heart to fear,")
    const one = split(AMAZING_GRACE, 1).sections
    expect(one.flatMap((s) => s.slides)).toHaveLength(16)
    expect(one[2]?.slides).toEqual([
      ['Through many dangers, toils and snares,'],
      ['I have already come;'],
      ["'Tis grace hath brought me safe thus far,"],
      ['And grace will lead me home.'],
    ])
  })

  it('Holy, Holy, Holy: two labelled verses at 2 lines per slide; its 55-character line counts double (8.8, AC 6)', () => {
    const { sections, arrangement } = split(HOLY, 2)
    expect(sections.map((s) => s.name)).toEqual(['Verse 1', 'Verse 2'])
    expect(sections[0]?.slides).toEqual([
      ['Holy, holy, holy! Lord God Almighty!', 'Early in the morning our song shall rise to Thee;'],
      ['Holy, holy, holy, merciful and mighty!', 'God in three Persons, blessed Trinity!'],
    ])
    expect(sections[1]?.slides).toEqual([
      ['Holy, holy, holy! All the saints adore Thee,'],
      ['Casting down their golden crowns around the glassy sea;'],
      ['Cherubim and seraphim falling down before Thee,', 'Which wert, and art, and evermore shalt be.'],
    ])
    expect(arrangement).toEqual([0, 1])
  })

  it('a bare "C", "V", "B" or "PC" line is lyric text (AC 3)', () => {
    expect(split('C\nV\nB\nPC', 4).sections).toEqual([{ name: 'Verse 1', slides: [['C', 'V', 'B', 'PC']] }])
  })

  it.each([
    ['[C]', 'Chorus'],
    ['C:', 'Chorus'],
    ['C2', 'Chorus 2'],
    ['c 3', 'Chorus 3'],
    ['(C)', 'Chorus'],
    ['V1', 'Verse 1'],
    ['[V]', 'Verse 1'],
    ['pc1', 'Pre-Chorus 1'],
    ['PC:', 'Pre-Chorus'],
    ['[B]', 'Bridge'],
    ['b2:', 'Bridge 2'],
  ])('short form %s is a label named %s (AC 3)', (label, name) => {
    expect(split(`${label}\nWe sing`).sections).toEqual([{ name, slides: [['We sing']] }])
  })

  it.each([
    ['Verse', 'Verse 1'],
    ['verse 3', 'Verse 3'],
    ['Verse 01', 'Verse 1'],
    ['VERSE2', 'Verse 2'],
    ['(Verse 2)', 'Verse 2'],
    ['[Chorus]', 'Chorus'],
    ['[ Chorus ]', 'Chorus'],
    ['Chorus 2:', 'Chorus 2'],
    ['Bridge:', 'Bridge'],
    ['Bridge :', 'Bridge'],
    ['Pre-Chorus', 'Pre-Chorus'],
    ['pre chorus', 'Pre-Chorus'],
    ['Prechorus 2', 'Pre-Chorus 2'],
    ['Tag', 'Tag'],
    ['Intro', 'Intro'],
    ['Outro', 'Outro'],
    ['Interlude', 'Interlude'],
    ['Refrain', 'Refrain'],
    ['[Ending]', 'Ending'],
    ['Vamp', 'Vamp'],
    ['Turnaround', 'Turnaround'],
    ['Instrumental', 'Instrumental'],
    ['Misc 1', 'Misc 1'],
  ])('full word %s is a label named %s', (label, name) => {
    expect(split(`${label}\nWe sing`).sections).toEqual([{ name, slides: [['We sing']] }])
  })

  it.each(['[Chorus)', '(Chorus]', '[Chorus', 'Chorus]', 'Chorus line', 'Choruses', 'Verse one', 'X1', 'Chorus::'])(
    '%s is lyric text, not a label',
    (line) => {
      expect(split(`${line}\nWe sing`).sections).toEqual([{ name: 'Verse 1', slides: [[line, 'We sing']] }])
    },
  )

  it('a label line never appears on a slide (AC 4)', () => {
    const { sections } = split('Intro\nHum\nV1\nOne\n[C]\nTwo\nC:\nTwo\nBridge:\nThree\n(Verse 2)\nFour', 1)
    expect(sections.map((s) => [s.name, s.slides])).toEqual([
      ['Intro', [['Hum']]],
      ['Verse 1', [['One']]],
      ['Chorus', [['Two']]],
      ['Bridge', [['Three']]],
      ['Verse 2', [['Four']]],
    ])
  })
})

describe('Lyric paste: slide sizes', () => {
  it('5 lines at 3 per slide give 3 then 2; 7 lines at 4 give 4 then 3 (AC 5)', () => {
    expect(slidesOf(lyric(5), 3)).toEqual([lyric(3), ['line 4', 'line 5']])
    expect(slidesOf(lyric(7), 4)).toEqual([lyric(4), ['line 5', 'line 6', 'line 7']])
  })

  it('sizes spread evenly, bigger first (8.4 examples)', () => {
    expect(slidesOf(lyric(4), 3)).toEqual([lyric(2), ['line 3', 'line 4']])
    expect(slidesOf(lyric(5), 2)).toEqual([lyric(2), ['line 3', 'line 4'], ['line 5']])
    expect(slidesOf(lyric(5), 4)).toEqual([lyric(3), ['line 4', 'line 5']])
    expect(slidesOf(lyric(3), 4)).toEqual([lyric(3)])
    expect(slidesOf(lyric(2), 1)).toEqual([['line 1'], ['line 2']])
  })

  it('a line of 50 characters counts once, a line of 51 counts twice (AC 6)', () => {
    const fifty = long('Fifty', 50)
    const fiftyOne = long('Fifty-one')
    expect(slidesOf([fifty, 'b', 'c', 'd'], 2)).toEqual([[fifty, 'b'], ['c', 'd']])
    expect(slidesOf([fiftyOne, 'b', 'c', 'd'], 2)).toEqual([[fiftyOne], ['b', 'c'], ['d']])
  })

  it('a long line is never split, even alone at 1 line per slide (AC 6)', () => {
    const line = long('Long', 120)
    expect(slidesOf([line, 'b'], 1)).toEqual([[line], ['b']])
  })

  it('a slide grows past its even share, up to N, when long lines would otherwise leave lines over (AC 6)', () => {
    const l = long('Long')
    expect(slidesOf(['a', l, 'b'], 3)).toEqual([['a', l], ['b']])
    expect(slidesOf([l, l, l], 4)).toEqual([[l, l], [l]])
  })

  it('a long line that fits nowhere starts its own slide (AC 6)', () => {
    const l = long('Long')
    expect(slidesOf(['a', l, 'b'], 2)).toEqual([['a'], [l], ['b']])
    expect(slidesOf([l, 'a', l], 2)).toEqual([[l], ['a'], [l]])
    expect(slidesOf(['a', l, 'b', l, 'c', 'd'], 2)).toEqual([['a'], [l], ['b'], [l], ['c', 'd']])
  })

  it('a blank line starts a new stanza and no slide mixes stanzas (AC 7)', () => {
    expect(split('Verse 1\na\nb\nc\n\nd\ne', 2).sections).toEqual([
      { name: 'Verse 1', slides: [['a', 'b'], ['c'], ['d', 'e']] },
    ])
    expect(split('Verse 1\na\n\n\n\nb', 4).sections).toEqual([{ name: 'Verse 1', slides: [['a'], ['b']] }])
  })
})

describe('Lyric paste: sections and arrangement', () => {
  it('unlabeled blocks A, B, B give Verse 1 and Chorus, played Verse 1, Chorus, Chorus (AC 8, 8.8)', () => {
    const { sections, arrangement } = split(`${A}\n\n${B}\n\n${B}`)
    expect(sections).toEqual([
      { name: 'Verse 1', slides: [['Glory be to God', 'On high and on earth'], ['Peace to all people', 'Of good will']] },
      { name: 'Chorus', slides: [['Alleluia, sing', 'Alleluia, praise'], ['Alleluia, all', 'Alleluia, amen']] },
    ])
    expect(arrangement).toEqual([0, 1, 1])
  })

  it('unlabeled repeats ignore case, punctuation and line breaks (AC 8)', () => {
    const variant = 'ALLELUIA SING\nalleluia; praise!\nAlleluia all alleluia\n- amen'
    expect(split(`${A}\n\n${B}\n\n${variant}`)).toEqual({
      sections: [expect.objectContaining({ name: 'Verse 1' }), expect.objectContaining({ name: 'Chorus' })],
      arrangement: [0, 1, 1],
    })
  })

  it('unlabeled: the repeated block that comes first is the Chorus; other verses keep their numbers (AC 8)', () => {
    expect(names(`${B}\n\nOne\n\n${B}\n\nTwo`)).toEqual(['Chorus', 'Verse 1', 'Verse 2'])
    expect(split(`${B}\n\nOne\n\n${B}\n\nTwo`).arrangement).toEqual([0, 1, 0, 2])
    const twice = split(`${A}\n\n${B}\n\n${B}\n\n${A}`)
    expect(twice.sections.map((s) => s.name)).toEqual(['Chorus', 'Verse 1'])
    expect(twice.arrangement).toEqual([0, 1, 1, 0])
  })

  it('unlabeled blocks that never repeat are Verse 1, 2, 3', () => {
    expect(split('One\n\nTwo\n\nThree')).toEqual({
      sections: [
        { name: 'Verse 1', slides: [['One']] },
        { name: 'Verse 2', slides: [['Two']] },
        { name: 'Verse 3', slides: [['Three']] },
      ],
      arrangement: [0, 1, 2],
    })
  })

  it('a repeated label with no body adds an arrangement entry and no slides (AC 9)', () => {
    const { sections, arrangement } = split('Verse 1\nOne\nChorus\nRefrain line\nVerse 2\nTwo\nChorus\nBridge\nThree\n[C]')
    expect(sections).toEqual([
      { name: 'Verse 1', slides: [['One']] },
      { name: 'Chorus', slides: [['Refrain line']] },
      { name: 'Verse 2', slides: [['Two']] },
      { name: 'Bridge', slides: [['Three']] },
    ])
    expect(arrangement).toEqual([0, 1, 2, 1, 3, 1])
  })

  it('a label with no body and no earlier section of that name is dropped', () => {
    expect(split('Bridge\nVerse 1\nOne')).toEqual({ sections: [{ name: 'Verse 1', slides: [['One']] }], arrangement: [0] })
  })

  it('a repeated label with the same body, ignoring case, punctuation and line breaks, is a repeat (8.3)', () => {
    const { sections, arrangement } = split('Chorus\nHe is risen, Amen\nVerse 1\nOne\nChorus\n- he is risen\nAMEN!')
    expect(sections.map((s) => s.name)).toEqual(['Chorus', 'Verse 1'])
    expect(arrangement).toEqual([0, 1, 0])
  })

  it('a repeated label with a new body takes the next number (8.3)', () => {
    const { sections, arrangement } = split('Chorus\nOne\nChorus\nTwo\nChorus\nThree\nChorus\ntwo.\nChorus 2\nFour')
    expect(sections).toEqual([
      { name: 'Chorus', slides: [['One']] },
      { name: 'Chorus 2', slides: [['Two']] },
      { name: 'Chorus 3', slides: [['Three']] },
      { name: 'Chorus 4', slides: [['Four']] },
    ])
    expect(arrangement).toEqual([0, 1, 2, 1, 3])
  })

  it('a same body under another label is its own section', () => {
    expect(split('Chorus\nOne\nBridge\nOne\nChorus\nTwo')).toEqual({
      sections: [
        { name: 'Chorus', slides: [['One']] },
        { name: 'Bridge', slides: [['One']] },
        { name: 'Chorus 2', slides: [['Two']] },
      ],
      arrangement: [0, 1, 2],
    })
  })

  it('unnumbered Verse labels count up, and a clashing number moves to the next free one', () => {
    expect(names('Verse\nOne\nVerse\nTwo\nV:\nThree')).toEqual(['Verse 1', 'Verse 2', 'Verse 3'])
    expect(names('Verse 1\nOne\nVerse 1\nTwo\nVerse 1\nThree')).toEqual(['Verse 1', 'Verse 2', 'Verse 3'])
    expect(names('Verse 2\nOne\nVerse\nTwo\nVerse\nThree')).toEqual(['Verse 2', 'Verse 1', 'Verse 3'])
  })

  it('text before the first label is Verse 1, split by its own stanzas (8.3)', () => {
    const { sections, arrangement } = split('One\nTwo\nThree\n\nFour\nVerse\nFive\nVerse 1\nSix', 2)
    expect(sections).toEqual([
      { name: 'Verse 1', slides: [['One', 'Two'], ['Three'], ['Four']] },
      { name: 'Verse 2', slides: [['Five']] },
      { name: 'Verse 3', slides: [['Six']] },
    ])
    expect(arrangement).toEqual([0, 1, 2])
  })

  it('only a "[Chorus]" label says "Add some lyrics under Chorus" (8.8)', () => {
    expect(splitLyrics('[Chorus]', 2)).toEqual({ ok: false, error: 'Add some lyrics under Chorus' })
  })

  it('labels with no lyrics name the first empty section', () => {
    expect(splitLyrics('\nTag\n\nBridge:\nTag', 2)).toEqual({ ok: false, error: 'Add some lyrics under Tag' })
    expect(splitLyrics('V\n[V]', 2)).toEqual({ ok: true, sections: [{ name: 'Verse 1', slides: [['V']] }], arrangement: [0] })
  })

  it('the same input always gives the same slides (8)', () => {
    expect(splitLyrics(AMAZING_GRACE, 3)).toEqual(splitLyrics(AMAZING_GRACE, 3))
  })
})

describe('Lyric paste: normalizing and limits', () => {
  it('only whitespace says "Nothing to split yet" (AC 10, 8.8)', () => {
    const nothing = { ok: false, error: 'Nothing to split yet' }
    expect(splitLyrics('', 2)).toEqual(nothing)
    expect(splitLyrics(' \n\t\r\n \r  \n', 2)).toEqual(nothing)
  })

  it('20,000 characters are accepted; 20,001 say the text is too long (AC 10)', () => {
    expect(MAX_LYRICS).toBe(20_000)
    const max = 'a'.repeat(20_000)
    expect(split(max).sections).toEqual([{ name: 'Verse 1', slides: [[max]] }])
    const tooLong = { ok: false, error: "That's longer than a song. Split it into more than one item." }
    expect(splitLyrics('a'.repeat(20_001), 2)).toEqual(tooLong)
    expect(splitLyrics(`a${' '.repeat(20_000)}`, 2)).toEqual(tooLong)
  })

  it('BOM, CRLF and CR line endings, tabs and edge spaces are cleaned; words, case and punctuation stay (8.1)', () => {
    const bom = String.fromCharCode(0xfeff)
    const text = `${bom}\r\n  Verse 1:  \r\n\tHe's   GOOD,\tand "kind"  \rSo we sing\r\n\r\n\r\n`
    expect(split(text, 4).sections).toEqual([{ name: 'Verse 1', slides: [[`He's   GOOD, and "kind"`, 'So we sing']] }])
  })
})
