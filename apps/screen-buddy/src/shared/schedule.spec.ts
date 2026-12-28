import { describe, expect, it } from 'vitest'
import { isScheduleInput, localDate, momentOf, occurrences, whenText, type ScheduleInput } from './schedule'

const CHICAGO = 'America/Chicago'
const utc = (at: number) => new Date(at).toISOString().slice(0, 16)
const weekly = (rest: Partial<ScheduleInput> = {}): ScheduleInput => ({ run: { do: 'show_item', itemId: 'a' }, time: '08:30', timeZone: CHICAGO, repeat: { weekdays: [0] }, ...rest })
const first = (event: ScheduleInput, after: string, count = 3) => {
  const list: string[] = []
  for (const { date, at } of occurrences(event, Date.parse(after))) if (list.push(`${date} ${utc(at)}`) >= count) break
  return list
}
const text = (event: ScheduleInput) => whenText(event).replaceAll('\u202f', ' ')

describe('local times', () => {
  it('keep their hour on both sides of a clock change', () => {
    expect(first(weekly(), '2026-03-01T14:30:00Z')).toEqual(['2026-03-08 2026-03-08T13:30', '2026-03-15 2026-03-15T13:30', '2026-03-22 2026-03-22T13:30'])
    expect(first(weekly(), '2026-03-01T14:29:59Z', 1)).toEqual(['2026-03-01 2026-03-01T14:30'])
  })

  it('that the clocks jump over move on by the jump, and ones that come twice mean the first', () => {
    expect(utc(momentOf('2026-03-08', '02:30', CHICAGO))).toBe('2026-03-08T08:30') // 3:30 in summer time
    expect(utc(momentOf('2026-11-01', '01:30', CHICAGO))).toBe('2026-11-01T06:30')
    expect(first(weekly({ time: '01:30' }), '2026-11-01T06:30:00Z', 1)).toEqual(['2026-11-08 2026-11-08T07:30'])
    expect(utc(momentOf('2026-10-04', '02:15', 'Australia/Lord_Howe'))).toBe('2026-10-03T15:45') // A half-hour jump
  })

  it('belong to the day it is there', () => {
    expect(localDate(Date.parse('2026-12-28T03:00:00Z'), CHICAGO)).toBe('2026-12-27')
    expect(first(weekly({ timeZone: 'Pacific/Auckland' }), '2026-12-26T00:00:00Z', 1)).toEqual(['2026-12-27 2026-12-26T19:30'])
    expect(utc(momentOf('2026-12-27', '08:30'))).toBe(utc(new Date(2026, 11, 27, 8, 30).getTime())) // This Mac's own time
  })

  it('stop after the end date, and a one-time action comes once', () => {
    const days = weekly({ repeat: { weekdays: [0, 3], until: '2026-12-30' } })
    expect(first(days, '2026-12-26T00:00:00Z').map((o) => o.slice(0, 10))).toEqual(['2026-12-27', '2026-12-30'])
    expect(first(weekly({ repeat: { on: '2026-12-27' } }), '2026-12-01T00:00:00Z')).toEqual(['2026-12-27 2026-12-27T14:30'])
    expect(first(weekly({ repeat: { on: '2026-12-27' } }), '2026-12-27T14:30:00Z')).toEqual([])
  })
})

describe('what a scheduled action may be', () => {
  it.each<[string, unknown]>([
    ['no such time', weekly({ time: '24:00' })],
    ['a loose time', weekly({ time: '8:30' })],
    ['no such date', weekly({ repeat: { on: '2026-02-30' } })],
    ['no such weekday', weekly({ repeat: { weekdays: [7] } })],
    ['a bad end date', weekly({ repeat: { weekdays: [0], until: 'soon' } })],
    ['no such zone', weekly({ timeZone: 'Mars/Base' })],
    ['a zone that is no text', { ...weekly(), timeZone: 5 }],
    ['a bad skipped date', weekly({ skip: ['x'] })],
    ['going live', { ...weekly(), run: { do: 'go_live' } }],
    ['another macro step', { ...weekly(), run: { do: 'clear', layer: 'all' } }],
    ['a macro without its id', { ...weekly(), run: { do: 'macro' } }],
    ['nothing', null],
  ])('refuses %s', (_, event) => expect(isScheduleInput(event)).toBe(false))

  it('says when, in words', () => {
    expect(text(weekly({ timeZone: 'America/New_York' }))).toBe('Sundays at 8:30 AM (America/New York)')
    const { timeZone: _mac, ...local } = weekly()
    expect(text({ ...local, repeat: { weekdays: [0, 3], until: '2026-12-30' } })).toBe('Sun, Wed at 8:30 AM until Wed, Dec 30')
    expect(text({ ...local, repeat: { weekdays: [0, 1, 2, 3, 4, 5, 6] } })).toBe('Every day at 8:30 AM')
    expect(text({ ...local, time: '18:05', repeat: { on: '2026-12-27' } })).toBe('Sun, Dec 27 at 6:05 PM')
    expect(isScheduleInput(local) && isScheduleInput(weekly({ skip: ['2026-12-27'] }))).toBe(true)
  })
})
