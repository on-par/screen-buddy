import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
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

const templateFile = (data: string, name: string) => join(data, 'templates', `${name}.screenbuddy`)
const recoveryFile = (data: string) => join(data, 'recovery', 'session.json')

/** A crash with unsaved work, and a damaged saved service. The operator declines the restore; the service then can't be opened. */
const damaged = () => {
  const data = folder()
  const saved = join(folder(), 'Sunday.screenbuddy')
  const first = launch(data)
  first.ok(SONG)
  first.session.save(saved)
  first.ok({ type: 'rename_item', itemId: 'song-1', title: 'Grace (new)' })
  vi.advanceTimersByTime(RECOVERY_DELAY_MS)
  writeFileSync(saved, '{broken')
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
  const again = launch(data, [saved])
  again.answer('discard')
  warn.mockRestore()
  return { ...again, data, saved }
}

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

  describe('the saved service is damaged after a crash', () => {
    it('offers the last autosave, which opens as unsaved work of that service', () => {
      const { show, answer, titles, session, data, saved } = damaged()
      expect(show.view().ask).toMatchObject({
        title: "This service can't be opened.",
        answers: [{ id: 'ok', label: 'OK' }, { id: 'autosave', label: 'Open last autosave' }],
      })
      vi.advanceTimersByTime(10_000)
      expect(existsSync(recoveryFile(data))).toBe(true)
      answer('autosave')
      expect([show.view().ask, titles(), session.title()]).toEqual([null, ['Grace (new)'], 'Sunday •'])
      expect(session.save()).toBe(true)
      expect(readFileSync(saved, 'utf8')).toContain('Grace (new)')
    })

    it('quitting before the answer keeps the autosave for the next launch', () => {
      const { session, data, saved } = damaged()
      session.ended()
      expect(launch(data, [saved]).show.view().ask?.title).toBe('Restore last session?')
    })

    it('OK leaves the service file alone and sets the autosave aside', () => {
      const { answer, titles, data, saved } = damaged()
      answer('ok')
      expect(titles()).toEqual([])
      expect([existsSync(recoveryFile(data)), readFileSync(saved, 'utf8')]).toEqual([false, '{broken'])
      expect(readFileSync(recoveryFile(data) + '.bad', 'utf8')).toContain('Grace (new)')
    })
  })

  it('declining the restore while the saved file is missing says so, and offers the last autosave', () => {
    const data = folder()
    const drive = folder()
    const saved = join(drive, 'Sunday.screenbuddy')
    const first = launch(data)
    first.ok(SONG)
    first.session.save(saved)
    first.ok({ type: 'rename_item', itemId: 'song-1', title: 'Grace (new)' })
    vi.advanceTimersByTime(RECOVERY_DELAY_MS)
    renameSync(drive, `${drive}-unplugged`)

    const again = launch(data, [saved])
    again.answer('discard')
    expect(again.show.view().ask).toMatchObject({
      title: 'Sunday was not found.',
      detail: `It is not at ${saved}. If it is on another drive, connect that drive and open it again. Screen Buddy still has the work you had not saved.`,
      answers: [{ id: 'ok', label: 'OK' }, { id: 'autosave', label: 'Open last autosave' }],
    })
    again.answer('autosave')
    expect([again.titles(), again.session.title()]).toEqual([['Grace (new)'], 'Sunday •'])
    renameSync(`${drive}-unplugged`, drive)
    expect(again.session.save()).toBe(true)
    expect(readFileSync(saved, 'utf8')).toContain('Grace (new)')
  })

  it("declining work that belongs to another service drops it, even when the last service can't be opened", () => {
    const data = folder()
    const first = launch(data)
    first.ok(SONG)
    vi.advanceTimersByTime(RECOVERY_DELAY_MS)
    const broken = join(folder(), 'Broken.screenbuddy')
    writeFileSync(broken, '{broken')
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    const again = launch(data, [broken])
    again.answer('discard')
    expect(again.show.view().ask?.answers.map((a) => a.id)).toEqual(['ok'])
    expect(existsSync(recoveryFile(data))).toBe(false)
    warn.mockRestore()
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

  it('quitting with the question still open keeps the work, and the next launch asks again', () => {
    const data = folder()
    const first = launch(data)
    first.ok(SONG)
    vi.advanceTimersByTime(RECOVERY_DELAY_MS)

    const unanswered = launch(data)
    expect(unanswered.session.mayQuit()).toBe(true)
    unanswered.session.ended()

    const again = launch(data)
    expect(again.show.view().ask?.title).toBe('Restore last session?')
    again.answer('restore')
    expect(again.titles()).toEqual(['Grace'])
  })

  it('another question only delays the one about the last session', () => {
    const data = folder()
    const first = launch(data)
    first.ok(SONG)
    vi.advanceTimersByTime(RECOVERY_DELAY_MS)

    const again = launch(data)
    again.ok({ type: 'add_countdown', title: 'Start', seconds: 300 })
    expect(again.session.mayQuit()).toBe(false)
    again.answer('stay')
    expect(again.show.view().ask?.title).toBe('Restore last session?')
    expect(again.session.mayQuit()).toBe(false)
    again.answer('quit')
    expect(again.quit).toHaveBeenCalledOnce()
    again.session.ended()
    expect(readFileSync(recoveryFile(data), 'utf8')).toContain('"Grace"')
  })

  it('work that could not be restored is set aside, not deleted', () => {
    const data = folder()
    const first = launch(data)
    first.ok(SONG)
    vi.advanceTimersByTime(RECOVERY_DELAY_MS)
    const again = launch(data)
    again.ok({ type: 'add_screen', name: 'Main', target: { type: 'window' } }, { type: 'go_live' })
    again.answer('restore')
    expect(again.titles()).toEqual([])
    expect(readFileSync(recoveryFile(data) + '.bad', 'utf8')).toContain('"Grace"')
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

  it('Try again saves to the place that failed, and never writes another service there', () => {
    const dir = folder()
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    const { session, show, ok, answer } = launch(folder())
    ok(SONG)
    expect(session.retrySave()).toBe(false) // no place yet: main asks where
    const path = join(dir, 'Sunday.screenbuddy')
    chmodSync(dir, 0o500)
    session.save(path)
    const id = show.view().notice?.id
    expect(show.view().notice).toMatchObject({ saveFailed: true })
    expect(session.retrySave()).toBe(true)
    expect(show.view().notice?.id).not.toBe(id) // said again
    chmodSync(dir, 0o700)
    expect(session.retrySave()).toBe(true)
    expect([session.title(), readFileSync(path, 'utf8').includes('Amazing grace')]).toEqual(['Sunday', true])

    chmodSync(dir, 0o500)
    ok({ type: 'add_countdown', title: 'Start', seconds: 300 })
    session.save()
    session.create()
    answer('discard')
    chmodSync(dir, 0o700)
    expect(session.retrySave()).toBe(false)
    expect(readFileSync(path, 'utf8')).toContain('Amazing grace')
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

describe('service templates', () => {
  const WINDOW: Action = { type: 'add_screen', name: 'Main', target: { type: 'window' } }

  it('a new service from a template keeps order, styles, backgrounds, timers and transitions, with nothing on screen', () => {
    const { session, show, ok, titles } = launch(folder())
    const media = { type: 'media' as const, ref: { type: 'file' as const, kind: 'image' as const, path: '/media/hills.png', name: 'hills.png' } }
    ok(
      { type: 'add_countdown', title: 'Welcome', seconds: 300 },
      SONG,
      { type: 'add_countdown', title: 'Sermon', until: '10:30' },
      { type: 'set_transition', kind: 'fade', seconds: 0.8 },
      { type: 'set_lyric_style', scope: 'service', style: { color: '#ffcc00' } },
      { type: 'set_lyric_style', scope: 'item', itemId: 'song-1', style: { color: '#00ccff' } },
      { type: 'set_default_background', spec: { media, dim: 0.3 } },
      { type: 'set_item_background', itemId: 'song-1', spec: { media, dim: 0.5 } },
      { type: 'set_layer_opacity', layer: 'background', opacity: 0.6 },
      { type: 'go_to_cue', itemId: 'song-1', cueIndex: 0 },
      { type: 'set_layer_content', layer: 'overlay', content: { type: 'countdown', itemId: 'countdown-1' } },
      { type: 'clear_layer', layer: 'slide' },
    )
    const before = show.view()
    const { service } = show.state()
    expect(session.saveTemplate(' Sunday worship ')).toEqual({ ok: true })
    expect(show.view().notice?.text).toBe('Saved template Sunday worship.')
    session.save(join(folder(), 'This week.screenbuddy'))

    session.createFromTemplate('Sunday worship')
    const after = show.view()
    expect(titles()).toEqual(['Welcome', 'Grace', 'Sermon'])
    expect(after.items.map((i) => [i.countdown, i.style])).toEqual(before.items.map((i) => [i.countdown, i.style]))
    expect([after.serviceStyle, after.transition, after.defaultBackground]).toEqual([before.serviceStyle, before.transition, before.defaultBackground])
    expect(show.state().service.items).toEqual(service.items)
    expect(after.layers.map((l) => [l.kind, l.opacity, l.empty, l.cleared])).toEqual([
      ['overlay', 1, true, false], ['lowerThird', 1, true, false], ['slide', 1, true, false], ['background', 0.6, true, false],
    ])
    expect([after.live, session.title(), after.canUndo]).toEqual([null, 'Sunday worship', false])
  })

  it('a new service from a template keeps its ignored words and unverified lyrics', () => {
    const { session, show, ok } = launch(folder())
    expect(show.act(SONG, 'assistant')).toEqual({ ok: true })
    ok({ type: 'ignore_word', word: 'Kaytlin' })
    session.saveTemplate('Youth')
    session.save(join(folder(), 'This week.screenbuddy'))
    session.createFromTemplate('Youth')
    const { ignoredWords, items: [song] } = show.state().service
    expect(ignoredWords).toEqual(['Kaytlin'])
    expect(song?.kind === 'song' && song.sections.flatMap((s) => s.slides).every((s) => s.unverified)).toBe(true)
  })

  it('editing and saving the new service never changes the template', () => {
    const data = folder()
    const { session, show, ok, titles } = launch(data)
    ok(SONG)
    session.saveTemplate('Youth')
    const saved = readFileSync(templateFile(data, 'Youth'), 'utf8')
    session.save(join(folder(), 'First.screenbuddy'))
    const { recent } = show.state()
    session.createFromTemplate('Youth')
    ok({ type: 'rename_item', itemId: 'song-1', title: 'Changed' })
    // It has no file yet: Save asks where instead of writing over the template.
    expect(session.save()).toBe(false)
    expect(show.state().recent).toEqual(recent)
    const own = join(folder(), 'Friday.screenbuddy')
    expect(session.save(own)).toBe(true)
    expect(readFileSync(own, 'utf8')).toContain('Changed')
    expect(readFileSync(templateFile(data, 'Youth'), 'utf8')).toBe(saved)
    session.createFromTemplate('Youth')
    expect(titles()).toEqual(['Grace'])
  })

  it('saving a template leaves the open service, its file and its unsaved changes as they were', () => {
    const { session, show, ok } = launch(folder())
    const path = join(folder(), 'Sunday.screenbuddy')
    session.save(path)
    ok(SONG)
    session.saveTemplate('Youth')
    expect([session.title(), show.state().file.path]).toEqual(['Sunday •', path])
  })

  it('asks before discarding unsaved changes, and is refused while on air, as New Service is', () => {
    const { session, show, ok, answer, titles } = launch(folder())
    session.saveTemplate('Empty')
    ok(SONG)
    session.createFromTemplate('Empty')
    expect(show.view().ask).toMatchObject({ title: 'Discard unsaved changes?', detail: 'Changes to Untitled service are not saved.' })
    answer('stay')
    expect(titles()).toEqual(['Grace'])
    ok(WINDOW, { type: 'go_live' })
    session.createFromTemplate('Empty')
    expect([show.view().ask, show.view().notice?.text, titles()]).toEqual([null, 'End the show before opening another service.', ['Grace']])
    ok({ type: 'end_show' })
    session.createFromTemplate('Empty')
    answer('discard')
    expect([titles(), session.title()]).toEqual([[], 'Empty'])
  })

  it('unsaved work started from a template comes back after a crash, still separate from the template', () => {
    const data = folder()
    const first = launch(data)
    first.ok(SONG)
    first.session.saveTemplate('Youth')
    first.session.create()
    first.answer('discard')
    first.session.createFromTemplate('Youth')
    first.ok({ type: 'add_countdown', title: 'Start', seconds: 300 })
    vi.advanceTimersByTime(RECOVERY_DELAY_MS)

    const again = launch(data)
    again.answer('restore')
    expect([again.titles(), again.session.title()]).toEqual([['Grace', 'Start'], 'Youth •'])
    expect(again.session.save()).toBe(false)
  })

  it('templates are listed by name after a relaunch, and other files there are not', () => {
    const data = folder()
    const first = launch(data)
    expect(first.show.view().templates).toEqual([])
    for (const name of ['Youth', 'christmas', 'Sunday worship']) first.session.saveTemplate(name)
    writeFileSync(join(data, 'templates', 'notes.txt'), '')
    // A template copied into the folder while the app runs is never overwritten without asking.
    writeFileSync(templateFile(data, 'Easter'), 'copied in')
    first.session.saveTemplate('Easter')
    expect(first.show.view().ask?.title).toBe('Replace the template Easter?')
    expect(readFileSync(templateFile(data, 'Easter'), 'utf8')).toBe('copied in')
    expect(launch(data).show.view().templates).toEqual(['christmas', 'Easter', 'Sunday worship', 'Youth'])
  })

  it('a taken name, whatever its case, asks before replacing the template', () => {
    const data = folder()
    const { session, show, ok, answer, titles } = launch(data)
    session.saveTemplate('Youth')
    const empty = readFileSync(templateFile(data, 'Youth'), 'utf8')
    ok(SONG)
    expect(session.saveTemplate('youth')).toEqual({ ok: true })
    expect(show.view().ask).toMatchObject({
      title: 'Replace the template Youth?',
      detail: 'The saved template changes to match this service. Services already made from it stay as they are.',
      answers: [{ id: 'stay', label: 'Cancel', tone: 'plain' }, { id: 'replace', label: 'Replace', tone: 'destructive' }],
    })
    answer('stay')
    expect(readFileSync(templateFile(data, 'Youth'), 'utf8')).toBe(empty)
    session.saveTemplate('youth')
    answer('replace')
    expect(show.view().templates).toEqual(['Youth'])
    session.save(join(folder(), 'a.screenbuddy'))
    session.create()
    session.createFromTemplate('Youth')
    expect(titles()).toEqual(['Grace'])
  })

  it('a taken name asks before replacing, even when its accents are stored differently', () => {
    const data = folder()
    const { session, show, answer } = launch(data)
    const copied = 'Noël'.normalize('NFD')
    mkdirSync(join(data, 'templates'))
    writeFileSync(templateFile(data, copied), 'copied in')
    expect(session.saveTemplate('Noël'.normalize('NFC'))).toEqual({ ok: true })
    expect(show.view().ask?.title).toBe(`Replace the template ${copied}?`)
    expect(readFileSync(templateFile(data, copied), 'utf8')).toBe('copied in')
    answer('replace')
    expect(show.view().templates).toEqual([copied])
    expect(readFileSync(templateFile(data, copied), 'utf8')).not.toBe('copied in')
  })

  it('refuses a name that cannot be a file name, and saves nothing', () => {
    const { session, show } = launch(folder())
    const characters = 'Use a name without \\ / : * ? " < > | or a leading dot.'
    expect(session.saveTemplate('  ')).toEqual({ ok: false, error: 'Name the template.' })
    for (const name of ['../Sunday', 'a\\b', '9:30', 'a\nb', '.hidden']) expect(session.saveTemplate(name)).toEqual({ ok: false, error: characters })
    expect(session.saveTemplate('a'.repeat(81))).toEqual({ ok: false, error: 'Use a shorter name.' })
    expect(show.view().templates).toEqual([])
    expect(session.saveTemplate('a'.repeat(80))).toEqual({ ok: true })
  })

  it('a template takes another name, and a new service from it has that name', () => {
    const data = folder()
    const { session, show, ok, titles } = launch(data)
    ok(SONG)
    session.saveTemplate('Youth')
    session.save(join(folder(), 'a.screenbuddy'))
    expect(session.renameTemplate('Youth', ' Friday night ')).toEqual({ ok: true })
    expect(show.view().templates).toEqual(['Friday night'])
    session.createFromTemplate('Friday night')
    expect([titles(), session.title()]).toEqual([['Grace'], 'Friday night'])
    // Only the case changes: still the same template.
    expect(session.renameTemplate('Friday night', 'Friday Night')).toEqual({ ok: true })
    expect(launch(data).show.view().templates).toEqual(['Friday Night'])
  })

  it('refuses a new name that is taken, cannot be a file name, or is for a template that is gone', () => {
    const data = folder()
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    const { session, show } = launch(data)
    session.saveTemplate('Youth')
    session.saveTemplate('Sunday')
    const sunday = readFileSync(templateFile(data, 'Sunday'), 'utf8')
    expect(session.renameTemplate('Youth', 'sunday')).toEqual({ ok: false, error: 'There is already a template named Sunday.' })
    expect(session.renameTemplate('Youth', '../Youth')).toMatchObject({ ok: false })
    expect(session.renameTemplate('Youth', ' ')).toEqual({ ok: false, error: 'Name the template.' })
    expect(session.renameTemplate('../Youth', 'Other')).toEqual({ ok: false, error: 'That template is gone.' })
    expect([show.view().templates, readFileSync(templateFile(data, 'Sunday'), 'utf8')]).toEqual([['Sunday', 'Youth'], sunday])
    chmodSync(join(data, 'templates'), 0o500)
    expect(session.renameTemplate('Youth', 'Other')).toEqual({ ok: false, error: "Couldn't rename the template." })
    session.deleteTemplate('Youth')
    session.answer(Number(show.view().ask?.id), 'delete')
    expect(show.view().notice?.text).toBe("Couldn't delete the template.")
    chmodSync(join(data, 'templates'), 0o700)
    expect(show.view().templates).toEqual(['Sunday', 'Youth'])
    warn.mockRestore()
  })

  it('deleting a template asks first, and leaves the open service alone', () => {
    const data = folder()
    const { session, show, ok, answer, titles } = launch(data)
    ok(SONG)
    session.saveTemplate('Youth')
    session.deleteTemplate('Youth')
    expect(show.view().ask).toMatchObject({ title: 'Delete the template Youth?', answers: [{ id: 'stay', label: 'Cancel' }, { id: 'delete', label: 'Delete', tone: 'destructive' }] })
    answer('stay')
    expect([existsSync(templateFile(data, 'Youth')), show.view().templates]).toEqual([true, ['Youth']])
    session.deleteTemplate('Youth')
    answer('delete')
    expect([existsSync(templateFile(data, 'Youth')), show.view().templates, show.view().notice?.text]).toEqual([false, [], 'Deleted template Youth.'])
    expect(titles()).toEqual(['Grace'])
    session.deleteTemplate('../../elsewhere')
    expect([show.view().ask, show.view().notice?.text]).toEqual([null, 'That template is gone.'])
  })

  it('a template that cannot be written says so, both when new and when replacing', () => {
    const data = folder()
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    const { session, show, answer } = launch(data)
    session.saveTemplate('Youth')
    // A folder where the temporary file goes: the write fails, even for root.
    mkdirSync(templateFile(data, 'Youth') + '.tmp')
    session.saveTemplate('Youth')
    answer('replace')
    expect(show.view().notice?.text).toBe("Couldn't save the template.")
    mkdirSync(templateFile(data, 'Kids') + '.tmp')
    expect(session.saveTemplate('Kids')).toEqual({ ok: false, error: "Couldn't save the template." })
    expect(show.view().templates).toEqual(['Youth'])
    expect(warn).toHaveBeenCalledWith('[screen-buddy] template-save failed code=EISDIR')
    warn.mockRestore()
  })

  it('a damaged, missing or unknown template leaves the open service alone', () => {
    const data = folder()
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    const { session, show, ok, answer, titles } = launch(data)
    session.saveTemplate('Youth')
    ok(SONG)
    session.save(join(folder(), 'Mine.screenbuddy'))
    writeFileSync(templateFile(data, 'Youth'), 'not json')
    session.createFromTemplate('Youth')
    expect(show.view().ask).toMatchObject({ title: "This service can't be opened.", detail: 'The file is not valid JSON.' })
    answer('ok')
    session.createFromTemplate('../../elsewhere')
    expect(show.view().notice?.text).toBe('That template is gone.')
    expect([titles(), session.title()]).toEqual([['Grace'], 'Mine'])
    warn.mockRestore()
  })

  it('an unreadable templates folder is one warning, and the app still starts', () => {
    const data = folder()
    writeFileSync(join(data, 'templates'), 'a file where the folder should be')
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    expect(launch(data).show.view().templates).toEqual([])
    expect(warn).toHaveBeenCalledWith('[screen-buddy] templates-list failed code=ENOTDIR')
    warn.mockRestore()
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

  it("an update's restart asks the same question, and Quit restarts instead", () => {
    const { session, show, ok, quit, answer } = launch(folder())
    const restart = vi.fn<() => void>()
    ok({ type: 'add_screen', name: 'Main', target: { type: 'window' } }, { type: 'go_live' })
    expect(session.mayQuit(restart)).toBe(false)
    answer('quit')
    expect([restart.mock.calls.length, quit.mock.calls.length, show.view().onAir]).toEqual([1, 0, false])
    expect(session.mayQuit()).toBe(true)
  })

  it('Stay drops the restart: quitting later only quits', () => {
    const { session, ok, quit, answer } = launch(folder())
    const restart = vi.fn<() => void>()
    ok(SONG)
    expect(session.mayQuit(restart)).toBe(false)
    answer('stay')
    expect(session.mayQuit()).toBe(false)
    answer('quit')
    expect([restart.mock.calls.length, quit.mock.calls.length]).toEqual([0, 1])
  })
})
