import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it, vi } from 'vitest'
import { drawn, loadedLayers } from '../shared/hold'
import { mediaUrl, pathOfUrl, type FileRef } from '../shared/media'
import type { Action, Snapshot } from '../shared/model'
import { FakeDisplays } from './fake-displays'
import { pageMayAct } from './media/media-show'
import { runShow } from './outputs'
import { workspaceFiles } from './saved'
import { fileText } from './service-file'
import { emptyService } from './songs'

const laptop = { id: '1', label: 'Built-in', bounds: { x: 0, y: 0, width: 1512, height: 982 } }
const projector = { id: '2', label: 'Projector', bounds: { x: 1512, y: 0, width: 1920, height: 1080 } }
const tv = { id: '3', label: 'TV', bounds: { x: 3432, y: 0, width: 1920, height: 1080 } }
const logo: FileRef = { type: 'file', path: '/church/logo.png', kind: 'image', name: 'logo.png' }
const hold = (kind: 'black' | 'logo' | null): Action => ({ type: 'set_hold', hold: kind })

/** A live service with a Full screen (Main) and a Stage screen. */
function live() {
  const sent = new Map<string, Snapshot>()
  let time = 1_000
  const windows = { open: ({ screenId }: { screenId: string }) => ({ show: (s: Snapshot) => void sent.set(screenId, s), close: () => void sent.delete(screenId) }) }
  const show = runShow(new FakeDisplays([laptop, projector, tv]), windows, { getBounds: () => laptop.bounds, setBounds: () => undefined }, emptyService(), () => time)
  const ok = (...actions: Action[]) => {
    for (const action of actions) expect(show.act(action)).toEqual({ ok: true })
  }
  ok(
    { type: 'create_service', name: 'Sunday', sample: true },
    { type: 'add_screen', name: 'Main', target: { type: 'display', displayId: '2' } },
    { type: 'add_screen', name: 'Stage', layout: 'stage', target: { type: 'display', displayId: '3' } },
    { type: 'go_live' },
  )
  const kinds = (screen: string) => {
    const snapshot = sent.get(screen)
    return snapshot && drawn(snapshot).layers.map((l) => l.kind)
  }
  return { show, ok, kinds, sent, tick: (ms: number) => (time += ms) }
}
const MAIN = 'screen-1'
const STAGE = 'screen-2'

it('Black covers the audience, keeps the Stage words, and changes nothing about the show', () => {
  const { show, ok, kinds, sent } = live()
  const before = structuredClone(show.state())
  const picture = structuredClone(sent.get(MAIN))
  const stage = structuredClone(sent.get(STAGE))
  ok(hold('black'))
  expect(kinds(MAIN)).toEqual([])
  expect(sent.get(STAGE)).toEqual(stage)
  expect(show.view()).toMatchObject({ hold: 'black', onAir: true })
  ok(hold(null))
  expect(sent.get(MAIN)).toEqual(picture)
  expect(show.state()).toEqual(before)
})

it('a hold is not unsaved work and takes no undo step', () => {
  const { show, ok } = live()
  const { file, undo } = show.state()
  ok(hold('black'))
  expect(fileText(show.state().service, file.path, file.extra)).toBe(file.saved)
  expect(show.state().undo).toBe(undo)
})

it('the operator can move on behind a hold; letting go shows the current cue', () => {
  const { show, ok, kinds, sent } = live()
  ok(hold('black'), { type: 'next' })
  expect(kinds(MAIN)).toEqual([])
  expect(show.view().live).toEqual({ itemId: 'sample-song', cueIndex: 0 })
  ok(hold(null))
  expect(kinds(MAIN)).toEqual(['background', 'slide'])
  expect(sent.get(MAIN)?.layers.find((l) => l.kind === 'slide')).toMatchObject({ lines: show.view().items[2]?.cues[0]?.lines })
})

it('a video keeps its clock behind a hold, so it comes back in time', () => {
  const { show, ok, sent, tick } = live()
  ok({ type: 'add_media', file: { type: 'file', path: '/clip.mp4', kind: 'video', name: 'clip.mp4' }, duration: 60 })
  const itemId = String(show.view().selectedItemId)
  ok({ type: 'go_to_cue', itemId, cueIndex: 0 })
  const playing = structuredClone(show.state().video)
  ok(hold('black'))
  tick(5_000)
  // Still loaded behind the black, ready to come back at once.
  const held = sent.get(MAIN)
  expect(held && loadedLayers(held).some((l) => l.kind === 'media' && l.media.path === '/clip.mp4')).toBe(true)
  ok(hold(null))
  expect(show.state().video).toEqual(playing)
})

