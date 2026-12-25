import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { MacroStep } from '../shared/macro'
import type { DisplayInfo, Service, Snapshot } from '../shared/model'
import type { ScheduleInput, ScheduleRecord } from '../shared/schedule'
import { FakeDisplays } from './fake-displays'
import { callTool } from './mcp-tools'
import { runShow, type Show } from './outputs'
import { workspaceFiles } from './saved'
import { fileText, parseFile } from './service-file'
import { emptyService } from './songs'

const laptop: DisplayInfo = { id: '1', label: 'Built-in', bounds: { x: 0, y: 0, width: 1512, height: 982 } }
const SUNDAY = '2026-12-27'
const clockTo = (hours: number, minutes = 0, seconds = 0, day = 27) => vi.setSystemTime(new Date(2026, 11, day, hours, minutes, seconds))

let show: Show
let drawn: Map<string, Snapshot>
let files: Map<string, string>
/** Starts the app: the log kept from before, as workspace.json would give it. */
function start(scheduleLog: ScheduleRecord[] = show.state().scheduleLog) {
  drawn = new Map()
  const windows = { open: ({ screenId }: { screenId: string }) => ({
    show: (s: Snapshot) => void drawn.set(screenId, s), close: () => void drawn.delete(screenId),
  }) }
  const control = { getBounds: () => ({ x: 10, y: 10, width: 1440, height: 900 }), setBounds: () => undefined }
  show = runShow(new FakeDisplays([laptop]), windows, control, emptyService(), Date.now, {}, [], [], (path) => parseFile(files.get(path) ?? '', path))
  show.setFile({ scheduleLog })
}
beforeEach(() => {
  vi.useFakeTimers({ now: new Date(2026, 11, 27, 8, 0, 0) })
  files = new Map()
  start([])
})
afterEach(() => {
  show.stop()
  vi.useRealTimers()
})

const ok = (...actions: unknown[]) => {
  for (const action of actions) expect(show.act(action)).toEqual({ ok: true })
}
const wait = (minutes: number) => vi.advanceTimersByTime(minutes * 60_000)
const id = (title: string) => show.view().items.find((i) => i.title === title)?.id ?? 'missing'
const words = () => drawn.get('screen-1')?.layers.flatMap((l) => (l.kind === 'slide' ? l.lines : []))[0] ?? null
const shows = (kind: string) => drawn.get('screen-1')?.layers.some((l) => l.kind === kind) ?? false
const plain = (text = '') => text.replaceAll('\u202f', ' ')
const notice = () => plain(show.view().notice?.text)
const log = () => show.view().scheduleLog.map(({ name, status, detail }) => [name, status, detail])
const at = (time: string, run: ScheduleInput['run'], rest: Partial<ScheduleInput> = {}): string => {
  ok({ type: 'save_scheduled', event: { run, time, repeat: { weekdays: [0] }, ...rest } })
  return show.state().service.schedule?.at(-1)?.id ?? 'missing'
}
const item = (title: string) => ({ do: 'show_item' as const, itemId: id(title) })
const arm = (armed = true) => ok({ type: 'arm_macros', armed })
const macro = (name: string, steps: MacroStep[], rest = {}): { do: 'macro'; macroId: string } => {
  ok({ type: 'save_macro', macro: { name, steps, ...rest } })
  return { do: 'macro', macroId: show.view().macros.find((m) => m.name === name)?.id ?? 'missing' }
}
const refused = (event: Partial<ScheduleInput>) => {
  const result = show.act({ type: 'save_scheduled', event: { run: item('Welcome'), time: '09:00', repeat: { weekdays: [0] }, ...event } })
  return result.ok ? null : result.error
}
const scheduled = (n = 0) => show.view().schedule[n]

function service() {
  ok({ type: 'add_screen', name: 'Main', target: { type: 'window' } })
  ok({ type: 'add_text_item', title: 'Announcements', text: 'Coffee after church' }, { type: 'add_countdown', title: 'Starting soon', until: '09:00' })
  ok({ type: 'add_text_item', title: 'Welcome', text: 'Good morning' })
}
/** The Sunday of issue 21: announcements at 8:30, a countdown at 8:55, the welcome slide got ready at 9:00. */
function sunday() {
  service()
  at('08:30', item('Announcements'))
  at('08:55', { do: 'start_timer', itemId: id('Starting soon') })
  at('09:00', { do: 'select_item', itemId: id('Welcome') })
}
/** Saves the service, closes the app and opens both again. */
function relaunch(hours: number, minutes: number, seconds = 0) {
  files.set('/s.screenbuddy', fileText(show.state().service, '/s.screenbuddy'))
  show.stop()
  clockTo(hours, minutes, seconds)
  start()
  ok({ type: 'add_screen', name: 'Main', target: { type: 'window' } }, { type: 'open_service', path: '/s.screenbuddy' })
}

