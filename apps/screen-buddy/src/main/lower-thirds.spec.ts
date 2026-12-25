import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { FileRef } from '../shared/media'
import type { DisplayInfo, LowerThird } from '../shared/model'
import { FakeDisplays } from './fake-displays'
import { callTool } from './mcp-tools'
import { RelinkMedia } from './media/check-service'
import { runShow } from './outputs'
import { workspaceFiles } from './saved'
import { readServiceFile } from './service-session'
import { fileText } from './service-file'
import { emptyService } from './songs'

const laptop: DisplayInfo = { id: '1', label: 'Built-in', bounds: { x: 0, y: 0, width: 1512, height: 982 } }
const ana: LowerThird = { title: 'Pastor Ana Lee', subtitle: 'Lead pastor' }
const clip: FileRef = { type: 'file', path: '/media/clip.mp4', kind: 'video', name: 'clip.mp4' }
const guest: LowerThird = { title: 'Jordan Kim', subtitle: 'Guest speaker', hideAfter: 10 }

beforeEach(() => {
  vi.useFakeTimers()
})
afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
})

const folder = () => mkdtempSync(join(tmpdir(), 'screen-buddy-lower-thirds-'))

/** The app on data folder `dir`, with one window screen. */
function start(dir = folder()) {
  const files = workspaceFiles(dir)
  const windows = { open: () => ({ show: () => undefined, close: () => undefined }) }
  const control = { getBounds: () => ({ x: 10, y: 10, width: 1440, height: 900 }), setBounds: () => undefined }
  const show = runShow(new FakeDisplays([laptop]), windows, control, emptyService(), Date.now, files.appStyle, files.screens, files.library, readServiceFile, files.lowerThirds)
  show.setFile({ recent: files.recent })
  show.onChange(() => files.save(show.state()))
  const ok = (...actions: unknown[]) => {
    for (const action of actions) expect(show.act(action)).toEqual({ ok: true })
  }
  const visible = () => {
    const layer = show.state().service.layers.find(l => l.kind === 'lowerThird')
    return layer?.content && !layer.cleared ? layer.content.title : null
  }
  const saved = () => show.view().lowerThirds.map(({ id, ...content }) => ({ id, ...content }))
  return { show, ok, visible, saved }
}
const put = (content: LowerThird) => ({ type: 'set_layer_content', layer: 'lowerThird', content })
const save = (content: unknown, id?: string) => ({ type: 'save_lower_third', content, ...(id !== undefined && { id }) })
const clear = { type: 'clear_layer', layer: 'lowerThird' }
const restore = { type: 'restore_layer', layer: 'lowerThird' }

it('prepares a second speaker without touching the first, and keeps both for the next launch and any service', () => {
  const dir = folder()
  const { show, ok, visible, saved } = start(dir)
  ok(put(ana), save({ title: ' Pastor Ana Lee ', subtitle: 'Lead pastor' }), save(guest))
  expect(visible()).toBe('Pastor Ana Lee')
  const both = [{ id: 'lower-third-1', ...ana }, { id: 'lower-third-2', ...guest }]
  expect(saved()).toEqual(both)
  ok({ type: 'create_service', name: 'Youth', discard: true })
  expect(saved()).toEqual(both)
  show.stop()

  const again = start(dir)
  expect(again.saved()).toEqual(both)
  expect(again.visible()).toBeNull()
  again.show.stop()
})

it('corrects, repeats and deletes saved lower thirds by id', () => {
  const { show, ok, saved } = start()
  ok(save(ana), save(guest), save({ ...ana, hideAfter: 5 }))
  expect(saved()).toEqual([{ id: 'lower-third-1', ...ana, hideAfter: 5 }, { id: 'lower-third-2', ...guest }])
  ok(save({ title: 'Jordan Kym', subtitle: '' }, 'lower-third-2'))
  expect(saved()[1]).toEqual({ id: 'lower-third-2', title: 'Jordan Kym', subtitle: '' })
  expect(show.act(save(ana, 'lower-third-2'))).toEqual({ ok: false, error: 'That lower third is already saved.' })
  ok({ type: 'delete_lower_third', id: 'lower-third-1' }, save(ana))
  expect(saved().map(s => s.id)).toEqual(['lower-third-2', 'lower-third-3'])
  expect(show.act(save(ana, 'gone'))).toEqual({ ok: false, error: 'No such lower third.' })
  expect(show.act({ type: 'delete_lower_third', id: 'gone' })).toEqual({ ok: false, error: 'No such lower third.' })
  expect(show.act(save({ title: ' ', subtitle: '' }))).toEqual({ ok: false, error: 'Add a title.' })
  show.stop()
})

