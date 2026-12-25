import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { FileRef } from '../shared/media'
import type { DisplayInfo, Snapshot } from '../shared/model'
import type { MacroInput, MacroStep, MacroTrigger } from '../shared/macro'
import { FakeDisplays } from './fake-displays'
import { callTool } from './mcp-tools'
import { runShow, type Show } from './outputs'
import { parseSaved, savedText } from './saved'
import { fileText, parseFile } from './service-file'
import { emptyService, serviceFromTemplate } from './songs'

const laptop: DisplayInfo = { id: '1', label: 'Built-in', bounds: { x: 0, y: 0, width: 1512, height: 982 } }
const file = (name: string, kind: FileRef['kind']): FileRef => ({ type: 'file', path: `/media/${name}`, kind, name })

let show: Show
/** What each screen shows, by name's place: 0 is Main, 1 is Band. */
let drawn: Map<string, Snapshot>
beforeEach(() => {
  vi.useFakeTimers({ now: new Date(2026, 11, 27, 9, 0, 0) })
  drawn = new Map()
  const windows = { open: ({ screenId }: { screenId: string }) => ({
    show: (s: Snapshot) => void drawn.set(screenId, s), close: () => void drawn.delete(screenId),
  }) }
  const control = { getBounds: () => ({ x: 10, y: 10, width: 1440, height: 900 }), setBounds: () => undefined }
  show = runShow(new FakeDisplays([laptop]), windows, control, emptyService(), Date.now)
})
afterEach(() => {
  show.stop()
  vi.useRealTimers()
})

const ok = (...actions: unknown[]) => {
  for (const action of actions) expect(show.act(action)).toEqual({ ok: true })
}
const song = (title: string, lyrics: string) => ok({ type: 'add_song_from_lyrics', title, lyrics, linesPerSlide: 1 })
const id = (title: string) => show.view().items.find((i) => i.title === title)?.id ?? 'missing'
const screen = (n: number) => drawn.get(`screen-${n + 1}`)
const words = (n = 0) => screen(n)?.layers.flatMap((l) => (l.kind === 'slide' ? l.lines : l.kind === 'media' ? [l.media.name] : []))[0] ?? null
const shows = (kind: string) => screen(0)?.layers.some((l) => l.kind === kind) ?? false
const log = () => show.view().macroLog.map(({ name, status, ran, detail }) => [name, status, ran.length, detail])
const wait = (seconds: number) => vi.advanceTimersByTime(seconds * 1000)

/** Saves a macro and answers its id. */
function macro(name: string, steps: MacroStep[], rest: Partial<MacroInput> = {}): string {
  ok({ type: 'save_macro', macro: { name, steps, ...rest } })
  return show.view().macros.find((m) => m.name === name)?.id ?? 'missing'
}
const run = (macroId: string) => show.act({ type: 'run_macro', macroId })
const arm = (armed = true) => ok({ type: 'arm_macros', armed })
const on = (event: MacroTrigger['on'], title: string): { trigger: MacroTrigger } => ({ trigger: { on: event, itemId: id(title) } })
const item = (title: string): MacroStep => ({ do: 'show_item', itemId: id(title) })

/** A Sunday, live: music under a countdown, two songs and a five second video, on Main and a Stage screen. */
function sunday() {
  ok({ type: 'add_screen', name: 'Main', target: { type: 'window' } }, { type: 'add_screen', name: 'Band', layout: 'stage', target: { type: 'window' } })
  ok({ type: 'add_countdown', title: 'Starting soon', seconds: 60 })
  song('Welcome', 'Good morning\n\nPlease sit')
  song('Grace', 'Amazing grace\n\nHow sweet')
  ok({ type: 'add_media', file: file('bed.mp3', 'audio'), duration: 90 })
  ok({ type: 'set_cue_video', itemId: id('bed'), slideId: `${id('bed')}-1`, music: true })
  ok({ type: 'add_media', file: file('clip.mp4', 'video'), duration: 5 })
  ok({ type: 'set_stage_fields', screenId: 'screen-2', fields: { next: true, nextItem: false, notes: true, clock: true, countdown: true } })
  ok({ type: 'go_live' }, { type: 'go_to_cue', itemId: id('bed'), cueIndex: 0 }, { type: 'go_to_cue', itemId: id('Welcome'), cueIndex: 0 })
  ok({ type: 'set_layer_content', layer: 'overlay', content: { type: 'countdown', itemId: id('Starting soon') } })
}
const atEnd = (end: string) => ok({ type: 'set_cue_video', itemId: id('clip'), slideId: `${id('clip')}-1`, end })
const play = (title: string) => ok({ type: 'go_to_cue', itemId: id(title), cueIndex: 0 })