describe('a scheduled Sunday', () => {
  it('runs each action at its time and leaves the last step to the operator', () => {
    sunday()
    arm()
    ok({ type: 'go_live' })
    wait(29.99)
    expect(words()).toBeNull()
    wait(0.02)
    expect(words()).toBe('Coffee after church')
    wait(25)
    expect(shows('overlay')).toBe(true)
    wait(5)
    expect(words()).toBe('Coffee after church') // Ready, not shown.
    expect(show.view().selectedItemId).toBe(id('Welcome'))
    expect(log()).toEqual([['Get Welcome ready', 'done', undefined], ['Start timer Starting soon', 'done', undefined], ['Show Announcements', 'done', undefined]])
    ok({ type: 'next' })
    expect(words()).toBe('Good morning')
    // The same again next week.
    expect(scheduled()?.next?.date).toBe('2027-01-03')
  })

  it('changes nothing while Auto is off, and says so', () => {
    sunday()
    ok({ type: 'go_live' })
    wait(31)
    expect(words()).toBeNull()
    expect(notice()).toBe('Show Announcements didn’t run at 8:30 AM: Auto is off.')
    arm()
    wait(1)
    expect(words()).toBeNull() // Turning Auto on makes up for nothing.
    expect(log()).toEqual([['Show Announcements', 'skipped', 'Auto was off.']])
  })

  it('never starts the show', () => {
    sunday()
    arm()
    wait(31)
    expect(show.view().onAir).toBe(false)
    expect(drawn.size).toBe(0)
    expect(notice()).toBe('“Show Announcements” ran, but the show isn’t live. Press Go Live to put it on the screens.')
    expect(log()).toEqual([['Show Announcements', 'done', 'The show wasn’t live.']])
    ok({ type: 'go_live' })
    expect(words()).toBe('Coffee after church')
  })

  it('stops at once when Auto is turned off, a macro on its way included', () => {
    service()
    at('08:30', macro('Slow start', [item('Announcements'), { do: 'wait', seconds: 120 }, item('Welcome')]))
    arm()
    ok({ type: 'go_live' })
    wait(31)
    expect(log()).toEqual([['Slow start', 'running', undefined]])
    arm(false)
    wait(5)
    expect(words()).toBe('Coffee after church')
    expect(log()).toEqual([['Slow start', 'stopped', 'Auto was turned off.']])
    expect(show.view().scheduleLog[0]).not.toHaveProperty('runId')
  })
})

describe('a service with sections', () => {
  it('gets an item ready even while a section is selected, and follows items that move to another one', () => {
    sunday()
    ok({ type: 'add_group', name: 'Worship' }, { type: 'move_item', itemId: id('Announcements'), before: null, groupId: 'group-1' })
    ok({ type: 'add_group', name: 'After' })
    expect(show.view().selectedItemId).toBeNull()
    arm()
    ok({ type: 'go_live' })
    wait(60.1)
    expect(words()).toBe('Coffee after church')
    expect(show.view().selectedItemId).toBe(id('Welcome'))
    // Announcements is last now. Getting Welcome ready must not make Space jump back to it.
    expect(show.view().next).toBeNull()
    ok({ type: 'go_to_cue', itemId: id('Welcome'), cueIndex: 0 })
    expect(words()).toBe('Good morning')
  })
})

describe('skipping', () => {
  it('leaves out one date and shows the one after, and can be taken back', () => {
    sunday()
    arm()
    ok({ type: 'go_live' })
    const scheduleId = scheduled()?.id
    ok({ type: 'skip_scheduled', scheduleId, date: SUNDAY, skip: true })
    expect(scheduled()).toMatchObject({ next: { date: SUNDAY, skipped: true }, following: new Date(2027, 0, 3, 8, 30).getTime() })
    ok({ type: 'skip_scheduled', scheduleId, date: SUNDAY, skip: false })
    expect(show.state().service.schedule?.[0]).not.toHaveProperty('skip')
    expect(scheduled()).toMatchObject({ next: { skipped: false }, following: null })
    ok({ type: 'skip_scheduled', scheduleId, date: SUNDAY, skip: true })
    wait(56)
    expect(words()).toBeNull()
    expect(shows('overlay')).toBe(true) // Only that one.
    expect(log()[1]).toEqual(['Show Announcements', 'skipped', 'You skipped it.'])
    expect(show.act({ type: 'skip_scheduled', scheduleId, date: '2026-12-28', skip: true })).toEqual({ ok: false, error: 'It doesn’t run on that day.' })
  })
})