it.each([0, -1, 1.5, 3601, '10', NaN, null])('refuses to hide after %j seconds', hideAfter => {
  const { show } = start()
  const content = { ...ana, hideAfter }
  expect(show.act(save(content)).ok).toBe(false)
  expect(show.act({ type: 'set_layer_content', layer: 'lowerThird', content }).ok).toBe(false)
  show.stop()
})

it('hides itself on time, leaves the other layers alone, and is not what Undo brings back', () => {
  const { show, ok, visible } = start()
  ok({ type: 'set_layer_content', layer: 'overlay', content: { type: 'message', text: 'Welcome', placement: 'chip' } },
    put(guest), { type: 'add_text_item', title: 'Point one', text: 'Hello' })
  vi.advanceTimersByTime(9_999)
  expect(visible()).toBe('Jordan Kim')
  vi.advanceTimersByTime(1)
  expect(visible()).toBeNull()
  expect(show.state().service.layers.find(l => l.kind === 'overlay')?.cleared).toBe(false)
  ok({ type: 'undo' })
  expect(show.view().items).toEqual([])
  expect(visible()).toBeNull()
  show.stop()
})

it('stays up without a time, and an old time never hides a newer name', () => {
  const { show, ok, visible } = start()
  ok(put(guest))
  vi.advanceTimersByTime(8_000)
  ok(put(ana))
  vi.advanceTimersByTime(60_000)
  expect(visible()).toBe('Pastor Ana Lee')
  ok(put(guest))
  vi.advanceTimersByTime(8_000)
  ok(put(guest))
  vi.advanceTimersByTime(8_000)
  expect(visible()).toBe('Jordan Kim')
  vi.advanceTimersByTime(2_000)
  expect(visible()).toBeNull()
  show.stop()
})

it('counts again from a restore and from Go Live, not from other changes or End Show', () => {
  const { show, ok, visible } = start()
  ok({ type: 'add_screen', name: 'Main', target: { type: 'window' } }, put(guest))
  vi.advanceTimersByTime(8_000)
  ok(clear)
  vi.advanceTimersByTime(60_000)
  ok(restore)
  vi.advanceTimersByTime(8_000)
  ok({ type: 'go_live' })
  vi.advanceTimersByTime(8_000)
  expect(visible()).toBe('Jordan Kim')
  ok({ type: 'set_layer_opacity', layer: 'lowerThird', opacity: 0.5 }, { type: 'end_show' })
  vi.advanceTimersByTime(2_000)
  expect(visible()).toBeNull()
  show.stop()
})

it('one saved in a service file keeps its time and waits for Go Live after opening', () => {
  const dir = folder()
  const first = start()
  first.ok(put(guest))
  const path = join(dir, 'Sunday.screenbuddy')
  writeFileSync(path, fileText(first.show.state().service, path))
  first.show.stop()

  const { show, ok, visible } = start()
  ok({ type: 'add_screen', name: 'Main', target: { type: 'window' } }, { type: 'open_service', path })
  vi.advanceTimersByTime(60_000)
  expect(visible()).toBe('Jordan Kim')
  ok({ type: 'go_live' })
  vi.advanceTimersByTime(10_000)
  expect(visible()).toBeNull()
  show.stop()
})

it('relinking missing media off air does not start the time of one that came with the service', () => {
  const dir = folder()
  const first = start()
  first.ok({ type: 'add_media', file: clip, duration: 90 }, put(guest))
  const path = join(dir, 'Sunday.screenbuddy')
  writeFileSync(path, fileText(first.show.state().service, path))
  first.show.stop()

  const { show, ok, visible } = start()
  ok({ type: 'open_service', path }, new RelinkMedia(clip.path, { ...clip, path: '/media/found.mp4' }, 90))
  vi.advanceTimersByTime(60_000)
  expect(visible()).toBe('Jordan Kim')
  show.stop()
})

