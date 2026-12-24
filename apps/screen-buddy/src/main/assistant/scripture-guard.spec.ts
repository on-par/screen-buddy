import { describe, expect, it } from 'vitest'
import type { TextItem } from '../../shared/model'
import { looksLikeScripture, mayRewrite, scriptureSlides } from './scripture-guard'

const item = (title: string, slides: { lines: string[]; reference?: string }[]): TextItem => ({
  kind: 'text', id: 'text-1', title, themeId: 'deep', arrangement: ['s'],
  sections: [{ id: 's', name: 'Text', slides: slides.map(({ lines, reference }, i) => ({ id: `s-${i + 1}`, content: { type: 'text', lines }, edited: false, ...(reference && { reference }) })) }],
})

describe('the assistant never writes Bible text', () => {
  it.each([
    ['a well known verse with no reference', 'For God so loved the world, that he gave his only begotten Son'],
    ['the same verse broken over lines and in capitals', 'FOR GOD\nSO LOVED\nTHE WORLD'],
    ['a verse hidden with invisible characters', 'For G\u200Bod so lo\u200Dved the world'],
    ['a verse with curly quotes and odd spacing', '“For  God—so loved—the world”'],
    ['a verse beside its reference', 'The LORD is good, a refuge in times of trouble. He cares for those who trust in him. Nahum 1:7'],
    ['a short verse with the reference after it', 'God is love (1 John 4:8)'],
    ['a short quoted verse', 'Romans 12:12 “Be joyful in hope”'],
    ['an abbreviated reference', 'Nah 1:7 The Lord is good, a stronghold in the day of trouble'],
    ['numbered verses with no book named', '3 Consider it pure joy, my brothers and sisters, 4 Because you know that the testing of your faith'],
    ['a whole chapter under its name', 'Psalm 121\nMy help comes from him who made heaven and earth, he will not let your foot slip or slumber'],
    ['a paraphrase with a reference', 'Basically Jesus says do not worry about what you will eat, Matthew 6:25'],
  ])('refuses %s', (_, text) => {
    expect(looksLikeScripture(text)).toBe(true)
  })

  it.each([
    ['a reference alone', 'John 3:16-18'],
    ['a reading announced', 'Our Scripture reading today is from John 3:16-18'],
    ['a sermon title with its passage', 'Living in Hope\nRomans 8:18-25'],
    ['a chapter as a heading', 'Psalm 23'],
    ['an announcement with numbers', 'Potluck at 12 in the hall. Bring 2 dishes and 3 friends to share with everyone'],
    ['a public domain hymn', 'Amazing grace! How sweet the sound\nThat saved a wretch like me!'],
    ['plain sermon points', 'Grace changes how we treat people.\nHope changes how we wait.'],
  ])('allows %s', (_, text) => {
    expect(looksLikeScripture(text)).toBe(false)
  })

  it('refuses a verse whose reference is only in the title', () => {
    const verse = 'The Lord is good, a refuge in times of trouble'
    expect(looksLikeScripture(verse)).toBe(false)
    expect(looksLikeScripture(verse, { label: 'Nahum 1:7' })).toBe(true)
  })

  it('refuses prose that answers a request for scripture, even with no sign of the passage on it', () => {
    const verse = 'The Lord is good, a refuge in times of trouble'
    expect(looksLikeScripture(verse, { request: 'Put Nahum 1:7 on a slide' })).toBe(true)
    expect(looksLikeScripture(verse, { request: 'add a bible verse about trouble' })).toBe(true)
    expect(looksLikeScripture('Welcome to church, we are glad you are here', { request: 'Add a welcome slide' })).toBe(false)
  })
})

