import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { activityLog, redact, type NewEntry } from './activity'

const DAY = 24 * 60 * 60 * 1000
const START = Date.parse('2026-12-20T10:00:00Z')
let folder = ''
let time = START
const now = () => time
const entry = (summary: string, more: Partial<NewEntry> = {}): NewEntry =>
  ({ actor: { kind: 'assistant', name: 'Assistant' }, action: 'add_text_item', summary, result: 'done', ...more })
const reopen = () => activityLog(folder, now)

beforeEach(() => {
  vi.useFakeTimers()
  folder = mkdtempSync(join(tmpdir(), 'sb-activity-'))
  time = START
})
afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
})

describe('activity log', () => {
  it('keeps its entries across launches', () => {
    const log = reopen()
    log.add(entry('Added a slide', { inputs: { title: 'Welcome' } }))
    log.flush()
    expect(reopen().entries()).toMatchObject([{ summary: 'Added a slide', at: START, result: 'done', inputs: '{"title":"Welcome"}' }])
  })

  it('writes by itself a moment after a change', () => {
    reopen().add(entry('One'))
    vi.advanceTimersByTime(1000)
    expect(reopen().entries()).toHaveLength(1)
  })

  it('gives new entries new ids after a relaunch', () => {
    const log = reopen()
    const first = log.add(entry('One'))
    log.flush()
    expect(reopen().add(entry('Two'))).not.toBe(first)
  })

  it('keeps the newest 500', () => {
    const log = reopen()
    for (let i = 1; i <= 510; i++) log.add(entry(`n${i}`))
    const kept = log.entries()
    expect(kept).toHaveLength(500)
    expect([kept[0]?.summary, kept.at(-1)?.summary]).toEqual(['n11', 'n510'])
  })

  it('drops what is older than 30 days, also when it was saved', () => {
    const log = reopen()
    log.add(entry('Old'))
    time += 29 * DAY
    log.add(entry('Newer'))
    log.flush()
    time += 2 * DAY
    expect(log.entries().map((e) => e.summary)).toEqual(['Newer'])
    expect(reopen().entries().map((e) => e.summary)).toEqual(['Newer'])
  })

  it('takes what is too old out of the file at the next launch, also when nothing new happens', () => {
    const log = reopen()
    log.add(entry('Old words'))
    log.flush()
    time += 31 * DAY
    reopen()
    vi.advanceTimersByTime(1000)
    expect(readFileSync(join(folder, 'activity.json'), 'utf8')).toBe('[]')
  })

  it('settles a waiting entry, and one still waiting when the app quit has expired', () => {
    const log = reopen()
    const allowed = log.add(entry('A', { result: 'waiting' }))
    log.add(entry('B', { result: 'waiting' }))
    log.settle(allowed, 'failed', 'in_use', 'On screen')
    expect(log.entries()[0]).toMatchObject({ result: 'failed', errorCode: 'in_use', detail: 'On screen' })
    log.flush()
    expect(reopen().entries().map((e) => e.result)).toEqual(['failed', 'expired'])
  })

  it('starts empty with a warning when the file is damaged, and drops entries that do not check out', () => {
    const warned = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    writeFileSync(join(folder, 'activity.json'), '{nope')
    expect(reopen().entries()).toEqual([])
    expect(warned).toHaveBeenCalledOnce()
    writeFileSync(join(folder, 'activity.json'), JSON.stringify([{ id: 'a1', summary: 'Private words' }]))
    expect(reopen().entries()).toEqual([])
    expect(warned).toHaveBeenLastCalledWith(expect.stringMatching(/dropped=1 code=BAD_ENTRY$/))
  })

  it('tells listeners about each change until they leave', () => {
    const log = reopen()
    let heard = 0
    const off = log.onChange(() => heard++)
    log.add(entry('One'))
    off()
    log.add(entry('Two'))
    expect(heard).toBe(1)
  })
})

const saved = (rows: unknown) => {
  writeFileSync(join(folder, 'activity.json'), JSON.stringify(rows))
  return reopen()
}