describe('a clock that jumps', () => {
  it('reports what was slept through instead of playing it back', () => {
    sunday()
    arm()
    ok({ type: 'go_live' })
    clockTo(8, 58)
    wait(0.1)
    expect(words()).toBeNull()
    expect(shows('overlay')).toBe(false)
    expect(notice()).toBe('Missed 2 scheduled actions. The Mac was asleep, or its clock changed.')
    expect(log().map(([, status]) => status)).toEqual(['missed', 'missed'])
    wait(2)
    expect(show.view().selectedItemId).toBe(id('Welcome')) // The rest goes on.
  })

  it('runs only the newest of several that came due close together', () => {
    service()
    at('08:30', item('Announcements'))
    at('08:31', item('Welcome'))
    arm()
    ok({ type: 'go_live' })
    clockTo(8, 31, 10)
    wait(0.1)
    expect(words()).toBe('Good morning')
    expect(log()).toEqual([['Show Welcome', 'done', undefined], ['Show Announcements', 'missed', 'The Mac was asleep, or its clock changed.']])
    expect(notice()).toMatch(/^Missed Show Announcements at 8:30 AM\./)
  })

  it('never runs one time twice when the clock goes back, and still runs a new one', () => {
    sunday()
    arm()
    ok({ type: 'go_live' })
    wait(31)
    ok({ type: 'go_to_cue', itemId: id('Welcome'), cueIndex: 0 })
    clockTo(8, 10)
    wait(0.1)
    at('08:20', { do: 'select_item', itemId: id('Announcements') })
    wait(25)
    expect(words()).toBe('Good morning')
    expect(log()).toEqual([['Get Announcements ready', 'done', undefined], ['Show Announcements', 'done', undefined]])
  })

  it('runs a repeated hour once', () => {
    show.stop()
    vi.setSystemTime(new Date('2026-11-01T05:00:00Z')) // Midnight in Chicago; 1:30 comes at 6:30 and 7:30 UTC.
    start([])
    service()
    at('01:30', item('Announcements'), { timeZone: 'America/Chicago' })
    arm()
    wait(180)
    expect(log()).toHaveLength(1)
    expect(scheduled()?.next?.date).toBe('2026-11-08')
  })
})

describe('a restart', () => {
  it('never runs one again, on time or with the clock set back', () => {
    sunday()
    arm()
    wait(30.05)
    relaunch(8, 30, 10)
    expect(show.view().macrosArmed).toBe(false)
    arm()
    ok({ type: 'go_live' }, { type: 'go_to_cue', itemId: id('Welcome'), cueIndex: 0 })
    wait(1)
    clockTo(8, 29)
    wait(3)
    expect(words()).toBe('Good morning')
    expect(log()).toHaveLength(1)
  })

  it('reports what passed while the service was closed, once and only the recent ones', () => {
    sunday()
    relaunch(8, 57)
    expect(notice()).toBe('Missed 2 scheduled actions. This service wasn’t open.')
    relaunch(8, 58)
    expect(show.view().notice).toBeNull()
    expect(log()).toHaveLength(2)
    relaunch(15, 0)
    expect(log()).toHaveLength(2)
  })

  it('tells a macro was cut off, and a new service from a template misses nothing', () => {
    service()
    at('08:30', macro('Slow start', [{ do: 'wait', seconds: 600 }, item('Welcome')]))
    arm()
    wait(31)
    relaunch(8, 32)
    expect(log()).toEqual([['Slow start', 'stopped', 'The service or the app was closed.']])
    show.setFile({ scheduleLog: [] })
    ok({ type: 'open_service', path: '/s.screenbuddy', template: true })
    expect(log()).toEqual([])
    expect(show.view().schedule).toHaveLength(1)
  })

  it('finds its history in the data folder, and drops a damaged one', () => {
    sunday()
    arm()
    wait(31)
    const folder = mkdtempSync(join(tmpdir(), 'schedule-'))
    workspaceFiles(folder).save(show.state())
    expect(workspaceFiles(folder).scheduleLog).toEqual(show.state().scheduleLog)
    const path = join(folder, 'workspace.json')
    writeFileSync(path, readFileSync(path, 'utf8').replace('"done"', '"perhaps"'))
    const warned = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    expect(workspaceFiles(folder).scheduleLog).toEqual([])
    expect(warned).toHaveBeenCalledWith('[screen-buddy] workspace-read failed code=BAD_SCHEDULE_LOG')
    warned.mockRestore()
  })
})