describe('slides that already hold scripture', () => {
  const imported = item('Reading', [
    { lines: ['Consider it pure joy, my brothers and sisters'], reference: 'James 1:2' },
    { lines: ['Please stand'] },
  ])

  it('are found by the reference an import put on them', () => {
    expect(scriptureSlides(imported).map((s) => s.id)).toEqual(['s-1'])
  })

  it('cannot be reworded, though their lines can be broken differently', () => {
    expect(mayRewrite(imported, 's-1', ['Consider it great joy, my friends'], '')).toBe(false)
    expect(mayRewrite(imported, 's-1', ['Consider it pure joy,', 'my brothers and sisters'], '')).toBe(true)
  })

  it('cannot be blanked into other text either', () => {
    expect(mayRewrite(imported, 's-1', ['Please sit'], '')).toBe(false)
  })

  it('leave the other slides of the item editable', () => {
    expect(mayRewrite(imported, 's-2', ['Please be seated'], '')).toBe(true)
  })

  it('are found from the item title when nothing marks them', () => {
    const typed = item('James 1:2-4', [{ lines: ['Consider it pure joy, my brothers and sisters, whenever you face trials'] }])
    expect(mayRewrite(typed, 's-1', ['Consider it hard work'], '')).toBe(false)
  })

  it('a plain slide cannot be turned into scripture', () => {
    const plain = item('Welcome', [{ lines: ['Good morning'] }])
    expect(mayRewrite(plain, 's-1', ['For God so loved the world'], '')).toBe(false)
    expect(mayRewrite(plain, 's-1', ['The Lord is good, a refuge in trouble'], 'change it to Nahum 1:7')).toBe(false)
    expect(mayRewrite(plain, 's-1', ['Good evening'], '')).toBe(true)
  })
})

describe('what the operator asked for', () => {
  // Psalm 100, in public domain words that are on no list of well known verses.
  const verse = 'Make a joyful noise unto the Lord, all ye lands. Serve the Lord with gladness'

  it.each([
    'put psalm 100 on a slide',
    'show me Psalm 100\nwhat title would you use?\nyes, add it',
    'add the Beatitudes',
    'a verse from romans please',
    'add a scripture about joy',
  ])('counts: %s', (request) => {
    expect(looksLikeScripture(verse, { request })).toBe(true)
    expect(looksLikeScripture(verse, { request, label: 'Praise', song: true })).toBe(true)
  })

  it.each([
    ['the topic of a sermon', 'The sermon is on John 4:1-26. Add a potluck announcement'],
    ['verses of a song', 'Add the verses from Amazing Grace'],
    ['a time of day', 'Tell people to meet James 7:00 pm'],
  ])('is not scripture when it is %s', (_, request) => {
    expect(looksLikeScripture('Join us after church for lunch and bring a dish to share with everyone', { request })).toBe(false)
  })

  it('lets a song through that the operator named beside a passage, but not one that carries the passage', () => {
    const request = 'Add Holy Night and put up Psalm 100'
    const lyrics = 'O holy night the stars are brightly shining, it is the night of our dear birth'
    expect(looksLikeScripture(lyrics, { request, label: 'Holy Night', song: true })).toBe(false)
    expect(looksLikeScripture(verse, { request, label: 'Psalm 100', song: true })).toBe(true)
  })

  it('lets the operator\'s own words through', () => {
    const words = 'Lunch in the hall after the second service today'
    expect(looksLikeScripture(words, { request: `Reading is Psalm 100. Also add: ${words}` })).toBe(false)
  })
})

describe('ordinary text that only looks like scripture', () => {
  it('a time after a name is not a verse', () => {
    expect(looksLikeScripture('Meet James 7:00 pm at the church office for volunteer training and lunch')).toBe(false)
  })

  it('a named hymn may have numbered verses; the same numbers on a plain text item may not', () => {
    const hymn = '1 Amazing grace how sweet the sound\n2 Twas grace that taught my heart to fear'
    expect(looksLikeScripture(hymn, { request: 'add Amazing Grace', label: 'Amazing Grace', song: true })).toBe(false)
    expect(looksLikeScripture(hymn, { label: 'Reading' })).toBe(true)
  })
})

it('a verse cannot be put in a few words at a time', () => {
  const half = item('Welcome', [{ lines: ['For God so'] }, { lines: ['Please stand'] }])
  expect(mayRewrite(half, 's-2', ['loved the world'], '')).toBe(false)
  expect(mayRewrite(half, 's-2', ['Please sit'], '')).toBe(true)
})