it('Logo needs a chosen image, shows only that image, and switches straight to and from Black', () => {
  const { show, ok, kinds, sent } = live()
  const before = kinds(MAIN)
  expect(show.act(hold('logo')).ok).toBe(false)
  expect(show.view().hold).toBeNull()
  expect(kinds(MAIN)).toEqual(before)
  ok({ type: 'set_logo', file: logo })
  expect(show.view().logo).toMatchObject({ name: 'logo.png' })
  // Loaded ahead, so L never flashes.
  const ready = sent.get(MAIN)
  expect(ready && loadedLayers(ready).some((l) => l.kind === 'media' && l.media.path === logo.path)).toBe(true)
  expect(kinds(MAIN)).toEqual(before)
  ok(hold('logo'))
  const held = sent.get(MAIN)
  expect(held && drawn(held).layers).toMatchObject([{ kind: 'media', media: logo, fit: 'fit', opacity: 1 }])
  ok(hold('black'))
  expect(kinds(MAIN)).toEqual([])
  ok(hold(null))
  expect(kinds(MAIN)).toEqual(before)
})

it('choosing the same logo file again loads it afresh, on the screens and in Settings', () => {
  const { show, ok, sent, tick } = live()
  const urls = () => {
    const layer = sent.get(MAIN)?.logo
    return [layer && mediaUrl(layer.media.path, layer.media.chosenAt), show.view().logo?.url]
  }
  ok({ type: 'set_logo', file: logo })
  const [first] = urls()
  expect(urls()).toEqual([first, first])
  tick(1_000)
  ok({ type: 'set_logo', file: logo })
  const [again] = urls()
  expect(urls()).toEqual([again, again])
  expect(again).not.toBe(first)
  expect(pathOfUrl(String(again))).toBe(logo.path)
})

it('the logo cannot be swapped or removed while the audience sees it', () => {
  const { show, ok } = live()
  ok({ type: 'set_logo', file: logo }, hold('logo'))
  expect(show.act({ type: 'set_logo', file: null }).ok).toBe(false)
  expect(show.view().logo).not.toBeNull()
  ok({ type: 'end_show' })
  // Ending the show lets go, so the next Go Live starts on the slide.
  expect(show.view().hold).toBeNull()
  ok(hold('logo'), { type: 'set_logo', file: null })
  expect(show.view()).toMatchObject({ logo: null, hold: null })
})

it('a hold set before Go Live is there when the screens open, and the screen says so', () => {
  const { show, ok, kinds } = live()
  const subtitle = () => show.view().screens.map((s) => s.subtitle)
  const plain = subtitle()
  ok({ type: 'end_show' }, hold('black'), { type: 'go_live' })
  expect(kinds(MAIN)).toEqual([])
  expect(subtitle()[0]).not.toBe(plain[0])
  expect(subtitle()[1]).toBe(plain[1])
})

it('refuses malformed holds and logos, and never lets the page name a logo file', () => {
  const { show } = live()
  for (const action of [{ type: 'set_hold' }, { type: 'set_hold', hold: 'white' }, { type: 'set_logo' },
    { type: 'set_logo', file: { ...logo, kind: 'video' } }, { type: 'set_logo', file: { ...logo, path: 'logo.png' } }, { type: 'set_logo', file: { ...logo, chosenAt: 'today' } }]) {
    expect(show.act(action).ok).toBe(false)
  }
  expect(pageMayAct({ type: 'set_logo', file: logo }, emptyService())).toBe(false)
  expect(pageMayAct({ type: 'set_logo', file: null }, emptyService())).toBe(true)
})

it('the logo belongs to this Mac: it survives a new service and a relaunch, and a damaged one is dropped', () => {
  const { show, ok } = live()
  const dir = mkdtempSync(join(tmpdir(), 'screen-buddy-logo-'))
  const files = workspaceFiles(dir)
  expect(files.logo).toBeNull()
  ok({ type: 'set_logo', file: logo }, { type: 'end_show' }, { type: 'create_service', name: 'Next', discard: true })
  expect(show.view().logo).not.toBeNull()
  files.save(show.state())
  expect(workspaceFiles(dir).logo).toMatchObject(logo)
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
  writeFileSync(join(dir, 'workspace.json'), JSON.stringify({ logo: { ...logo, kind: 'audio' } }))
  expect(workspaceFiles(dir).logo).toBeNull()
  expect(warn).toHaveBeenCalled()
  warn.mockRestore()
})