describe('two at once', () => {
  it('run in the order listed, and say so ahead of time', () => {
    service()
    at('08:30', item('Announcements'))
    at('08:30', item('Welcome'))
    expect(show.view().schedule.map((e) => e.conflict)).toEqual(['Same time as “Show Welcome”. They run in the order listed.', 'Same time as “Show Announcements”. They run in the order listed.'])
    arm()
    ok({ type: 'go_live' })
    wait(31)
    expect(words()).toBe('Good morning')
    expect(log()).toHaveLength(2)
  })

  it('give way to a macro that is still waiting', () => {
    service()
    at('08:30', macro('Slow start', [item('Announcements'), { do: 'wait', seconds: 120 }, { do: 'clear', layer: 'overlay' }]))
    at('08:31', item('Welcome'))
    expect(show.view().schedule.map((e) => e.conflict)).toEqual([undefined, '“Slow start” will still be running then, so this will be skipped.'])
    arm()
    ok({ type: 'go_live' })
    wait(31.1)
    expect(words()).toBe('Coffee after church')
    expect(notice()).toBe('“Show Welcome” was skipped: “Slow start” was still running.')
    wait(2)
    expect(log()).toEqual([['Show Welcome', 'skipped', '“Slow start” was still running.'], ['Slow start', 'done', undefined]])
  })
})

describe('a missing target', () => {
  it('changes nothing, shows ahead of time, and no new item or macro takes its place', () => {
    service()
    const run = macro('Go', [item('Welcome')])
    at('08:30', item('Announcements'))
    at('08:31', run)
    ok({ type: 'delete_item', itemId: id('Announcements') }, { type: 'delete_macro', macroId: run.macroId })
    ok({ type: 'add_text_item', title: 'Other', text: 'Other' })
    expect(macro('New', [item('Welcome')]).macroId).not.toBe(run.macroId)
    expect(show.view().schedule.map((e) => e.problem)).toEqual(['That item is no longer in this service.', 'That macro is no longer in this service.'])
    arm()
    ok({ type: 'go_live' })
    wait(30.1)
    expect(notice()).toBe('“Show a missing item” didn’t run. Step 1: That item is no longer in this service.')
    wait(1)
    expect(words()).toBeNull()
    expect(notice()).toBe('A scheduled macro didn’t run. That macro is no longer in this service.')
    expect(log().map(([, status]) => status)).toEqual(['failed', 'failed'])
  })
})

describe('changing the schedule', () => {
  it('adds, changes and deletes actions, and a time already gone by is not a missed one', () => {
    service()
    const first = at('07:00', item('Welcome'), { skip: ['2027-01-03', '2020-01-05', '2027-01-03'] })
    const second = at('10:00', item('Welcome'), { repeat: { on: SUNDAY } })
    expect(first).not.toBe(second)
    expect(show.state().service.schedule?.[0]?.skip).toEqual(['2027-01-03'])
    ok({ type: 'save_scheduled', scheduleId: second, event: { run: item('Welcome'), time: '11:00', repeat: { weekdays: [3, 0, 3], until: '2027-01-06' } } })
    expect(show.state().service.schedule?.[1]).toEqual({ id: second, run: item('Welcome'), time: '11:00', repeat: { weekdays: [0, 3], until: '2027-01-06' } })
    expect(log()).toEqual([])
    ok({ type: 'delete_scheduled', scheduleId: first }, { type: 'delete_scheduled', scheduleId: second })
    expect(show.state().service).not.toHaveProperty('schedule')
    expect(show.act({ type: 'delete_scheduled', scheduleId: first })).toEqual({ ok: false, error: 'No such scheduled action.' })
  })

  it('refuses what would never run', () => {
    service()
    expect(refused({ time: '07:59', repeat: { on: SUNDAY } })).toBe('That time has passed.')
    expect(refused({ repeat: { weekdays: [1], until: SUNDAY } })).toBe('It ends before it would run.')
    expect(refused({ repeat: { weekdays: [] } })).toBe('Pick at least one day.')
    expect(refused({ run: { do: 'show_item', itemId: '' } })).toBe('Choose what to run.')
    expect(refused({ run: { do: 'macro', macroId: 'macro-9' } })).toBe('Choose what to run.')
    expect(refused({ time: 'noon' })).toBe('Unknown action.')
    for (let n = 0; n < 100; n++) at('09:00', item('Welcome'))
    expect(refused({})).toBe('This service has as many scheduled actions as it can hold.')
  })

  it('travels in the service file, and a damaged one is refused', () => {
    sunday()
    const { service: current } = show.state()
    const text = fileText(current, '/s.screenbuddy')
    const opened = parseFile(text, '/s.screenbuddy')
    if ('error' in opened) throw new Error(opened.code)
    expect(opened.service.schedule).toEqual(current.schedule)
    expect(parseFile(text.replace('"08:30"', '"25:30"'), '/s.screenbuddy')).toMatchObject({ code: 'BAD_SCHEDULE', detail: 'Its schedule is not valid.' })
    const twice: Service = { ...current, schedule: [...(current.schedule ?? []), ...(current.schedule ?? [])] }
    expect(parseFile(fileText(twice, null), '/s.screenbuddy')).toMatchObject({ code: 'BAD_SCHEDULE' })
  })
})