const refused = (input: MacroInput) => {
  const result = show.act({ type: 'save_macro', macro: input })
  return result.ok ? null : result.error
}
const call = (name: string, args = {}): unknown => {
  const result = callTool(show, () => Promise.reject(new Error('No macro tool checks the service.')), name, args)
  if (result instanceof Promise) throw new Error(`${name} did not answer at once.`)
  const { content, isError } = result
  const text = content[0]?.text ?? ''
  return isError ? { error: text } : JSON.parse(text)
}

describe('running a macro', () => {
  it('fades the music, removes the countdown, switches the stage and shows the song, in order', () => {
    sunday()
    expect(shows('overlay')).toBe(true)
    const start = macro('Start worship', [{ do: 'fade_music' }, { do: 'clear', layer: 'overlay' }, { do: 'stage_view', view: 'worship', screen: 'band' }, item('Grace')], { key: '1' })
    expect(words()).toBe('Good morning') // Saving runs nothing.
    expect(run(start)).toEqual({ ok: true })
    expect(words()).toBe('Amazing grace')
    expect(shows('overlay')).toBe(false)
    expect(show.view().music?.fadeAt).toBeDefined()
    expect(show.view().screens[1]?.stage).toMatchObject({ nextItem: true, notes: false })
    expect(show.view().macroLog[0]).toMatchObject({
      name: 'Start worship', status: 'done', trigger: null, total: 4,
      ran: ['Fade out the music', 'Clear the overlay', 'Switch band to Worship', 'Show Grace'],
    })
    // Again, with the music gone and the stage already set: those steps have nothing left to do.
    ok({ type: 'stop_music' })
    expect(run(start)).toEqual({ ok: true })
  })

  it('waits between steps, says what is next, and goes on by itself', () => {
    sunday()
    const m = macro('Slow', [{ do: 'stop_music' }, { do: 'wait', seconds: 5 }, item('Grace'), { do: 'wait', seconds: 1 }, { do: 'next' }, { do: 'wait', seconds: 9 }])
    ok({ type: 'run_macro', macroId: m })
    expect(show.view().music).toBeNull()
    expect(show.view().macroRun).toEqual({ macroId: m, name: 'Slow', resumeAt: Date.now() + 5000, next: 'Show Grace' })
    expect(run(m)).toEqual({ ok: false, error: '“Slow” is already running.' })
    wait(4.9)
    expect(words()).toBe('Good morning')
    wait(0.1)
    expect(words()).toBe('Amazing grace')
    wait(1)
    expect(words()).toBe('How sweet')
    // A wait with nothing after it is not waited for.
    expect(show.view().macroRun).toBeNull()
    expect(log()).toEqual([['Slow', 'done', 6, undefined]])
  })

  it('finds a missing target before anything runs, and leaves another waiting macro alone', () => {
    sunday()
    const grace = macro('Grace now', [{ do: 'stop_music' }, item('Grace')])
    const waiting = macro('Waiting', [{ do: 'wait', seconds: 5 }, { do: 'clear', layer: 'all' }])
    ok({ type: 'delete_item', itemId: id('Grace') }, { type: 'run_macro', macroId: waiting })
    const lines = show.view().macros[0]?.lines
    expect(lines).toEqual([{ text: 'Stop the music' }, { text: 'Show a missing item', problem: 'That item is no longer in this service.' }])
    expect(run(grace)).toEqual({ ok: false, error: '“Grace now” didn’t run. Step 2: That item is no longer in this service.' })
    expect(show.view().music).not.toBeNull()
    expect(show.view().macroRun?.name).toBe('Waiting')
    // Nothing new takes the deleted song's place in the macro. Undo brings the song back, and the macro with it.
    song('Other', 'Other words')
    expect(show.view().macros[0]?.lines[1]?.problem).toBeDefined()
    ok({ type: 'undo' }, { type: 'undo' })
    expect(run(grace)).toEqual({ ok: true })
    expect(words()).toBe('Amazing grace')
  })

  it.each([
    ['text', { type: 'add_text_item', title: 'New', text: 'Hi' }],
    ['media', { type: 'add_media', file: file('New.png', 'image'), duration: null }],
    ['countdown', { type: 'add_countdown', title: 'New', seconds: 9 }],
  ])('never gives a new %s the id a macro still names', (_kind, add) => {
    ok(add)
    macro('Old one', [{ do: 'wait', seconds: 1 }, { do: 'show_item', itemId: id('New') }])
    ok({ type: 'delete_item', itemId: id('New') }, add)
    expect(show.view().macros[0]?.lines[1]).toMatchObject({ text: 'Show a missing item' })
  })

  it('stops at a step that fails, says which, and keeps what already ran', () => {
    sunday()
    const m = macro('To the end', [{ do: 'stop_music' }, { do: 'show_item', itemId: id('clip') }, { do: 'next' }, { do: 'clear', layer: 'all' }])
    expect(run(m)).toEqual({ ok: false, error: '“To the end” stopped. Step 3, Next slide: End of service. Steps 1 to 2 already ran.' })
    expect(words()).toBe('clip.mp4')
    expect(show.view().music).toBeNull()
    expect(log()[0]).toEqual(['To the end', 'failed', 2, 'Step 3, Next slide: End of service.'])
    ok({ type: 'select_item', itemId: id('clip') })
    expect(run(macro('One', [{ do: 'next' }]))).toEqual({ ok: false, error: '“One” stopped. Step 1, Next slide: End of service. Nothing ran.' })
    expect(run(macro('Two', [{ do: 'clear', layer: 'slide' }, { do: 'next' }]))).toEqual({ ok: false, error: '“Two” stopped. Step 2, Next slide: End of service. Step 1 already ran.' })
  })

  it('tells the operator when a target disappears during a wait', () => {
    sunday()
    ok({ type: 'run_macro', macroId: macro('Later', [{ do: 'wait', seconds: 5 }, item('Grace')]) }, { type: 'delete_item', itemId: id('Grace') })
    wait(5)
    expect(show.view().notice?.text).toBe('“Later” stopped. Step 2, Show a missing item: That item is no longer in this service. Step 1 already ran.')
    expect(words()).toBe('Good morning')
  })

  it.each([
    ['taking a slide', { type: 'next' }, 'Another slide was taken.'],
    ['clearing the screens', { type: 'clear_all' }, 'The screens were cleared.'],
    ['ending the show', { type: 'end_show' }, 'The show ended.'],
    ['Stop', { type: 'stop_macro' }, 'Stopped by the operator.'],
    ['turning automatic macros off', { type: 'arm_macros', armed: false }, 'Automatic macros were turned off.'],
  ])('drops the steps left after %s', (_name, action, detail) => {
    sunday()
    ok({ type: 'run_macro', macroId: macro('Later', [{ do: 'stop_music' }, { do: 'wait', seconds: 5 }, item('Grace')]) })
    ok({ type: 'set_layer_opacity', layer: 'slide', opacity: 0.5 }, { type: 'clear_layer', layer: 'overlay' })
    expect(show.view().macroRun).not.toBeNull()
    ok(action)
    expect(show.view().macroRun).toBeNull()
    expect(log()[0]).toEqual(['Later', 'stopped', 2, detail])
    wait(10)
    expect(words()).not.toBe('Amazing grace')
  })

  it('lets the macro pressed last win', () => {
    sunday()
    const slow = macro('Slow', [{ do: 'wait', seconds: 5 }, item('Welcome')])
    ok({ type: 'run_macro', macroId: slow }, { type: 'run_macro', macroId: macro('Quick', [item('Grace')]) })
    wait(10)
    expect(words()).toBe('Amazing grace')
    expect(log()).toEqual([['Quick', 'done', 1, undefined], ['Slow', 'stopped', 1, '“Quick” was started.']])
  })

  it('shows lower thirds, timers and layers, and switches every Stage screen', () => {
    sunday()
    ok({ type: 'add_screen', name: 'Pastor', layout: 'stage', target: { type: 'window' } }, { type: 'clear_layer', layer: 'slide' })
    ok({ type: 'run_macro', macroId: macro('Mix', [
      { do: 'restore', layer: 'slide' }, { do: 'lower_third', content: { title: 'Ana Lee', subtitle: '' } },
      { do: 'start_timer', itemId: id('Starting soon') }, { do: 'stage_view', view: 'sermon', screen: null },
    ]) })
    expect(words()).toBe('Good morning')
    expect(shows('lowerThird')).toBe(true)
    expect(show.view().screens.map((s) => s.stage.notes)).toEqual([false, true, true])
    expect(show.view().macros[0]?.lines.map((l) => l.text)).toEqual([
      'Bring back the slide', 'Show lower third Ana Lee', 'Start timer Starting soon', 'Switch all Stage screens to Sermon'])
  })

  it('takes music that is waiting for Go Live off instead of fading it', () => {
    sunday()
    ok({ type: 'end_show' }, { type: 'go_to_cue', itemId: id('bed'), cueIndex: 0 })
    expect(show.view().music?.queued).toBe(true)
    ok({ type: 'run_macro', macroId: macro('Quiet', [{ do: 'fade_music' }]) })
    expect(show.view().music).toBeNull()
  })

  it('follows a Stage screen to its new name, and says when there is none', () => {
    sunday()
    macro('Stage', [{ do: 'stage_view', view: 'worship', screen: 'Band' }, { do: 'stage_view', view: 'worship', screen: 'Choir' }, { do: 'stage_view', view: 'worship', screen: null }])
    ok({ type: 'rename_screen', screenId: 'screen-2', name: 'Singers' })
    expect(show.view().macros[0]?.lines).toEqual([
      { text: 'Switch Singers to Worship' }, { text: 'Switch Choir to Worship', problem: 'There is no Stage screen called Choir.' }, { text: 'Switch all Stage screens to Worship' }])
    ok({ type: 'end_show' }, { type: 'undo' })
    expect(show.view().macros[0]?.lines[0]).toEqual({ text: 'Switch Band to Worship' })
    ok({ type: 'redo' })
    expect(show.view().macros[0]?.lines[0]).toEqual({ text: 'Switch Singers to Worship' })
    ok({ type: 'set_screen_layout', screenId: 'screen-2', layout: 'full' })
    expect(show.view().macros[0]?.lines[2]?.problem).toBe('There is no Stage screen.')
  })
})