describe('a saved log', () => {
  const good = { id: 'a7', at: START, actor: { kind: 'assistant', name: 'Assistant' }, action: 'next', summary: 'S', result: 'done', errorCode: null, detail: null, inputs: '' }
  it.each(['done', 'denied', 'expired', 'failed', 'refused', 'undone', 'discarded'])('keeps a %s row, and numbers on from it', (result) => {
    const log = saved([{ ...good, result }])
    expect(log.entries()).toEqual([{ ...good, result }])
    expect(log.add(entry('Next'))).toBe('a8')
  })

  it.each(['client', 'operator'])('keeps a row of a %s', (kind) => {
    expect(saved([{ ...good, actor: { kind, name: 'x' }, errorCode: 'c', detail: 'd' }]).entries()).toHaveLength(1)
  })

  it('ends a proposal that was still open', () => {
    expect(saved([{ ...good, result: 'proposed' }]).entries()).toMatchObject([{ result: 'expired' }])
  })

  it.each([
    { id: 1 }, { at: 'x' }, { actor: null }, { actor: { kind: 'robot', name: 'x' } }, { actor: { kind: 'client' } }, { action: 1 }, { summary: 1 },
    { result: 'maybe' }, { errorCode: 1 }, { detail: 1 }, { inputs: 1 },
  ])('drops only the row with %j', (bad) => {
    expect(saved([{ ...good, ...bad }, good, 5]).entries()).toEqual([good])
  })

  it('that is no list, or can\'t be written, is one warning and not a crash', () => {
    const lines: string[] = []
    vi.spyOn(console, 'warn').mockImplementation((line: string) => void lines.push(line))
    const log = saved({ rows: [] })
    expect(log.entries()).toEqual([])
    folder = join(folder, 'gone')
    const lost = reopen()
    lost.add(entry('Secret words'))
    lost.flush()
    expect(lines).toHaveLength(2)
    expect(lines.join()).not.toContain('Secret words')
    expect(lost.entries()).toHaveLength(1)
  })

  it('that is not there yet is no problem', () => {
    const warned = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    expect(reopen().entries()).toEqual([])
    expect(warned).not.toHaveBeenCalled()
  })
})

describe('secrets in the log', () => {
  it.each([
    ['Bearer abc.def~ghij', 'abc.def'], ['bearer   abcdefgh', 'abcdefgh'], ['api key = "zzyyxxww"', 'zzyyxx'], ['API_KEY:zzyyxxww', 'zzyyxx'], ['apikey: zzyyxxww', 'zzyyxx'],
    ['"token": "zzyyxxww"', 'zzyyxx'], ['secret=zzyyxxww', 'zzyyxx'], ['key-abcdefgh', 'abcdefgh'], ['ghp_abcdefgh', 'abcdefgh'], [`hash ${'a1'.repeat(16)} end`, 'a1a1'],
  ])('hides %s', (text, secret) => {
    expect(redact(text)).not.toContain(secret)
    expect(redact(`before ${text}`)).toContain('before')
  })

  it.each(['The bearer of good news', 'My secret place', 'token of love', 'a'.repeat(40), '1'.repeat(40), 'verse-1 chorus-2'])('leaves %s alone', (text) => {
    expect(redact(text)).toBe(text)
  })

  it('marks where a long text was cut, and leaves one that fits whole', () => {
    expect(redact('la '.repeat(200))).toBe('la '.repeat(200))
    expect(redact(`${'la '.repeat(200)}x`)).not.toContain('x')
    expect(redact(`${'la '.repeat(200)}x`).length).toBe(601)
  })

  // Made up, in the shape of each provider's keys.
  const secrets = ['sk-ant-api03-AAAAbbbb1111cccc2222', 'sk-proj-abcDEF123456_7890-xyz', 'xai-abcdef0123456789ABCDEF', 'q7Zk2mN8pR4tV6xB1cD3fG5hJ9kL0wS2aE4yU6iO8']

  it.each(secrets)('never stores %s, wherever it turns up', (secret) => {
    const log = reopen()
    log.add(entry(`Renamed to ${secret}`, { actor: { kind: 'client', name: secret }, action: secret, inputs: { text: `my key is ${secret}` }, detail: `failed with ${secret}` }))
    log.settle(log.add(entry('Next', { result: 'waiting' })), 'failed', 'internal', `Bearer ${secret}`)
    log.flush()
    const path = join(folder, 'activity.json')
    expect(existsSync(path)).toBe(true)
    expect(readFileSync(path, 'utf8')).not.toContain(secret)
    expect(JSON.stringify(log.entries())).not.toContain(secret)
  })

  it('hides a labelled password and leaves ordinary words alone', () => {
    expect(redact('password: hunter2hunter2')).not.toContain('hunter2')
    const lyric = 'Amazing grace! How sweet the sound, that saved a wretch like me'
    expect(redact(lyric)).toBe(lyric)
  })

  it.each([
    ['after a line break', 'Wifi for tonight\npassword: hunter22'],
    ['after a line break, as a header', 'Use this\nBearer hunter22hunter'],
    ['in quotes', 'password: "hunter22"'],
    ['in pasted JSON', '{"token":"hunter22"}'],
  ])('hides a secret in the inputs %s', (_, text) => {
    const log = reopen()
    log.add(entry('Notes', { inputs: { text, more: [{ text }] } }))
    expect(log.entries()[0]?.inputs).toContain('[hidden]')
    expect(log.entries()[0]?.inputs).not.toContain('hunter22')
  })

  it('a huge input does not hold up the show', () => {
    const started = performance.now()
    redact('a-'.repeat(50_000))
    expect(performance.now() - started).toBeLessThan(200)
  })

  it('keeps long inputs short', () => {
    expect(redact('la '.repeat(1000)).length).toBeLessThan(700)
  })
})