const pictures = (date: string | null = null) => show.rehearseDay(date).steps.map(({ name, status, snapshot }) =>
  [name, status, snapshot.layers.flatMap((l) => (l.kind === 'slide' ? l.lines : l.kind === 'overlay' ? ['overlay'] : [])).join(', ')])

describe('a rehearsal', () => {
  it('runs the whole Sunday on a Tuesday without touching the show', () => {
    show.stop()
    vi.setSystemTime(new Date(2026, 11, 22, 15, 0))
    start([])
    sunday()
    ok({ type: 'go_live' }, { type: 'go_to_cue', itemId: id('Welcome'), cueIndex: 0 })
    const before = show.state()
    expect(pictures()).toEqual([
      ['Show Announcements', 'done', 'Coffee after church'], ['Start timer Starting soon', 'done', 'Coffee after church, overlay'],
      ['Get Welcome ready', 'done', 'Coffee after church, overlay'],
    ])
    const { days, date, steps } = show.rehearseDay(null)
    expect(date).toBe(SUNDAY)
    expect(days.slice(0, 2)).toEqual([SUNDAY, '2027-01-03'])
    // The countdown in the picture counts from the time it would start.
    expect(steps[1]?.snapshot.clockOffset).toBe(new Date(2026, 11, 27, 8, 55).getTime() - Date.now())
    expect(show.state()).toBe(before)
    expect(words()).toBe('Good morning')
    expect(show.rehearseDay('2026-12-28').steps).toEqual([])
  })

  it('shows skips, problems, waits and the macros that a countdown would start', () => {
    service()
    at('08:30', macro('Slow start', [item('Announcements'), { do: 'wait', seconds: 60 }, item('Welcome')]))
    const skipped = at('08:40', item('Announcements'))
    ok({ type: 'skip_scheduled', scheduleId: skipped, date: SUNDAY, skip: true }, { type: 'add_countdown', title: 'Last call', seconds: 30 })
    at('08:55', { do: 'start_timer', itemId: id('Last call') })
    macro('Off we go', [{ do: 'clear', layer: 'overlay' }], { trigger: { on: 'timer_finished', itemId: id('Last call') } })
    expect(pictures()).toEqual([
      ['Slow start', 'done', 'Coffee after church'], ['Slow start, after its wait', 'done', 'Good morning'],
      ['Show Announcements', 'skipped', 'Good morning'], ['Start timer Last call', 'done', 'Good morning, overlay'],
      ['Off we go (when Last call reaches zero)', 'done', 'Good morning'],
    ])
  })
})

const call = (name: string, args = {}): unknown => {
  const result = callTool(show, () => Promise.reject(new Error('Not used here.')), name, args)
  if (result instanceof Promise) throw new Error(`${name} did not answer at once.`)
  const text = result.content[0]?.text ?? ''
  return result.isError ? { error: text } : JSON.parse(text)
}

describe('the schedule over MCP', () => {
  it('is listed, previewed and skipped, but not changed or turned on', () => {
    sunday()
    const scheduleId = scheduled()?.id
    expect(call('list_schedule')).toMatchObject({ automatic: false, recent: [], scheduled: [{ scheduleId, name: 'Show Announcements', next: { date: SUNDAY, skipped: false } }, {}, {}] })
    expect(call('skip_scheduled_action', { scheduleId, date: SUNDAY, skip: true })).toEqual({ ok: true })
    expect(call('list_schedule')).toMatchObject({ scheduled: [{ next: { skipped: true } }, {}, {}] })
    expect(call('preview_schedule')).toMatchObject({ date: SUNDAY, steps: [{ status: 'skipped' }, { name: 'Start timer Starting soon' }, {}] })
    expect(call('skip_scheduled_action', { scheduleId, date: 'today', skip: true })).toEqual({ error: 'Missing or invalid argument: date' })
    expect(call('save_scheduled')).toEqual({ error: 'Unknown tool.' })
  })
})