describe('macros that start by themselves', () => {
  it('stay quiet until armed, and again after opening a service', () => {
    sunday()
    macro('Name', [{ do: 'lower_third', content: { title: 'Band', subtitle: '' } }], on('item_shown', 'Grace'))
    play('Grace')
    expect(shows('lowerThird')).toBe(false)
    play('Welcome')
    arm()
    expect(show.view().macrosArmed).toBe(true)
    play('Grace')
    expect(shows('lowerThird')).toBe(true)
    expect(show.view().macroLog).toMatchObject([{ name: 'Name', status: 'done', trigger: 'When Grace is shown' }])
    // Moving on inside the song is not showing it again.
    ok({ type: 'next' })
    play('Grace')
    expect(show.view().macroLog).toHaveLength(1)
    ok({ type: 'end_show' }, { type: 'create_service', name: 'Next', discard: true })
    expect(show.view()).toMatchObject({ macrosArmed: false, macroLog: [], macros: [] })
  })

  it.each(['hold', 'clear', 'advance'])('run once when a video ends, in place of its At end setting (%s)', (end) => {
    sunday()
    song('After', 'Last words')
    ok({ type: 'move_item', itemId: id('clip'), before: id('Grace') })
    atEnd(end)
    macro('Video over', [{ do: 'next' }], on('media_ended', 'clip'))
    arm()
    play('clip')
    wait(5.5)
    // One step on, not two.
    expect(words()).toBe('Amazing grace')
    wait(60)
    expect(show.view().macroLog).toHaveLength(1)
    expect(words()).toBe('Amazing grace')
  })

  it('leave a held video alone after one run, and never run for a loop', () => {
    sunday()
    const m = macro('Video over', [{ do: 'lower_third', content: { title: 'Hi', subtitle: '' } }], on('media_ended', 'clip'))
    arm()
    atEnd('loop')
    play('clip')
    wait(60)
    expect(show.view().macroLog).toEqual([])
    atEnd('hold')
    ok({ type: 'restart_video' })
    wait(60)
    expect(show.view().macroLog).toHaveLength(1)
    expect(words()).toBe('clip.mp4')
    // Playing it again is a new end.
    ok({ type: 'restart_video' })
    wait(60)
    expect(show.view().macroLog).toHaveLength(2)
    expect(m).toBe('macro-1')
  })

  it('leave the At end setting to do its work when the macro can’t run', () => {
    sunday()
    song('After', 'Last words')
    atEnd('advance')
    ok({ type: 'move_item', itemId: id('After'), before: null })
    macro('Broken', [item('Grace')], on('media_ended', 'clip'))
    macro('Hello', [{ do: 'lower_third', content: { title: 'Hi', subtitle: '' } }], on('item_shown', 'After'))
    ok({ type: 'delete_item', itemId: id('Grace') })
    ok({ type: 'move_item', itemId: id('clip'), before: id('After') })
    arm()
    play('clip')
    wait(6)
    expect(words()).toBe('Last words')
    expect(show.view().notice?.text).toContain('“Broken” didn’t run.')
    // The slide the video brought on starts its own macro.
    expect(shows('lowerThird')).toBe(true)
  })

  it('run when a countdown reaches zero, hidden or not, but not when it is paused or replaced', () => {
    sunday()
    macro('Begin', [item('Grace')], on('timer_finished', 'Starting soon'))
    arm()
    const timer = { type: 'set_layer_content', layer: 'overlay', content: { type: 'countdown', itemId: id('Starting soon') } }
    ok(timer, { type: 'set_countdown_paused', paused: true })
    wait(90)
    ok(timer, { type: 'set_layer_content', layer: 'overlay', content: { type: 'clock', hour24: true } })
    wait(90)
    ok({ type: 'set_layer_content', layer: 'overlay', content: { type: 'countdown', seconds: 5 } })
    wait(90)
    expect(show.view().macroLog).toEqual([])
    ok(timer, { type: 'clear_layer', layer: 'overlay' })
    wait(59.9)
    expect(words()).toBe('Good morning')
    wait(0.2)
    expect(words()).toBe('Amazing grace')
    // A finished countdown brought back by Undo does not start it again.
    ok({ type: 'set_layer_content', layer: 'overlay', content: { type: 'clock', hour24: true } }, { type: 'undo' })
    wait(90)
    expect(show.view().macroLog).toHaveLength(1)
  })

  it('cannot start themselves over, alone or in a ring', () => {
    sunday()
    ok({ type: 'add_media', file: file('second.mp4', 'video'), duration: 5 })
    macro('A', [item('second')], on('media_ended', 'clip'))
    macro('B', [item('clip')], on('media_ended', 'second'))
    arm()
    play('clip')
    wait(120)
    expect(log()).toEqual([['A', 'skipped', 0, 'It would have started itself again.'], ['B', 'done', 1, undefined], ['A', 'done', 1, undefined]])
    // The operator can go round again.
    play('clip')
    wait(120)
    expect(show.view().macroLog).toHaveLength(6)
  })

  it('cannot go round through a video that moves on by itself', () => {
    sunday()
    ok({ type: 'add_media', file: file('second.mp4', 'video'), duration: 5 })
    atEnd('advance')
    macro('Back', [item('clip')], on('media_ended', 'second'))
    arm()
    play('clip')
    wait(120)
    expect(log()).toEqual([['Back', 'skipped', 0, 'It would have started itself again.'], ['Back', 'done', 1, undefined]])
  })

  it.each([['a seek', { type: 'seek_video', seconds: 1 }], ['a pause', { type: 'pause_video' }]])('cannot start themselves over after %s', (_name, action) => {
    sunday()
    macro('Round', [item('clip')], on('media_ended', 'clip'))
    arm()
    play('clip')
    wait(6)
    ok(action, { type: 'play_video' })
    wait(60)
    expect(log().map((r) => r[1])).toEqual(['skipped', 'done'])
  })

  it('cannot start their own countdown over after a pause', () => {
    sunday()
    macro('Again', [{ do: 'start_timer', itemId: id('Starting soon') }], on('timer_finished', 'Starting soon'))
    arm()
    wait(70)
    ok({ type: 'set_countdown_paused', paused: true }, { type: 'set_countdown_paused', paused: false })
    wait(600)
    expect(log().map((r) => r[1])).toEqual(['skipped', 'done'])
  })

  it('cannot restart their own countdown for ever', () => {
    sunday()
    macro('Again', [{ do: 'start_timer', itemId: id('Starting soon') }], on('timer_finished', 'Starting soon'))
    arm()
    wait(600)
    expect(log().map((r) => r[1])).toEqual(['skipped', 'done'])
  })

  it('give way to a macro that is still waiting, and a macro’s own steps start no other', () => {
    sunday()
    macro('On Grace', [{ do: 'clear', layer: 'all' }], on('item_shown', 'Grace'))
    macro('Begin', [{ do: 'stop_music' }], on('timer_finished', 'Starting soon'))
    arm()
    wait(58)
    ok({ type: 'run_macro', macroId: macro('Mine', [item('Grace'), { do: 'wait', seconds: 5 }, item('Welcome')]) })
    expect(words()).toBe('Amazing grace')
    wait(10)
    expect(words()).toBe('Good morning')
    expect(show.view().music).not.toBeNull()
    expect(log()).toEqual([['Begin', 'skipped', 0, '“Mine” was still running.'], ['Mine', 'done', 3, undefined]])
  })

  it('say what is wrong with their event', () => {
    sunday()
    macro('A', [{ do: 'next' }], on('media_ended', 'Grace'))
    macro('B', [{ do: 'next' }], on('timer_finished', 'Grace'))
    macro('C', [{ do: 'next' }], on('item_shown', 'Starting soon'))
    macro('D', [{ do: 'next' }], on('item_shown', 'nowhere'))
    macro('E', [{ do: 'next' }], on('media_ended', 'clip'))
    macro('Music', [{ do: 'next' }], on('media_ended', 'bed'))
    expect(show.view().macros.at(-1)?.triggerProblem).toBe('bed never does that. Choose another item.')
    ok({ type: 'delete_macro', macroId: 'macro-6' })
    atEnd('loop')
    expect(show.view().macros.at(-1)?.triggerProblem).toBe('clip never does that. Choose another item.')
    atEnd('hold')
    expect(show.view().macros.map((m) => m.triggerProblem)).toEqual([
      'Grace never does that. Choose another item.', 'Grace never does that. Choose another item.', 'Starting soon never does that. Choose another item.',
      'That item is no longer in this service, so this macro won’t start by itself.', undefined])
    expect(show.view().macros.map((m) => m.when)).toEqual(['When Grace ends', 'When Grace reaches zero', 'When Starting soon is shown', 'When a missing item is shown', 'When clip ends'])
  })
})

