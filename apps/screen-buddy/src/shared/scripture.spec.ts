import { describe, expect, it } from 'vitest'
import { findReferences, quotedText, referenceLine } from './scripture'

const refs = (text: string) => findReferences(text).map((r) => r.text)

describe('scripture references (spec 9.4, AC 63)', () => {
  it('finds the AC 63 references in canonical form', () => {
    expect(refs('Ephesians 2:8')).toEqual(['Ephesians 2:8'])
    expect(refs('Eph 2:8-9')).toEqual(['Ephesians 2:8–9'])
    expect(refs('1 Cor 13:4–7')).toEqual(['1 Corinthians 13:4–7'])
    expect(refs('I Cor 13:4')).toEqual(['1 Corinthians 13:4'])
    expect(refs('John 3:16')).toEqual(['John 3:16'])
    expect(refs('Psalm 23')).toEqual(['Psalm 23'])
  })

  it('needs a verse for books that are also ordinary words', () => {
    expect(refs('Mark 4')).toEqual([])
    expect(refs('Mark 4:9')).toEqual(['Mark 4:9'])
    for (const word of ['Job 3', 'Acts 2', 'Ruth 1', 'Numbers 6', 'Judges 4', '1 Kings 3', 'Amos 5', 'Song 2']) expect(refs(word)).toEqual([])
    expect(refs('Acts 2:38')).toEqual(['Acts 2:38'])
    expect(refs('Song of Solomon 2')).toEqual(['Song of Solomon 2'])
  })

  it('reads abbreviations with or without a period, numbered books written three ways, and ranges and lists', () => {
    expect(refs('Gen. 1:1, Ps 46:10, Psa 91:1, Prov 3:5-6')).toEqual(['Genesis 1:1', 'Psalm 46:10', 'Psalm 91:1', 'Proverbs 3:5–6'])
    expect(refs('Isa 40:31; Matt 5:3; Mt 6:33; Rom 8:28; Rev 21:4')).toEqual([
      'Isaiah 40:31', 'Matthew 5:3', 'Matthew 6:33', 'Romans 8:28', 'Revelation 21:4',
    ])
    expect(refs('1Cor 13:13 and II Tim 3:16 and 3 John 1:2')).toEqual(['1 Corinthians 13:13', '2 Timothy 3:16', '3 John 1:2'])
    expect(refs('John 3:16, 18')).toEqual(['John 3:16, 18'])
    expect(refs('John 3:16-4:2')).toEqual(['John 3:16–4:2'])
    expect(refs('Exod 20:1 – 3')).toEqual(['Exodus 20:1–3'])
  })

  it('needs a capital first letter, a known book and a whole number', () => {
    expect(refs('john 3:16')).toEqual([])
    expect(refs('i Cor 13:4')).toEqual([])
    expect(refs('Cor 13:4')).toEqual([])
    expect(refs('Johnny 3:16')).toEqual([])
    expect(refs('John 3:16a')).toEqual([])
    expect(refs('Psalm 23 is loved')).toEqual(['Psalm 23'])
    expect(refs('Gen 1')).toEqual([])
  })

  it('gives where each reference is', () => {
    expect(findReferences('as Paul wrote in Romans 8:28, all things')).toEqual([{ text: 'Romans 8:28', start: 17, end: 28 }])
  })

  it('reads a line that is a reference alone or a reference and its quoted text', () => {
    expect(referenceLine('John 3:16')).toEqual({ reference: 'John 3:16', quote: null })
    expect(referenceLine('John 3:16.')).toEqual({ reference: 'John 3:16', quote: null })
    expect(referenceLine('John 3:16 "For God so loved the world"')).toEqual({ reference: 'John 3:16', quote: 'For God so loved the world' })
    expect(referenceLine('Eph 2:8 – “For by grace you have been saved”.')).toEqual({ reference: 'Ephesians 2:8', quote: 'For by grace you have been saved' })
    expect(referenceLine('John 3:16 says God loves')).toBeNull()
    expect(referenceLine('Read John 3:16')).toBeNull()
    expect(quotedText('“Be still.”')).toBe('Be still.')
    expect(quotedText('Be still')).toBeNull()
  })
})
