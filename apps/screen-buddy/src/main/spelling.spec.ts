import { chmodSync, existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { bundledDictionary, type LoadDictionary } from './dictionaries'
import { languageFor, runSpelling, type SpellingService } from './spelling'
import { spellingFile } from './spelling-store'

afterEach(() => {
  vi.restoreAllMocks()
})

const newFolder = () => mkdtempSync(join(tmpdir(), 'screen-buddy-spelling-'))

function setUp({ folder = newFolder(), locale = 'en-US', load = bundledDictionary }: { folder?: string; locale?: string; load?: LoadDictionary } = {}) {
  const service: SpellingService = { documentId: 1, ignoredWords: [] }
  const spelling = runSpelling(load, spellingFile(folder), locale, () => service)
  const flagged = async (text: string) => (await spelling.misspellings(text)).map((w) => w.text)
  return { spelling, service, folder, flagged }
}

describe('the spelling engine (12.2)', () => {
  it('finds misspelled words with their place, and offers at most 5 replacements, best first', async () => {
    const { spelling } = setUp()
    expect(await spelling.misspellings('Amzing grace, how swet')).toEqual([
      { text: 'Amzing', start: 0, end: 6 },
      { text: 'swet', start: 18, end: 22 },
    ])
    expect((await spelling.suggest('Amzing'))[0]).toBe('Amazing')
    const many = await spelling.suggest('swet')
    expect(many[0]).toBe('sweet')
    expect(many.length).toBeLessThanOrEqual(5)
  })

  it.each([
    ['archaic hymn words', "thee thou thy hath hast doth o'er e'er ne'er 'twas 'tis whence wretch"],
    ['the same words with curly apostrophes and capitals', 'O’er Ne’er ’Twas ’Tis HATH'],
    ['scripture books', 'Habakkuk Ecclesiastes Philemon Thessalonians Deuteronomy Obadiah Eccl Thess'],
    ['biblical names and places', 'Melchizedek Bartimaeus Gethsemane Capernaum Nebuchadnezzar Zerubbabel Ephrathah'],
    ['church words', 'Hallelujah Emmanuel Ebenezer Selah Maranatha hosanna'],
    ['whole words with apostrophes and hyphens', "wouldn't Pre-Chorus well-known God's Boaz's"],
  ])('never flags %s', async (_what, text) => {
    const { flagged } = setUp()
    expect(await flagged(text)).toEqual([])
  })

  it('flags church words only while "Include church words" is off; names and hymn words stay fine', async () => {
    const { spelling, flagged } = setUp()
    spelling.set({ churchWords: false })
    expect(await flagged('Ebenezer Selah Maranatha Bartimaeus thee')).toEqual(['Ebenezer', 'Selah', 'Maranatha'])
    spelling.set({ churchWords: true })
    expect(await flagged('Ebenezer Selah Maranatha')).toEqual([])
  })

  it('checks a hyphenated word or a possessive as one word and puts only its wrong part right', async () => {
    const { spelling, flagged } = setUp()
    expect(await flagged("Pre-Chrous the wel-known Boazz's")).toEqual(['Pre-Chrous', 'wel-known', "Boazz's"])
    expect(await spelling.suggest('Pre-Chrous')).toContain('Pre-Chorus')
    expect(await spelling.suggest("Boazz's")).toContain("Boaz's")
    expect(await spelling.suggest('woudn’t')).toContain('wouldn’t')
  })

  it('checks 10,000 words well within a second', async () => {
    const { spelling, flagged } = setUp()
    await flagged('warm up')
    const started = performance.now()
    const found = await spelling.misspellings('Amazing grace how swet the sound\n'.repeat(1700))
    expect(found).toHaveLength(1700)
    expect(performance.now() - started).toBeLessThan(1000)
  })
})

const noUk: LoadDictionary = (language) =>
  language === 'en-GB' ? Promise.reject(Object.assign(new Error('secret path'), { code: 'ENOENT' })) : bundledDictionary(language)

describe('languages (12.3, AC 76)', () => {
  it.each([
    ['en-US', 'en-US'], ['en-GB', 'en-GB'], ['en-AU', 'en-GB'], ['en_NZ', 'en-GB'], ['en-CA', 'en-US'], ['es-MX', 'en-US'], ['', 'en-US'],
  ])('a Mac in %j starts with %s', (locale, language) => {
    expect(languageFor(locale)).toBe(language)
  })

  it('follows the chosen language at once, tells listeners, and keeps it for the next start', async () => {
    const { spelling, flagged, folder } = setUp()
    expect(await flagged('colour color')).toEqual(['colour'])
    const heard = new Promise<void>((resolve) => { spelling.onChange(resolve) })
    spelling.set({ language: 'en-GB' })
    await heard
    expect(await flagged('colour color')).toEqual(['color'])
    expect(setUp({ folder }).spelling.view().language).toBe('en-GB')
  })

  it('says which language is unavailable, flags nothing, and recovers when another is chosen', async () => {
    const log = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    const { spelling, flagged } = setUp({ load: noUk, locale: 'en-GB' })
    expect(await flagged('Amzing')).toEqual([])
    expect(await spelling.suggest('Amzing')).toEqual([])
    expect(spelling.view().unavailable).toBe('English (UK)')
    expect(log.mock.calls.flat().join(' ')).toMatch(/dictionary en-GB failed code=ENOENT/)
    expect(log.mock.calls.flat().join(' ')).not.toContain('secret path')
    spelling.set({ language: 'en-US' })
    expect(await flagged('Amzing')).toEqual(['Amzing'])
    expect(spelling.view().unavailable).toBeNull()
  })
})

describe('quiet words (AC 73)', () => {
  it('Ignore lasts until another service opens', async () => {
    const { spelling, service, flagged } = setUp()
    let changes = 0
    await flagged('')
    const off = spelling.onChange(() => changes++)
    spelling.ignore('Kaytlin')
    expect(changes).toBe(1)
    off()
    expect(await flagged('kaytlin Amzing')).toEqual(['Amzing'])
    service.documentId = 2
    expect(await flagged('kaytlin')).toEqual(['kaytlin'])
    spelling.ignore('Amzing')
    expect(await flagged('Amzing')).toEqual([])
    expect(changes).toBe(1)
  })

  it("the service's own ignored words are quiet, whatever their capitals", async () => {
    const { service, flagged } = setUp()
    service.ignoredWords = ['Kaytlin']
    expect(await flagged('KAYTLIN kaytlin')).toEqual([])
  })

  it('Add to dictionary lasts across starts, is offered as a suggestion, and Remove brings the mark back', async () => {
    const { spelling, folder, flagged } = setUp()
    expect(spelling.add(' Kaytlin ')).toBe(true)
    expect(spelling.add('Ashlynne')).toBe(true)
    expect(spelling.add('KAYTLIN')).toBe(true)
    expect(spelling.view().words).toEqual(['Ashlynne', 'Kaytlin'])
    expect(await flagged('kaytlin')).toEqual([])
    expect(await spelling.suggest('Kaytlinn')).toContain('Kaytlin')

    const later = setUp({ folder })
    expect(await later.flagged('Kaytlin Ashlynne')).toEqual([])
    later.spelling.remove('Kaytlin')
    expect(await later.flagged('Kaytlin Ashlynne')).toEqual(['Kaytlin'])
    expect(setUp({ folder }).spelling.view().words).toEqual(['Ashlynne'])
  })

  it('refuses something that is not a word', () => {
    const { spelling } = setUp()
    expect(spelling.add('two words')).toBe(false)
    expect(spelling.view().words).toEqual([])
  })
})

describe('spelling.json', () => {
  it('starts with checking and church words on, in the system language', () => {
    expect(setUp({ locale: 'en-GB' }).spelling.view()).toEqual({ enabled: true, language: 'en-GB', churchWords: true, words: [], unavailable: null })
  })

  it('keeps the switches', () => {
    const { spelling, folder } = setUp()
    spelling.set({ enabled: false, churchWords: false })
    expect(setUp({ folder }).spelling.view()).toMatchObject({ enabled: false, churchWords: false })
  })

  it('drops what does not check out, says so, and keeps the rest', () => {
    const log = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    const folder = newFolder()
    writeFileSync(join(folder, 'spelling.json'), JSON.stringify({ enabled: 'x', language: 'xx', churchWords: false, words: ['Jobe', 7, 'two words'] }))
    expect(setUp({ folder }).spelling.view()).toMatchObject({ enabled: true, language: 'en-US', churchWords: false, words: ['Jobe'] })
    writeFileSync(join(folder, 'spelling.json'), 'null')
    expect(setUp({ folder }).spelling.view()).toMatchObject({ enabled: true, words: [] })
    expect(log).toHaveBeenCalledTimes(2)
  })

  it('sets a damaged file aside with one warn line', () => {
    const log = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    const folder = newFolder()
    writeFileSync(join(folder, 'spelling.json'), '{ "words": ["Jobe"')
    expect(setUp({ folder }).spelling.view().words).toEqual([])
    expect(existsSync(join(folder, 'spelling.json'))).toBe(false)
    expect(readFileSync(join(folder, 'spelling.json.bad'), 'utf8')).toContain('Jobe')
    expect(log).toHaveBeenCalledTimes(1)
  })

  it('never writes over a file it could not read, and says so', () => {
    const log = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    const { spelling, folder } = setUp()
    spelling.add('Kaytlin')
    const file = join(folder, 'spelling.json')
    chmodSync(file, 0o000)
    const locked = setUp({ folder })
    locked.spelling.add('Jobe')
    chmodSync(file, 0o600)
    expect(setUp({ folder }).spelling.view().words).toEqual(['Kaytlin'])
    expect(log.mock.calls.flat().join(' ')).toMatch(/spelling-read failed code=EACCES.*spelling-write failed/)
  })

  it('says so when the words cannot be written, and keeps them for this run', async () => {
    const log = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    const { spelling, folder, flagged } = setUp()
    chmodSync(folder, 0o500)
    spelling.add('Kaytlin')
    chmodSync(folder, 0o700)
    expect(log.mock.calls.flat().join(' ')).toMatch(/spelling-write failed code=EACCES/)
    expect(await flagged('Kaytlin')).toEqual([])
  })
})

describe('best suggestion first (12.2)', () => {
  it.each([['teh', 'the'], ['thier', 'their'], ['lrod', 'lord'], ['wrech', 'wretch'], ['grase', 'grace'], ['prase', 'praise'], ['heven', 'heaven'], ['swet', 'sweet']])('%s is %s', async (wrong, right) => {
    const { spelling } = setUp()
    expect((await spelling.suggest(wrong))[0]).toBe(right)
  })

  it('a very long run of letters gets no suggestions, so it cannot hold up the show', async () => {
    const { spelling } = setUp()
    expect(await spelling.suggest('xqzkjv'.repeat(5000))).toEqual([])
  })
})