describe('trying a macro', () => {
  it('shows each step and the last picture without touching the show', () => {
    sunday()
    const before = show.state()
    const tried = show.rehearse({ name: 'Draft', steps: [{ do: 'stop_music' }, { do: 'stop_music' }, { do: 'wait', seconds: 5 }, item('Grace'), { do: 'stage_view', view: 'sermon', screen: null }] })
    expect(tried?.ok).toBe(true)
    expect(tried?.steps).toEqual([
      { text: 'Stop the music', after: 0 }, { text: 'Stop the music', after: 0, note: 'No music is playing now.' }, { text: 'Wait 5 seconds', after: 0 },
      { text: 'Show Grace', after: 5 }, { text: 'Switch all Stage screens to Sermon', after: 5, note: 'Already set.' }])
    expect(tried?.snapshot.layers).toContainEqual(expect.objectContaining({ kind: 'slide', lines: ['Amazing grace'] }))
    expect(show.state()).toBe(before)
    expect(words()).toBe('Good morning')
  })

  it('shows Black while the operator holds it', () => {
    sunday()
    ok({ type: 'set_hold', hold: 'black' })
    expect(show.rehearse({ name: 'Draft', steps: [item('Grace')] })?.snapshot.hold).toBe('black')
    expect(call('preview_macro', { macroId: macro('Go', [item('Grace')]) })).toMatchObject({ ok: true, fullScreens: [] })
  })

  it('stops at the first step that would fail, and still names later missing targets', () => {
    sunday()
    const tried = show.rehearse({ name: '', steps: [item('clip'), { do: 'next' }, item('Welcome'), { do: 'show_item', itemId: 'gone' }] })
    expect(tried).toMatchObject({ ok: false, steps: [{ text: 'Show clip' }, { problem: 'End of service' }, { text: 'Show Welcome' }, { problem: 'That item is no longer in this service.' }] })
    expect(tried?.steps[2]).toEqual({ text: 'Show Welcome', after: 0 })
    expect(tried?.snapshot.layers).toContainEqual(expect.objectContaining({ kind: 'media' }))
    expect(show.rehearse({ name: 'x' })).toBeNull()
  })
})

