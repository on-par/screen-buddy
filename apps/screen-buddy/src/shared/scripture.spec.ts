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
  it('reads every book by its full name and each abbreviation', () => {
    const written: [string, string][] = [
      ['Genesis 1:1', 'Genesis 1:1'],
      ['Gen 1:1', 'Genesis 1:1'],
      ['Gn 1:1', 'Genesis 1:1'],
      ['Exodus 1:1', 'Exodus 1:1'],
      ['Exod 1:1', 'Exodus 1:1'],
      ['Exo 1:1', 'Exodus 1:1'],
      ['Ex 1:1', 'Exodus 1:1'],
      ['Leviticus 1:1', 'Leviticus 1:1'],
      ['Lev 1:1', 'Leviticus 1:1'],
      ['Lv 1:1', 'Leviticus 1:1'],
      ['Numbers 1:1', 'Numbers 1:1'],
      ['Num 1:1', 'Numbers 1:1'],
      ['Nm 1:1', 'Numbers 1:1'],
      ['Deuteronomy 1:1', 'Deuteronomy 1:1'],
      ['Deut 1:1', 'Deuteronomy 1:1'],
      ['Dt 1:1', 'Deuteronomy 1:1'],
      ['Joshua 1:1', 'Joshua 1:1'],
      ['Josh 1:1', 'Joshua 1:1'],
      ['Judges 1:1', 'Judges 1:1'],
      ['Judg 1:1', 'Judges 1:1'],
      ['Jdg 1:1', 'Judges 1:1'],
      ['Ruth 1:1', 'Ruth 1:1'],
      ['Rth 1:1', 'Ruth 1:1'],
      ['1 Samuel 1:1', '1 Samuel 1:1'],
      ['1 Sam 1:1', '1 Samuel 1:1'],
      ['2 Samuel 1:1', '2 Samuel 1:1'],
      ['2 Sam 1:1', '2 Samuel 1:1'],
      ['1 Kings 1:1', '1 Kings 1:1'],
      ['1 Kgs 1:1', '1 Kings 1:1'],
      ['2 Kings 1:1', '2 Kings 1:1'],
      ['2 Kgs 1:1', '2 Kings 1:1'],
      ['1 Chronicles 1:1', '1 Chronicles 1:1'],
      ['1 Chron 1:1', '1 Chronicles 1:1'],
      ['1 Chr 1:1', '1 Chronicles 1:1'],
      ['2 Chronicles 1:1', '2 Chronicles 1:1'],
      ['2 Chron 1:1', '2 Chronicles 1:1'],
      ['2 Chr 1:1', '2 Chronicles 1:1'],
      ['Ezra 1:1', 'Ezra 1:1'],
      ['Ezr 1:1', 'Ezra 1:1'],
      ['Nehemiah 1:1', 'Nehemiah 1:1'],
      ['Neh 1:1', 'Nehemiah 1:1'],
      ['Esther 1:1', 'Esther 1:1'],
      ['Esth 1:1', 'Esther 1:1'],
      ['Est 1:1', 'Esther 1:1'],
      ['Job 1:1', 'Job 1:1'],
      ['Psalms 1:1', 'Psalm 1:1'],
      ['Psalm 1:1', 'Psalm 1:1'],
      ['Psa 1:1', 'Psalm 1:1'],
      ['Pss 1:1', 'Psalm 1:1'],
      ['Ps 1:1', 'Psalm 1:1'],
      ['Proverbs 1:1', 'Proverbs 1:1'],
      ['Prov 1:1', 'Proverbs 1:1'],
      ['Prv 1:1', 'Proverbs 1:1'],
      ['Ecclesiastes 1:1', 'Ecclesiastes 1:1'],
      ['Eccles 1:1', 'Ecclesiastes 1:1'],
      ['Eccl 1:1', 'Ecclesiastes 1:1'],
      ['Ecc 1:1', 'Ecclesiastes 1:1'],
      ['Song of Solomon 1:1', 'Song of Solomon 1:1'],
      ['Song of Songs 1:1', 'Song of Solomon 1:1'],
      ['Song 1:1', 'Song of Solomon 1:1'],
      ['Isaiah 1:1', 'Isaiah 1:1'],
      ['Isa 1:1', 'Isaiah 1:1'],
      ['Jeremiah 1:1', 'Jeremiah 1:1'],
      ['Jer 1:1', 'Jeremiah 1:1'],
      ['Lamentations 1:1', 'Lamentations 1:1'],
      ['Lam 1:1', 'Lamentations 1:1'],
      ['Ezekiel 1:1', 'Ezekiel 1:1'],
      ['Ezek 1:1', 'Ezekiel 1:1'],
      ['Eze 1:1', 'Ezekiel 1:1'],
      ['Daniel 1:1', 'Daniel 1:1'],
      ['Dan 1:1', 'Daniel 1:1'],
      ['Hosea 1:1', 'Hosea 1:1'],
      ['Hos 1:1', 'Hosea 1:1'],
      ['Joel 1:1', 'Joel 1:1'],
      ['Amos 1:1', 'Amos 1:1'],
      ['Obadiah 1:1', 'Obadiah 1:1'],
      ['Obad 1:1', 'Obadiah 1:1'],
      ['Jonah 1:1', 'Jonah 1:1'],
      ['Jon 1:1', 'Jonah 1:1'],
      ['Micah 1:1', 'Micah 1:1'],
      ['Mic 1:1', 'Micah 1:1'],
      ['Nahum 1:1', 'Nahum 1:1'],
      ['Nah 1:1', 'Nahum 1:1'],
      ['Habakkuk 1:1', 'Habakkuk 1:1'],
      ['Hab 1:1', 'Habakkuk 1:1'],
      ['Zephaniah 1:1', 'Zephaniah 1:1'],
      ['Zeph 1:1', 'Zephaniah 1:1'],
      ['Haggai 1:1', 'Haggai 1:1'],
      ['Hag 1:1', 'Haggai 1:1'],
      ['Zechariah 1:1', 'Zechariah 1:1'],
      ['Zech 1:1', 'Zechariah 1:1'],
      ['Malachi 1:1', 'Malachi 1:1'],
      ['Mal 1:1', 'Malachi 1:1'],
      ['Matthew 1:1', 'Matthew 1:1'],
      ['Matt 1:1', 'Matthew 1:1'],
      ['Mt 1:1', 'Matthew 1:1'],
      ['Mark 1:1', 'Mark 1:1'],
      ['Mk 1:1', 'Mark 1:1'],
      ['Luke 1:1', 'Luke 1:1'],
      ['Lk 1:1', 'Luke 1:1'],
      ['John 1:1', 'John 1:1'],
      ['Jn 1:1', 'John 1:1'],
      ['Acts 1:1', 'Acts 1:1'],
      ['Romans 1:1', 'Romans 1:1'],
      ['Rom 1:1', 'Romans 1:1'],
      ['1 Corinthians 1:1', '1 Corinthians 1:1'],
      ['1 Cor 1:1', '1 Corinthians 1:1'],
      ['2 Corinthians 1:1', '2 Corinthians 1:1'],
      ['2 Cor 1:1', '2 Corinthians 1:1'],
      ['Galatians 1:1', 'Galatians 1:1'],
      ['Gal 1:1', 'Galatians 1:1'],
      ['Ephesians 1:1', 'Ephesians 1:1'],
      ['Eph 1:1', 'Ephesians 1:1'],
      ['Philippians 1:1', 'Philippians 1:1'],
      ['Phil 1:1', 'Philippians 1:1'],
      ['Colossians 1:1', 'Colossians 1:1'],
      ['Col 1:1', 'Colossians 1:1'],
      ['1 Thessalonians 1:1', '1 Thessalonians 1:1'],
      ['1 Thess 1:1', '1 Thessalonians 1:1'],
      ['2 Thessalonians 1:1', '2 Thessalonians 1:1'],
      ['2 Thess 1:1', '2 Thessalonians 1:1'],
      ['1 Timothy 1:1', '1 Timothy 1:1'],
      ['1 Tim 1:1', '1 Timothy 1:1'],
      ['2 Timothy 1:1', '2 Timothy 1:1'],
      ['2 Tim 1:1', '2 Timothy 1:1'],
      ['Titus 1:1', 'Titus 1:1'],
      ['Philemon 1:1', 'Philemon 1:1'],
      ['Phlm 1:1', 'Philemon 1:1'],
      ['Hebrews 1:1', 'Hebrews 1:1'],
      ['Heb 1:1', 'Hebrews 1:1'],
      ['James 1:1', 'James 1:1'],
      ['Jas 1:1', 'James 1:1'],
      ['1 Peter 1:1', '1 Peter 1:1'],
      ['1 Pet 1:1', '1 Peter 1:1'],
      ['2 Peter 1:1', '2 Peter 1:1'],
      ['2 Pet 1:1', '2 Peter 1:1'],
      ['1 John 1:1', '1 John 1:1'],
      ['1 Jn 1:1', '1 John 1:1'],
      ['2 John 1:1', '2 John 1:1'],
      ['2 Jn 1:1', '2 John 1:1'],
      ['3 John 1:1', '3 John 1:1'],
      ['3 Jn 1:1', '3 John 1:1'],
      ['Jude 1:1', 'Jude 1:1'],
      ['Revelation 1:1', 'Revelation 1:1'],
      ['Rev 1:1', 'Revelation 1:1'],
    ]
    expect(written.map(([w]) => refs(w)[0] ?? w)).toEqual(written.map(([, c]) => c))
  })
})
