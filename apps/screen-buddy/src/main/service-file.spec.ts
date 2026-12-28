import { cpSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import { fileRef } from '../shared/media'
import type { Action, DisplayInfo } from '../shared/model'
import { AMAZING_GRACE } from './amazing-grace.fixture'
import { FakeDisplays } from './fake-displays'
import { runShow } from './outputs'
import { fileInArgs, fileText, parseFile } from './service-file'
import { readServiceFile } from './service-session'
import { emptyService } from './songs'

const laptop: DisplayInfo = { id: '1', label: 'Built-in', bounds: { x: 0, y: 0, width: 1512, height: 982 } }
const projector: DisplayInfo = { id: '2', label: 'Projector', bounds: { x: 1512, y: 0, width: 1920, height: 1080 } }
const folder = () => mkdtempSync(join(tmpdir(), 'screen-buddy-file-'))

function app() {
  const windows = { open: () => ({ show: () => undefined, close: () => undefined }) }
  const control = { getBounds: () => ({ x: 10, y: 10, width: 1440, height: 900 }), setBounds: () => undefined }
  const show = runShow(new FakeDisplays([laptop, projector]), windows, control, emptyService(), () => 1_000, {}, [], [], readServiceFile)
  const ok = (...actions: Action[]) => {
    for (const action of actions) expect(show.act(action)).toEqual({ ok: true })
  }
  return { show, ok }
}

/** A service with a song in a new order, a media cue, a background for all songs, a live cue and a cleared layer. */
function built(media: string) {
  const { show, ok } = app()
  ok(
    { type: 'add_song_from_lyrics', title: 'Amazing Grace', lyrics: AMAZING_GRACE, linesPerSlide: 2 },
    { type: 'update_slide', itemId: 'song-1', slideId: 'song-1-s1-1', lines: ['Amazing grace!', 'How sweet'] },
    { type: 'add_media', file: fileRef(join(media, 'welcome.png')), duration: null },
    { type: 'set_default_background', spec: { media: { type: 'media', ref: fileRef(join(media, 'loops', 'loop.mp4')) }, dim: 0.2 } },
  )
  const sections = show.view().items[0]?.sections.map((s) => s.id) ?? []
  ok(
    { type: 'set_arrangement', itemId: 'song-1', sectionIds: [String(sections[2]), String(sections[0]), String(sections[2])] },
    { type: 'add_screen', name: 'Main', target: { type: 'display', displayId: projector.id } },
    { type: 'go_live' },
    { type: 'go_to_cue', itemId: 'song-1', cueIndex: 1 },
    { type: 'clear_layer', layer: 'background' },
    { type: 'end_show' },
  )
  return show
}

describe('the .screenbuddy file (Q-G, 16 rule 8)', () => {
  it('AC 48: reopening restores items, slides, arrangement, the live cue, cleared states and layer contents exactly', () => {
    const dir = folder()
    const service = built(dir).state().service
    const path = join(dir, 'Sunday.screenbuddy')
    const text = fileText(service, path)
    writeFileSync(path, text)
    expect(JSON.parse(text)).toMatchObject({ schemaVersion: 1, name: 'Untitled service' })
    expect(text).toMatch(/^\{\n {2}"schemaVersion": 1,\n/)
    expect(text.endsWith('}\n')).toBe(true)

    const { show, ok } = app()
    ok({ type: 'open_service', path })
    expect(show.state().service).toEqual(service)
    expect(show.view()).toMatchObject({ live: { itemId: 'song-1', cueIndex: 1 }, onAir: false })
    expect(show.state().file).toEqual({ path, saved: text, extra: {} })
  })

  it('AC 48: media beside or below the file is stored relative to it, so the folder can move; other media stays absolute', () => {
    const dir = folder()
    const service = built(dir).state().service
    const path = join(dir, 'Sunday.screenbuddy')
    const stored: unknown = JSON.parse(fileText(service, path))
    expect(stored).toMatchObject({
      items: [expect.anything(), { slides: [{ content: { media: { path: 'welcome.png' } } }] }],
      defaultBackground: { media: { ref: { path: 'loops/loop.mp4' } } },
    })
    expect(fileText(service, join(folder(), 'Elsewhere.screenbuddy'))).toContain(JSON.stringify(join(dir, 'welcome.png')))

    writeFileSync(path, fileText(service, path))
    const moved = join(folder(), 'moved')
    mkdirSync(moved)
    cpSync(dir, moved, { recursive: true })
    const reopened = parseFile(readFileSync(join(moved, 'Sunday.screenbuddy'), 'utf8'), join(moved, 'Sunday.screenbuddy'))
    expect(reopened).toMatchObject({ service: { defaultBackground: { media: { ref: { path: join(moved, 'loops', 'loop.mp4') } } } } })
  })

  it('keeps fields it does not know when the file is saved again', () => {
    const path = join(folder(), 'Later.screenbuddy')
    const saved: unknown = JSON.parse(fileText(emptyService(), path))
    const later = Object.assign({}, saved, { looks: [{ id: 'look-1' }], cloudId: ['a'] })
    const opened = parseFile(JSON.stringify(later), path)
    expect(opened).toMatchObject({ extra: { looks: [{ id: 'look-1' }], cloudId: ['a'] } })
    if ('code' in opened) throw new Error(opened.code)
    expect(JSON.parse(fileText(opened.service, path, opened.extra))).toEqual(later)
  })

  it('keeps the words ignored in this service, and refuses a file where they are not a list of words (AC 73)', () => {
    const path = join(folder(), 'Words.screenbuddy')
    const service = { ...emptyService(), ignoredWords: ['Kaytlin', 'Zoë'] }
    expect(parseFile(fileText(service, path), path)).toMatchObject({ service: { ignoredWords: ['Kaytlin', 'Zoë'] }, extra: {} })
    expect(JSON.parse(fileText(emptyService(), path))).not.toHaveProperty('ignoredWords')
    const damaged: unknown = JSON.parse(fileText(service, path))
    expect(parseFile(JSON.stringify(Object.assign({}, damaged, { ignoredWords: [7] })), path)).toMatchObject({ code: 'BAD_SERVICE' })
  })

  it('keeps the media bin and media put on a slide, stored relative to the file, and refuses a broken one', () => {
    const dir = folder()
    const { show, ok } = app()
    const file = fileRef(join(dir, 'media', 'sunrise.png'))
    ok(
      { type: 'add_text_item', title: 'Sermon', text: 'One' },
      { type: 'add_to_bin', file, duration: null },
      { type: 'set_slide_background', itemId: 'text-1', slideId: 'text-1-1', spec: { media: { type: 'media', ref: file }, dim: 0.3 } },
    )
    const { service } = show.state()
    const path = join(dir, 'Sunday.screenbuddy')
    const text = fileText(service, path)
    expect(text).toContain('"path": "media/sunrise.png"')
    expect(text).not.toContain(dir)
    expect(parseFile(text, path)).toEqual({ service, extra: {} })
    expect(parseFile(text.replace('"dim": 0.3', '"dim": 3'), path)).toMatchObject({ code: 'BAD_SERVICE' })
    expect(parseFile(text.replace('"duration": null', '"duration": "long"'), path)).toMatchObject({ code: 'BAD_SERVICE' })
  })

  it('AC 50, 51: refuses a broken file or one from a newer version, says why, and never writes to it', () => {
    const valid = { schemaVersion: 1, ...emptyService() }
    const { layers } = valid
    const cases: [unknown, string, string][] = [
      ['{"schemaVersion": 1,', 'BAD_JSON', 'The file is not valid JSON.'],
      [{ ...valid, schemaVersion: 2 }, 'NEWER_VERSION', ''],
      [{ ...valid, schemaVersion: '1' }, 'BAD_VERSION', 'The file has no schema version Screen Buddy knows.'],
      [{ ...valid, schemaVersion: undefined }, 'BAD_VERSION', 'The file has no schema version Screen Buddy knows.'],
      [[valid], 'BAD_SERVICE', 'Some of its items are not valid.'],
      [{ ...valid, items: [{ kind: 'song' }] }, 'BAD_SERVICE', 'Some of its items are not valid.'],
      [{ ...valid, id: 7 }, 'BAD_SERVICE', 'Some of its items are not valid.'],
      [{ ...valid, style: { size: 99 } }, 'BAD_STYLE', 'Its lyric style or background is not valid.'],
      [{ ...valid, layers: layers.slice(1) }, 'BAD_LAYERS', 'Its layers or live cue are not valid.'],
      [{ ...valid, layers: layers.toReversed() }, 'BAD_LAYERS', 'Its layers or live cue are not valid.'],
      [{ ...valid, layers: [{ ...layers[0], cleared: 'no' }, ...layers.slice(1)] }, 'BAD_LAYERS', 'Its layers or live cue are not valid.'],
      [{ ...valid, layers: [{ ...layers[0], opacity: 2 }, ...layers.slice(1)] }, 'BAD_LAYERS', 'Its layers or live cue are not valid.'],
      [{ ...valid, layers: [{ ...layers[0], opacity: -1 }, ...layers.slice(1)] }, 'BAD_LAYERS', 'Its layers or live cue are not valid.'],
      [{ ...valid, layers: [{ ...layers[0], content: 'aurora' }, ...layers.slice(1)] }, 'BAD_LAYERS', 'Its layers or live cue are not valid.'],
      [{ ...valid, layers: [layers[0], { ...layers[1], content: { itemId: 'song-1', slideId: 'x' } }, ...layers.slice(2)] }, 'BAD_LAYERS', 'Its layers or live cue are not valid.'],
      [{ ...valid, layers: [...layers.slice(0, 3), { ...layers[3], content: { text: 'hi' } }] }, 'BAD_LAYERS', 'Its layers or live cue are not valid.'],
      [{ ...valid, live: { itemId: 'song-1', cueIndex: 0 } }, 'BAD_LAYERS', 'Its layers or live cue are not valid.'],
      [{ ...valid, live: { itemId: null, cueIndex: 0 } }, 'BAD_LAYERS', 'Its layers or live cue are not valid.'],
      [{ ...valid, live: null }, 'BAD_LAYERS', 'Its layers or live cue are not valid.'],
    ]
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    for (const [data, code, detail] of cases) {
      const path = join(folder(), 'Broken.screenbuddy')
      const text = typeof data === 'string' ? data : JSON.stringify(data)
      writeFileSync(path, text)
      const { show } = app()
      const result = show.act({ type: 'open_service', path })
      const error = code === 'NEWER_VERSION' ? 'This service was made with a newer Screen Buddy. Update the app to open it.' : "This service can't be opened."
      expect(result, code).toEqual({ ok: false, error, detail })
      expect(warn).toHaveBeenLastCalledWith(`[screen-buddy] service-open failed code=${code}`)
      expect(readFileSync(path, 'utf8')).toBe(text)
      expect(show.view().items).toEqual([])
    }
    expect(app().show.act({ type: 'open_service', path: join(folder(), 'gone.screenbuddy') })).toEqual({ ok: false, error: "This service can't be opened.", detail: 'The file could not be read.' })
    expect(warn).toHaveBeenLastCalledWith('[screen-buddy] service-open failed code=ENOENT')
    warn.mockRestore()
  })

  it('keeps a scripture slide reference and a text item\'s speaker notes (notes import, 9.3, 9.4)', () => {
    const { show, ok } = app()
    ok({ type: 'add_text_item', title: 'Reading', text: 'In the beginning\n\nGod created' })
    const service = show.state().service
    const [item] = service.items
    if (item?.kind !== 'text') throw new Error('no text item')
    const [section] = item.sections
    const slides = section?.slides.map((slide, i) => (i === 0 ? { ...slide, reference: 'Genesis 1:1' } : slide)) ?? []
    const reading = { ...item, notes: ['Pause after verse 1'], sections: [{ id: item.id, name: 'Text', slides }] }
    const withNotes = { ...service, items: [reading] }
    const path = join(folder(), 'Reading.screenbuddy')
    const opened = parseFile(fileText(withNotes, path), path)
    expect(opened).toMatchObject({ service: { items: [{ notes: ['Pause after verse 1'], sections: [{ slides: [{ reference: 'Genesis 1:1' }, {}] }] }] } })
    if ('code' in opened) throw new Error(opened.code)
    expect(fileText(opened.service, path)).toBe(fileText(withNotes, path))
    const compact = JSON.stringify({ schemaVersion: 1, ...withNotes })
    const broken = [
      compact.replace('["Pause after verse 1"]', '"Pause"'),
      compact.replace('["Pause after verse 1"]', '[1]'),
      compact.replace('"Genesis 1:1"', '3'),
      compact.replace('"kind":"text"', '"kind":"song","linesPerSlide":2'),
    ]
    for (const text of broken) expect(parseFile(text, path), text).toMatchObject({ code: 'BAD_SERVICE' })
  })

  it('takes a slide layer and live cue that point at a media cue, and a background layer with a colour', () => {
    const dir = folder()
    const { show, ok } = app()
    ok(
      { type: 'add_media', file: fileRef(join(dir, 'a.png')), duration: null },
      { type: 'go_to_cue', itemId: 'media-1', cueIndex: 0 },
      { type: 'add_song_from_lyrics', title: 'A', lyrics: 'a', linesPerSlide: 1 },
    )
    const service = { ...show.state().service }
    service.layers = service.layers.map((l) => l.kind === 'background' ? { ...l, content: { media: { type: 'color', value: '#112233' }, dim: 0 } } : l)
    const path = join(dir, 'a.screenbuddy')
    expect(parseFile(fileText(service, path), path)).toMatchObject({ service: { live: { itemId: 'media-1', cueIndex: 0 } } })
  })

  it('keeps the transition, a lower third and a running countdown, and refuses a countdown whose item is gone', () => {
    const dir = folder()
    const { show, ok } = app()
    ok(
      { type: 'set_transition', kind: 'fade', seconds: 0.4 },
      { type: 'add_countdown', title: 'Soon', seconds: 60 },
      { type: 'set_layer_content', layer: 'lowerThird', content: { title: 'Pastor Ana Lee', subtitle: 'Lead pastor' } },
    )
    const itemId = show.view().items[0]?.id ?? ''
    ok({ type: 'set_layer_content', layer: 'overlay', content: { type: 'countdown', itemId } })
    const service = show.state().service
    const path = join(dir, 'a.screenbuddy')
    const text = fileText(service, path)
    expect(parseFile(text, path)).toMatchObject({ service })
    expect(service).toMatchObject({ transition: { kind: 'fade', seconds: 0.4 } })
    expect(parseFile(text.replaceAll(`"itemId": "${itemId}"`, '"itemId": "gone"'), path)).toMatchObject({ code: 'BAD_LAYERS' })
  })
})

it.each([
  [['/app/Screen Buddy', '--flag', '/Users/av/Sunday.screenbuddy'], '/Users/av/Sunday.screenbuddy'],
  [['/app/Screen Buddy', 'services/Easter.screenbuddypack'], '/Users/av/services/Easter.screenbuddypack'],
  [['/app/Screen Buddy', '--user-data-dir=/tmp/x.screenbuddy', 'notes.txt'], undefined],
])('finds the file a launch was given: %j', (args, path) => {
  expect(fileInArgs(args, '/Users/av')).toBe(path)
})