describe('keeping macros', () => {
  const next: MacroStep[] = [{ do: 'next' }]
  it('adds, changes and deletes them', () => {
    const first = macro(' First ', next, { key: '1' })
    const second = macro('Second', next)
    expect([first, second]).toEqual(['missing', 'macro-2'])
    ok({ type: 'save_macro', macroId: 'macro-1', macro: { name: 'Opening', key: '3', steps: [{ do: 'wait', seconds: 1 }] } })
    expect(show.view().macros).toMatchObject([{ id: 'macro-1', name: 'Opening', key: '3', lines: [{ text: 'Wait 1 second' }] }, { id: 'macro-2', name: 'Second' }])
    ok({ type: 'delete_macro', macroId: 'macro-1' })
    expect(macro('Third', next)).toBe('macro-3')
    ok({ type: 'delete_macro', macroId: 'macro-2' }, { type: 'delete_macro', macroId: 'macro-3' })
    expect(show.state().service).not.toHaveProperty('macros')
    for (const action of [{ type: 'delete_macro', macroId: 'macro-3' }, { type: 'run_macro', macroId: 'macro-3' }, { type: 'save_macro', macroId: 'macro-3', macro: { name: 'x', steps: next } }]) {
      expect(show.act(action)).toEqual({ ok: false, error: 'No such macro.' })
    }
  })

  it('refuses two macros on one name, key or event, and one with nothing to do', () => {
    song('Grace', 'Amazing grace')
    macro('First', next, { key: '1', ...on('item_shown', 'Grace') })
    expect(refused({ name: ' ', steps: next })).toBe('Name the macro.')
    expect(refused({ name: 'x', steps: [] })).toBe('Add at least one step.')
    expect(refused({ name: 'first', steps: next })).toBe('That name is taken.')
    expect(refused({ name: 'x', key: '1', steps: next })).toBe('Key 1 already runs “First”.')
    expect(refused({ name: 'x', steps: next, ...on('item_shown', 'Grace') })).toBe('“First” already runs then: When Grace is shown.')
    expect(refused({ name: 'x', steps: [...next, { do: 'lower_third', content: { title: ' ', subtitle: '' } }] })).toBe('Step 2: Add a title.')
    expect(refused({ name: 'x', steps: next, ...on('media_ended', 'Grace') })).toBeNull()
  })

  it('travels in service files, templates and portable presentations, and refuses damaged ones', () => {
    song('Grace', 'Amazing grace')
    macro('Go', [item('Grace')], { key: '2', ...on('item_shown', 'Grace') })
    const { service } = show.state()
    const text = fileText(service, '/s/a.screenbuddy')
    const opened = parseFile(text, '/s/a.screenbuddy')
    if ('error' in opened) throw new Error(opened.code)
    expect(opened.service.macros).toEqual(service.macros)
    expect(opened.extra).toEqual({})
    expect(serviceFromTemplate(opened.service, 'New').macros).toEqual(service.macros)
    expect(parseSaved(savedText(show.state()))).toMatchObject({ service: { macros: service.macros } })
    expect(parseFile(text.replace('"do": "show_item"', '"do": "go_live"'), '/s/a.screenbuddy')).toMatchObject({ code: 'BAD_MACROS', detail: 'Its macros are not valid.' })
    const twice = { ...service, macros: [...(service.macros ?? []), ...(service.macros ?? [])] }
    expect(parseFile(fileText(twice, null), '/s/a.screenbuddy')).toMatchObject({ code: 'BAD_MACROS' })
  })
})

