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
    writeFileSync(join(folder, 'activity.json'), JSON.stringify([{ id: 'a1' }]))
    expect(reopen().entries()).toEqual([])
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

describe('secrets in the log', () => {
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

  it('a huge input does not hold up the show', () => {
    const started = performance.now()
    redact('a-'.repeat(50_000))
    expect(performance.now() - started).toBeLessThan(200)
  })

  it('keeps long inputs short', () => {
    expect(redact('la '.repeat(1000)).length).toBeLessThan(700)
  })
})
