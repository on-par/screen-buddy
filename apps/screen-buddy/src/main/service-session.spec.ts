import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Action, DisplayInfo } from '../shared/model'
import { FakeDisplays } from './fake-displays'
import { runShow } from './outputs'
import { fileText } from './service-file'
import { readServiceFile, RECOVERY_DELAY_MS, serviceSession } from './service-session'
import { emptyService } from './songs'

const laptop: DisplayInfo = { id: '1', label: 'Built-in', bounds: { x: 0, y: 0, width: 1512, height: 982 } }
const projector: DisplayInfo = { id: '2', label: 'Projector', bounds: { x: 1512, y: 0, width: 1920, height: 1080 } }
const folder = () => mkdtempSync(join(tmpdir(), 'screen-buddy-session-'))
const SONG: Action = { type: 'add_song_from_lyrics', title: 'Grace', lyrics: 'Amazing grace' }

/** One app launch on data folder `data`. `recent` is the workspace's recent services. */
function launch(data: string, recent: string[] = []) {
  const windows = { open: () => ({ show: () => undefined, close: () => undefined }) }
  const control = { getBounds: () => ({ x: 10, y: 10, width: 1440, height: 900 }), setBounds: () => undefined }
  const show = runShow(new FakeDisplays([laptop, projector]), windows, control, emptyService(), () => 1_000, {}, [], [], readServiceFile)
  show.setFile({ recent })
  const quit = vi.fn()
  const session = serviceSession(show, data, null, quit)
  session.start()
  const ok = (...actions: Action[]) => {
    for (const action of actions) expect(show.act(action)).toEqual({ ok: true })
  }
  const answer = (id: string) => session.answer(Number(show.view().ask?.id), id)
  const titles = () => show.view().items.map((i) => i.title)
  return { show, session, ok, quit, answer, titles }
}

const recoveryFile = (data: string) => join(data, 'recovery', 'session.json')

beforeEach(() => {
  vi.useFakeTimers()
})
afterEach(() => {
  vi.useRealTimers()
})

