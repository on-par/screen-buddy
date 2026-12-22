import { mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { fileRef } from '../shared/media'
import type { Action, DisplayInfo } from '../shared/model'
import { AMAZING_GRACE } from './amazing-grace.fixture'
import { FakeDisplays } from './fake-displays'
import { runShow } from './outputs'
import { openPresentation, savePresentation } from './presentation'
import { readServiceFile } from './service-session'
import { emptyService } from './songs'

const laptop: DisplayInfo = { id: '1', label: 'Built-in', bounds: { x: 0, y: 0, width: 1512, height: 982 } }
const folder = () => mkdtempSync(join(tmpdir(), 'screen-buddy-pack-'))

/** A service with a song, a picture cue and a looping background, its media in a folder of its own. */
function built() {
  const windows = { open: () => ({ show: () => undefined, close: () => undefined }) }
  const control = { getBounds: () => ({ x: 10, y: 10, width: 1440, height: 900 }), setBounds: () => undefined }
  const show = runShow(new FakeDisplays([laptop]), windows, control, emptyService(), () => 1_000, {}, [], [], readServiceFile)
  const media = folder()
  mkdirSync(join(media, 'loops'))
  writeFileSync(join(media, 'welcome.png'), 'picture bytes')
  writeFileSync(join(media, 'loops', 'loop.mp4'), 'video bytes, a little longer')
  const actions: Action[] = [
    { type: 'add_song_from_lyrics', title: 'Amazing Grace', lyrics: AMAZING_GRACE, linesPerSlide: 2 },
    { type: 'add_media', file: fileRef(join(media, 'welcome.png')), duration: null },
    { type: 'set_default_background', spec: { media: { type: 'media', ref: fileRef(join(media, 'loops', 'loop.mp4')) }, dim: 0.2 } },
  ]
  for (const action of actions) expect(show.act(action)).toEqual({ ok: true })
  return { show, media }
}

const paths = (value: unknown): string[] =>
  JSON.stringify(value).match(/"path":"[^"]*"/g)?.map((p) => p.slice(8, -1)) ?? []

describe('portable presentation', () => {
  it('opens on another machine with every asset copied into its own cache and the same service', async () => {
    const { show, media } = built()
    const pack = join(folder(), 'Sunday.screenbuddypack')
    await savePresentation(pack, show.state())
    expect(readFileSync(pack).subarray(0, 14).toString()).toBe('ScreenBuddy/1\n')

    const cache = join(folder(), 'cache')
    const service = await openPresentation(pack, cache)
    expect(service.items.map((i) => i.title)).toEqual(show.state().service.items.map((i) => i.title))
    const opened = paths(service)
    expect(opened.length).toBeGreaterThan(0)
    for (const path of opened) {
      expect(path.startsWith(cache)).toBe(true)
      expect(path.startsWith(media)).toBe(false)
    }
    expect(opened.map((p) => readFileSync(p, 'utf8')).toSorted()).toEqual(['picture bytes', 'video bytes, a little longer'])
    expect(JSON.stringify(service)).not.toContain('libraryId')
    expect(readdirSync(cache).some((name) => name.endsWith('.tmp'))).toBe(false)
  })

  it('refuses a file changed by even one byte, and leaves nothing behind in the cache', async () => {
    const { show } = built()
    const pack = join(folder(), 'Sunday.screenbuddypack')
    await savePresentation(pack, show.state())
    const bytes = readFileSync(pack)
    bytes[bytes.length - 40] = (bytes[bytes.length - 40] ?? 0) ^ 1
    writeFileSync(pack, bytes)
    const cache = join(folder(), 'cache')
    await expect(openPresentation(pack, cache)).rejects.toThrow('Invalid presentation')
    expect(existsSync(cache) ? readdirSync(cache) : []).toEqual([])
  })

  it('refuses a JSON service file and a cut-short package', async () => {
    const dir = folder()
    const json = join(dir, 'Old.screenbuddy')
    writeFileSync(json, '{"version":1,"service":{}}')
    await expect(openPresentation(json, join(dir, 'cache'))).rejects.toThrow('Invalid presentation')

    const { show } = built()
    const pack = join(dir, 'Sunday.screenbuddypack')
    await savePresentation(pack, show.state())
    writeFileSync(pack, readFileSync(pack).subarray(0, 60))
    await expect(openPresentation(pack, join(dir, 'cache'))).rejects.toThrow()
  })

  it('a missing media file fails the save and leaves no half-written package', async () => {
    const { show, media } = built()
    writeFileSync(join(media, 'welcome.png'), '')
    const dir = folder()
    await expect(savePresentation(join(dir, 'Sunday.screenbuddypack'), show.state())).rejects.toThrow()
    expect(readdirSync(dir)).toEqual([])
  })
})
