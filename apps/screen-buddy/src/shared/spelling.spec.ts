import { describe, expect, it } from 'vitest'
import { personalWord, wordsToCheck } from './spelling'

const words = (text: string) => wordsToCheck(text).map((w) => w.text)

describe('the words spell check looks at (12.2, 12.4)', () => {
  it('finds each word where it stands, across lines', () => {
    const text = 'Amzing grace!\nHow swet'
    expect(wordsToCheck(text)).toEqual([
      { text: 'Amzing', start: 0, end: 6 },
      { text: 'grace', start: 7, end: 12 },
      { text: 'How', start: 14, end: 17 },
      { text: 'swet', start: 18, end: 22 },
    ])
    for (const w of wordsToCheck(text)) expect(text.slice(w.start, w.end)).toBe(w.text)
  })

  it('keeps apostrophes and hyphens inside a word, and quote marks outside it', () => {
    expect(words("I wouldn't sing the Pre-Chorus")).toEqual(["wouldn't", 'sing', 'the', 'Pre-Chorus'])
    expect(words('“Grace” ‘alone’ \'twas o’er - yes -')).toEqual(['Grace', 'alone', 'twas', 'o’er', 'yes'])
  })

  it.each([
    ['a number', '1779 2nd 10am'],
    ['a web address', 'https://on.par/Sundey www.gracechurhc.org gracechurhc.org/givng'],
    ['an e-mail address', 'pastr@gracechurhc.org'],
    ['a name or tag for social media', '@gracechurhc #sundaymornin'],
    ['2 to 4 capitals', 'KJV NIV LORD ESV'],
    ['a single letter', 'O I a'],
    ['a script the dictionaries do not cover', 'Αλφα שלום 은혜'],
  ])('skips %s', (_what, text) => {
    expect(words(text)).toEqual([])
  })

  it('passes over a huge run without spaces quickly, and still finds the words around it', () => {
    const started = performance.now()
    expect(words(`swet ${'a.'.repeat(100_000)} ${'b'.repeat(100_000)} wrech`)).toEqual(['swet', 'wrech'])
    expect(performance.now() - started).toBeLessThan(500)
  })

  it('checks longer words in capitals', () => {
    expect(words('AMZING')).toEqual(['AMZING'])
  })

  it('skips section label lines but not lyric lines that use the same words, and keeps later offsets right', () => {
    expect(words('Verse 1\nAmazing\n[Chorus]\nPre-Chorus:\nThe chorus rings')).toEqual(['Amazing', 'The', 'chorus', 'rings'])
    expect(wordsToCheck('[Chorus]\nswet')).toEqual([{ text: 'swet', start: 9, end: 13 }])
  })
})

describe('a word for the personal dictionary', () => {
  it('is one word, trimmed', () => {
    expect(personalWord('  Jobe ')).toBe('Jobe')
    expect(personalWord("Lee-Ann's")).toBe("Lee-Ann's")
  })
  it.each(['', '   ', 'two words', '123', 'a'.repeat(61), '-x'])('refuses %j', (input) => {
    expect(personalWord(input)).toBeNull()
  })
})