describe('recovery (13.11, AC 49)', () => {
  it('unsaved work reaches the recovery file within 2 seconds; after a crash the relaunch offers it once', () => {
    const data = folder()
    const first = launch(data)
    first.ok(SONG)
    vi.advanceTimersByTime(RECOVERY_DELAY_MS - 1)
    expect(existsSync(recoveryFile(data))).toBe(false)
    vi.advanceTimersByTime(1)
    expect(existsSync(recoveryFile(data))).toBe(true)
    // More edits keep the file at most 2 seconds behind, even while edits keep coming.
    first.ok({ type: 'add_countdown', title: 'Start', seconds: 300 })
    vi.advanceTimersByTime(RECOVERY_DELAY_MS)
    expect(readFileSync(recoveryFile(data), 'utf8')).toContain('"Start"')
    // Crash: no clean quit.

    const again = launch(data)
    expect(again.show.view().ask).toMatchObject({
      title: 'Restore last session?',
      answers: [{ id: 'discard', label: "Don't restore" }, { id: 'restore', label: 'Restore' }],
    })
    // The file waits for the answer, whatever else happens meanwhile.
    vi.advanceTimersByTime(10_000)
    expect(existsSync(recoveryFile(data))).toBe(true)
    again.answer('restore')
    expect(again.show.view().ask).toBeNull()
    expect(again.titles()).toEqual(['Grace', 'Start'])
    expect(again.session.title()).toBe('Untitled service •')

    // Restored work is still unsaved, so it stays recoverable; a third launch after a clean quit is not asked.
    vi.advanceTimersByTime(RECOVERY_DELAY_MS)
    expect(existsSync(recoveryFile(data))).toBe(true)
    again.session.ended()
    expect(existsSync(recoveryFile(data))).toBe(false)
    expect(launch(data).show.view().ask).toBeNull()
  })

  it("Don't restore removes the recovery file and opens the last saved service", () => {
    const data = folder()
    const saved = join(folder(), 'Sunday.screenbuddy')
    const first = launch(data)
    first.ok(SONG)
    expect(first.session.save(saved)).toBe(true)
    first.ok({ type: 'rename_item', itemId: 'song-1', title: 'Grace (new)' })
    vi.advanceTimersByTime(RECOVERY_DELAY_MS)

    const again = launch(data, [saved])
    again.answer('discard')
    expect(existsSync(recoveryFile(data))).toBe(false)
    expect(again.titles()).toEqual(['Grace'])
    expect(again.session.title()).toBe('Sunday')
  })

  it('restored work belongs to its own file: ⌘S writes there, not to the recovery file', () => {
    const data = folder()
    const saved = join(folder(), 'Sunday.screenbuddy')
    const first = launch(data)
    first.ok(SONG)
    first.session.save(saved)
    first.ok({ type: 'rename_item', itemId: 'song-1', title: 'Grace (new)' })
    vi.advanceTimersByTime(RECOVERY_DELAY_MS)

    const again = launch(data, [saved])
    again.answer('restore')
    expect(again.session.title()).toBe('Sunday •')
    expect(again.session.save()).toBe(true)
    expect(readFileSync(saved, 'utf8')).toContain('Grace (new)')
    expect(readFileSync(saved, 'utf8')).not.toContain('recoveryFor')
    expect(existsSync(recoveryFile(data))).toBe(false)
  })

  it('a clean quit, or a save with no later changes, leaves no recovery file', () => {
    const data = folder()
    const first = launch(data)
    first.ok(SONG)
    vi.advanceTimersByTime(RECOVERY_DELAY_MS)
    first.session.save(join(data, 'a.screenbuddy'))
    expect(existsSync(recoveryFile(data))).toBe(false)
    first.ok({ type: 'add_countdown', title: 'Start', seconds: 300 })
    first.session.ended()
    vi.advanceTimersByTime(RECOVERY_DELAY_MS)
    expect(existsSync(recoveryFile(data))).toBe(false)
  })

  it('undoing back to the saved service removes the recovery file', () => {
    const data = folder()
    const first = launch(data)
    first.ok(SONG)
    vi.advanceTimersByTime(RECOVERY_DELAY_MS)
    first.ok({ type: 'undo' })
    expect(first.session.dirty()).toBe(false)
    expect(existsSync(recoveryFile(data))).toBe(false)
  })

  it('a broken recovery file is set aside and the last service opens instead', () => {
    const data = folder()
    mkdirSync(join(data, 'recovery'))
    writeFileSync(recoveryFile(data), '{broken')
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    const again = launch(data)
    expect(again.show.view().ask).toBeNull()
    expect(readFileSync(recoveryFile(data) + '.bad', 'utf8')).toBe('{broken')
    expect(warn).toHaveBeenCalledWith('[screen-buddy] service-open failed code=BAD_JSON')
    warn.mockRestore()
  })

  it('a recovery file that cannot be written says so once with the save toast', () => {
    const data = folder()
    writeFileSync(join(data, 'recovery'), 'a file where the folder should be')
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    const first = launch(data)
    first.ok(SONG)
    vi.advanceTimersByTime(RECOVERY_DELAY_MS)
    expect(first.show.view().notice?.text).toBe("Couldn't save. Your work is still open.")
    const id = first.show.view().notice?.id
    first.ok({ type: 'add_countdown', title: 'Start', seconds: 300 })
    vi.advanceTimersByTime(RECOVERY_DELAY_MS)
    expect(first.show.view().notice?.id).toBe(id)
    expect(warn).toHaveBeenCalledWith('[screen-buddy] recovery-write failed code=EEXIST')
    warn.mockRestore()
  })
})