describe('macros over MCP', () => {
  it('names the files in a preview without their paths', () => {
    sunday()
    ok({ type: 'set_default_background', spec: { media: { type: 'media', ref: file('waves.mp4', 'video') }, dim: 0 } })
    ok({ type: 'set_slide_design', itemId: id('Grace'), slideId: `${id('Grace')}-s1-1`, lines: ['Amazing grace'], background: null, design: { elements: [
      { id: 'photo', kind: 'picture', name: 'Picture', box: { x: 0, y: 0, width: 50, height: 50 }, file: file('ana.png', 'image'), fit: 'fill' },
    ] } })
    const seen = JSON.stringify(['clip', 'Grace'].map((title) => call('preview_macro', { macroId: macro(title, [item(title)]) })))
    expect(seen).toContain('clip.mp4')
    expect(seen).toContain('waves.mp4')
    expect(seen).toContain('ana.png')
    expect(seen).not.toContain('/media/')
  })

  it('lists, previews, runs and stops them, and cannot arm them or start the show', () => {
    sunday()
    const macroId = macro('Later', [{ do: 'stop_music' }, { do: 'wait', seconds: 5 }, item('Grace')], on('timer_finished', 'Starting soon'))
    expect(call('preview_macro', { macroId })).toMatchObject({ ok: true, steps: [{}, {}, { text: 'Show Grace', after: 5 }], fullScreens: [{ kind: 'background' }, { kind: 'slide', lines: ['Amazing grace'] }, { kind: 'overlay' }] })
    expect(call('run_macro', { macroId })).toEqual({ ok: true })
    expect(call('list_macros')).toMatchObject({
      automatic: false, running: { macroId, name: 'Later', next: 'Show Grace', seconds: 5 },
      macros: [{ macroId, name: 'Later', startsBy: 'When Starting soon reaches zero', steps: [{ text: 'Stop the music' }, {}, {}] }],
      recent: [{ name: 'Later', startedBy: null, status: 'running', total: 3 }],
    })
    expect(call('stop_macro')).toEqual({ ok: true })
    expect(call('list_macros')).toMatchObject({ running: null, recent: [{ status: 'stopped', detail: 'Stopped by the operator.' }] })
    expect(call('preview_macro', { macroId: 'gone' })).toEqual({ error: 'No such macro.' })
    expect(call('arm_macros', { armed: true })).toEqual({ error: 'Unknown tool.' })
    expect(show.act({ type: 'save_macro', macro: { name: 'x', steps: [{ do: 'go_live' }] } })).toEqual({ ok: false, error: 'Unknown action.' })
  })
})