it('its time, a Stage message and the end of a video each run out on their own', () => {
  const { show, ok, visible } = start()
  const video = () => show.state().service.layers.find(l => l.kind === 'slide')?.cleared === false
  const message = () => show.state().stageMessage?.text ?? null
  ok({ type: 'add_media', file: clip, duration: 15 },
    { type: 'set_cue_video', itemId: 'media-1', slideId: 'media-1-1', end: 'clear' },
    { type: 'add_screen', name: 'Main', target: { type: 'window' } },
    { type: 'add_screen', name: 'Stage', layout: 'stage', target: { type: 'window' } },
    { type: 'go_live' }, { type: 'go_to_cue', itemId: 'media-1', cueIndex: 0 },
    put(guest), { type: 'set_stage_message', text: 'Wrap up', screenId: null, seconds: 5 })
  const showing = () => [message(), visible(), video()]
  vi.advanceTimersByTime(4_900)
  expect(showing()).toEqual(['Wrap up', 'Jordan Kim', true])
  vi.advanceTimersByTime(200)
  expect(showing()).toEqual([null, 'Jordan Kim', true])
  vi.advanceTimersByTime(5_000)
  expect(showing()).toEqual([null, null, true])
  vi.advanceTimersByTime(6_000)
  expect(showing()).toEqual([null, null, false])
  show.stop()
})

it('MCP lists the saved lower thirds and shows one by id', async () => {
  const { show, ok, visible } = start()
  const call = async (tool: string, args: Record<string, unknown>) => await callTool(show, () => Promise.reject(new Error('unused')), tool, args)
  ok(save(ana), save(guest))
  const listed = await call('list_lower_thirds', {})
  expect(JSON.parse(listed.content[0]?.text ?? '')).toEqual([
    { lowerThirdId: 'lower-third-1', ...ana }, { lowerThirdId: 'lower-third-2', ...guest },
  ])
  expect((await call('show_saved_lower_third', { lowerThirdId: 'lower-third-2' })).isError).toBeUndefined()
  expect(visible()).toBe('Jordan Kim')
  vi.advanceTimersByTime(10_000)
  expect(visible()).toBeNull()
  expect((await call('show_saved_lower_third', { lowerThirdId: 'gone' })).isError).toBe(true)
  show.stop()
})

it('a spelling fix keeps the hide time, and undoing it never brings back a name that timed out', () => {
  const { show, ok, visible } = start()
  ok(put({ ...guest, title: 'Jordan Kimm' }),
    { type: 'fix_spelling', fixes: [{ place: { at: 'lowerThird', field: 'title' }, start: 7, word: 'Kimm', replacement: 'Kim' }] })
  expect(visible()).toBe('Jordan Kim')
  vi.advanceTimersByTime(10_000)
  expect(visible()).toBeNull()
  ok({ type: 'undo' })
  expect(visible()).toBeNull()
  show.stop()
})

it('sets aside saved lower thirds that do not check out, and keeps the rest of the workspace', () => {
  const dir = folder()
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
  const one = { id: 'lower-third-1', ...ana }
  for (const lowerThirds of [{}, [ana], [{ ...one, hideAfter: 0 }], [one, one]]) {
    writeFileSync(join(dir, 'workspace.json'), JSON.stringify({ recentServices: ['/a.screenbuddy'], lowerThirds }))
    const files = workspaceFiles(dir)
    expect(files.lowerThirds).toEqual([])
    expect(files.recent).toEqual(['/a.screenbuddy'])
  }
  expect(warn).toHaveBeenCalledWith('[screen-buddy] workspace-read failed code=BAD_LOWER_THIRDS')
  const { show, ok } = start(dir)
  ok(save(ana))
  expect(JSON.parse(readFileSync(join(dir, 'workspace.json'), 'utf8'))).toMatchObject({ recentServices: ['/a.screenbuddy'], lowerThirds: [one] })
  show.stop()
})