describe('saving and opening (13.11, 14.6)', () => {
  it('⌘S on a new service asks main for a place; Save as adds the extension; the title follows the file', () => {
    const dir = folder()
    const { session, ok } = launch(folder())
    expect(session.title()).toBe('Untitled service')
    ok(SONG)
    expect(session.title()).toBe('Untitled service •')
    expect(session.dirty()).toBe(true)
    expect(session.save()).toBe(false)
    expect(session.save(join(dir, 'Easter'))).toBe(true)
    expect(existsSync(join(dir, 'Easter.screenbuddy'))).toBe(true)
    expect([session.title(), session.name(), session.dirty()]).toEqual(['Easter', 'Easter', false])
    ok({ type: 'add_countdown', title: 'Start', seconds: 300 })
    expect(session.title()).toBe('Easter •')
    expect(session.save()).toBe(true)
    expect(session.title()).toBe('Easter')
  })

  it('AC 54: a failed save says so and the work stays open, unsaved', () => {
    const dir = folder()
    chmodSync(dir, 0o500)
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    const { session, show, ok } = launch(folder())
    ok(SONG)
    expect(session.save(join(dir, 'Sunday.screenbuddy'))).toBe(false)
    expect(show.view().notice?.text).toBe("Couldn't save. Your work is still open.")
    expect(show.view().items).toHaveLength(1)
    expect(session.title()).toBe('Untitled service •')
    expect(warn).toHaveBeenCalledWith('[screen-buddy] service-save failed code=EACCES')
    chmodSync(dir, 0o700)
    warn.mockRestore()
  })

  it('opening or starting another service asks before discarding unsaved changes', () => {
    const dir = folder()
    const path = join(dir, 'Sunday.screenbuddy')
    writeFileSync(path, fileText({ ...emptyService(), name: 'Sunday' }, path))
    const { session, show, ok, answer, titles } = launch(folder())
    ok(SONG)
    session.open(path)
    expect(show.view().ask).toMatchObject({ title: 'Discard unsaved changes?', detail: 'Changes to Untitled service are not saved.' })
    answer('stay')
    expect(titles()).toEqual(['Grace'])
    session.create()
    answer('discard')
    expect(titles()).toEqual([])
    expect(session.title()).toBe('Untitled service')
    ok(SONG)
    session.open(path)
    answer('discard')
    expect([titles(), session.title(), show.state().recent]).toEqual([[], 'Sunday', [path]])
    // Nothing unsaved: no question.
    session.create()
    expect([show.view().ask, titles()]).toEqual([null, []])
  })

  it("AC 50: a file that can't be opened is said in a dialog, and the open service stays", () => {
    const path = join(folder(), 'Broken.screenbuddy')
    writeFileSync(path, 'not json')
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    const { session, show, ok, answer, titles } = launch(folder())
    ok(SONG)
    session.save(join(folder(), 'Mine.screenbuddy'))
    session.open(path)
    expect(show.view().ask).toMatchObject({ title: "This service can't be opened.", detail: 'The file is not valid JSON.', answers: [{ id: 'ok', label: 'OK' }] })
    answer('ok')
    expect([show.view().ask, titles(), readFileSync(path, 'utf8')]).toEqual([null, ['Grace'], 'not json'])
    warn.mockRestore()
  })

  it('reopens the last service at launch, and starts empty when that file is gone', () => {
    const path = join(folder(), 'Sunday.screenbuddy')
    const first = launch(folder())
    first.ok(SONG)
    first.session.save(path)
    expect(launch(folder(), [path]).titles()).toEqual(['Grace'])
    expect(launch(folder(), [join(folder(), 'gone.screenbuddy')]).titles()).toEqual([])
  })

  it('10.5: while on air, another service is refused with the same reason through every door', () => {
    const path = join(folder(), 'Sunday.screenbuddy')
    const { session, show, ok } = launch(folder())
    ok(SONG, { type: 'add_screen', name: 'Main', target: { type: 'window' } }, { type: 'go_live' })
    session.save(path)
    expect(show.act({ type: 'create_service', name: 'New', discard: true })).toEqual({ ok: false, error: 'End the show before opening another service.' })
    session.open(path)
    expect(show.view().notice?.text).toBe('End the show before opening another service.')
    ok({ type: 'add_countdown', title: 'Start', seconds: 300 }, { type: 'end_show' })
    expect(show.act({ type: 'open_service', path })).toEqual({ ok: false, error: 'This service has unsaved changes.' })
    ok({ type: 'create_service', name: '  Easter  ', discard: true })
    expect([show.view().items, session.title(), show.view().canUndo]).toEqual([[], 'Easter', false])
    ok({ type: 'create_service', name: ' ' })
    expect(session.title()).toBe('Untitled service')
  })
})

describe('quitting (13.4)', () => {
  it("while live, quitting asks first: Stay keeps the show, Quit quits", () => {
    const { session, show, ok, quit, answer } = launch(folder())
    ok({ type: 'add_screen', name: 'Main', target: { type: 'window' } }, { type: 'go_live' })
    session.save(join(folder(), 'Sunday.screenbuddy'))
    expect(session.mayQuit()).toBe(false)
    expect(show.view().ask).toMatchObject({ title: "You're live. Quit and black out every screen?", answers: [{ id: 'stay', label: 'Stay' }, { id: 'quit', label: 'Quit' }] })
    answer('stay')
    expect([show.view().ask, show.view().onAir, quit.mock.calls.length]).toEqual([null, true, 0])
    expect(session.mayQuit()).toBe(false)
    answer('quit')
    expect(quit).toHaveBeenCalledOnce()
    expect(session.mayQuit()).toBe(true)
  })

  it('with unsaved changes quitting asks first; with nothing unsaved it quits at once', () => {
    const { session, show, ok, quit, answer } = launch(folder())
    expect(session.mayQuit()).toBe(true)
    ok(SONG)
    expect(session.mayQuit()).toBe(false)
    expect(show.view().ask).toMatchObject({ title: 'Quit without saving?', detail: 'Changes to Untitled service are not saved.' })
    session.answer(-1, 'quit')
    expect(quit).not.toHaveBeenCalled()
    answer('quit')
    expect(quit).toHaveBeenCalledOnce()
  })
})
