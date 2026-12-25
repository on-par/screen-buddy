import { describe, expect, it } from 'vitest'
import type { BackgroundSpec, FileRef } from '../../shared/media'
import type { Action, DisplayInfo, Rect, Service, Snapshot } from '../../shared/model'
import { FakeDisplays } from '../fake-displays'
import { runShow, type OutputWindows } from '../outputs'
import { RelinkMedia } from './check-service'
import { pageMayAct, referencedPaths, slideDrop } from './media-show'

const laptop: DisplayInfo = { id: '1', label: 'Built-in', bounds: { x: 0, y: 0, width: 1512, height: 982 } }
const projector: DisplayInfo = { id: '2', label: 'Projector', bounds: { x: 1512, y: 0, width: 1920, height: 1080 } }

const LOOP: FileRef = { type: 'file', path: '/media/loop.mp4', kind: 'video', name: 'loop.mp4' }
const PICTURE: FileRef = { type: 'file', path: '/media/welcome.png', kind: 'image', name: 'welcome.png' }
const CLIP: FileRef = { type: 'file', path: '/media/announce.mp4', kind: 'video', name: 'announce.mp4' }
const page = (n: number): FileRef => ({ type: 'file', path: `/deck/${n}.png`, kind: 'image', name: `${n}.png` })
const loopSpec: BackgroundSpec = { media: { type: 'media', ref: LOOP }, dim: 0.2 }

const slide = (id: string, ...lines: string[]) => ({ id, content: { type: 'text' as const, lines }, edited: false })
const song = (id: string, background?: { type: 'builtin'; id: 'aurora' }) => ({
  kind: 'song' as const,
  id,
  title: id,
  linesPerSlide: 2 as const,
  sections: [{ id: 'v', name: 'Verse', slides: [slide(`${id}-1`, `${id} one`), slide(`${id}-2`, `${id} two`)] }],
  arrangement: ['v'],
  themeId: 'deep',
  ...(background && { background }),
})

function service(): Service {
  return {
    id: 's',
    name: 'Sunday',
    items: [song('hymn'), song('own', { type: 'builtin', id: 'aurora' })],
    transition: { kind: 'cut', seconds: 0 },
    layers: [
      { kind: 'background', content: null, cleared: false, opacity: 1 },
      { kind: 'slide', content: null, cleared: false, opacity: 1 },
      { kind: 'lowerThird', content: null, cleared: false, opacity: 1 },
      { kind: 'overlay', content: null, cleared: false, opacity: 1 },
    ],
    live: { itemId: null, cueIndex: null },
  }
}

function setUp() {
  const shown: Snapshot[] = []
  const windows: OutputWindows = { open: () => ({ show: (s) => shown.push(s), close: () => undefined }) }
  let time = 10_000
  const bounds: Rect = { x: 10, y: 10, width: 1440, height: 900 }
  const show = runShow(new FakeDisplays([laptop, projector]), windows, { getBounds: () => bounds, setBounds: () => undefined }, service(), () => time)
  const ok = (...actions: Action[]) => {
    for (const action of actions) expect(show.act(action)).toEqual({ ok: true })
  }
  ok({ type: 'add_screen', name: 'Main', target: { type: 'display', displayId: projector.id } }, { type: 'go_live' })
  const last = () => shown.at(-1)
  const add = (file: FileRef, duration: number | null = 90) => ok({ type: 'add_media', file, duration })
  return { show, ok, last, add, tick: (ms: number) => (time += ms), now: () => time }
}

const drawn = (snapshot: Snapshot | undefined) =>
  (snapshot?.layers ?? []).map((l) =>
    l.kind === 'slide' ? l.lines.join(' ') : l.kind === 'media' ? `media:${l.media.name}` : l.kind === 'background' ? `background:${JSON.stringify(l.media)}:${l.dim}` : l.kind,
  )

describe('the background for all songs (A2)', () => {
  it('plays at once when nothing is live, and behind every song without its own', () => {
    const { ok, last, show } = setUp()
    ok({ type: 'set_default_background', spec: loopSpec })
    expect(drawn(last())).toEqual([`background:${JSON.stringify(loopSpec.media)}:0.2`])
    expect(show.view().layers.find((l) => l.kind === 'background')).toMatchObject({ name: 'loop.mp4', detail: 'Default · motion loop' })

    ok({ type: 'go_to_cue', itemId: 'hymn', cueIndex: 0 })
    expect(drawn(last())).toEqual([`background:${JSON.stringify(loopSpec.media)}:0.2`, 'hymn one'])
  })

  it("gives way to a song's own background, and changes the screens only when the live song uses the default", () => {
    const { ok, last, show } = setUp()
    ok({ type: 'set_default_background', spec: loopSpec }, { type: 'go_to_cue', itemId: 'own', cueIndex: 0 })
    expect(drawn(last())[0]).toBe('background:{"type":"media","ref":{"type":"builtin","id":"aurora"}}:0')
    expect(show.view().layers.find((l) => l.kind === 'background')).toMatchObject({ name: 'Aurora', detail: 'Built-in · procedural' })

    const dark: BackgroundSpec = { media: { type: 'color', value: '#0b0c10' }, dim: 0 }
    ok({ type: 'set_default_background', spec: dark })
    expect(drawn(last())[0]).toContain('aurora')

    ok({ type: 'go_to_cue', itemId: 'hymn', cueIndex: 0 })
    expect(drawn(last())[0]).toBe('background:{"type":"color","value":"#0b0c10"}:0')
    expect(show.view().layers.find((l) => l.kind === 'background')).toMatchObject({ name: 'Plain color', detail: 'Default · #0b0c10' })
    // With no default, the live song falls back to its theme's Aurora (A2 §3).
    ok({ type: 'set_default_background', spec: null })
    expect(drawn(last())).toEqual(['background:{"type":"media","ref":{"type":"builtin","id":"aurora"}}:0', 'hymn one'])
  })

  it('refuses a malformed background', () => {
    const { show } = setUp()
    for (const spec of [
      { media: { type: 'color', value: 'red' }, dim: 0 },
      { media: { type: 'color', value: '#000000' }, dim: 0.9 },
      { media: { type: 'media', ref: { type: 'file', path: 'relative.mp4', kind: 'video', name: 'x' } }, dim: 0 },
      { media: { type: 'media', ref: { type: 'builtin', id: 'ember' } }, dim: 0 },
      { media: 'loop' },
    ]) {
      expect(show.act({ type: 'set_default_background', spec })).toEqual({ ok: false, error: 'Unknown action.' })
    }
  })
})

describe('image and video cues (A3)', () => {
  it('adds a picked file as a media item with one cue, selected', () => {
    const { add, show } = setUp()
    add(PICTURE, null)
    add(CLIP)
    expect(show.view().items.slice(2).map((i) => [i.id, i.title, i.cues.map((c) => [c.section, c.media, c.lines])])).toEqual([
      ['media-3', 'welcome', [['Image', 'image', []]]],
      ['media-4', 'announce', [['Video', 'video', []]]],
    ])
    expect(show.view().selectedItemId).toBe('media-4')
    expect(show.view().items[3]?.cues[0]?.thumb.layers.map((l) => l.kind)).toEqual(['media'])
  })

  it('an image cue fills the Slide layer and leaves the background playing', () => {
    const { ok, add, last, show } = setUp()
    add(PICTURE, null)
    ok({ type: 'go_to_cue', itemId: 'own', cueIndex: 1 }, { type: 'next' })
    expect(drawn(last())).toEqual(['background:{"type":"media","ref":{"type":"builtin","id":"aurora"}}:0', 'media:welcome.png'])
    expect(show.view().layers.find((l) => l.kind === 'slide')).toMatchObject({ name: 'welcome', detail: 'Image' })
    expect(show.view().video).toBeNull()
  })

  it('loads the next video while the cue before it is live, then starts it on every screen a little ahead', () => {
    const { ok, add, last, show, now } = setUp()
    add(CLIP, 75)
    ok({ type: 'go_to_cue', itemId: 'own', cueIndex: 1 })
    expect(last()?.preload).toEqual(['sb-media://file/%2Fmedia%2Fannounce.mp4'])

    ok({ type: 'next' })
    const layer = last()?.layers.find((l) => l.kind === 'media')
    expect(layer).toMatchObject({ media: CLIP, clock: { playing: true, startAt: now() + 150 } })
    expect(last()?.preload).toBeUndefined()
    expect(show.view().video).toEqual({
      itemId: 'media-3',
      slideId: 'media-3-1',
      title: 'announce',
      url: 'sb-media://file/%2Fmedia%2Fannounce.mp4',
      duration: 75,
      clock: { playing: true, startAt: now() + 150 },
      sound: true,
      volume: 1,
      end: 'hold',
    })
    expect(show.view().layers.find((l) => l.kind === 'slide')).toMatchObject({ detail: 'Video · 1:15 · sound on' })
  })

  it('pause holds the position, play resumes from it, seek and restart reschedule the start', () => {
    const { ok, add, show, tick, now } = setUp()
    add(CLIP, 60)
    ok({ type: 'go_to_cue', itemId: 'media-3', cueIndex: 0 })
    tick(10_150)
    ok({ type: 'pause_video' })
    expect(show.view().video?.clock).toEqual({ playing: false, position: 10 })
    ok({ type: 'pause_video' })
    expect(show.view().video?.clock).toEqual({ playing: false, position: 10 })
    tick(5000)
    ok({ type: 'seek_video', seconds: 30 })
    expect(show.view().video?.clock).toEqual({ playing: false, position: 30 })
    ok({ type: 'play_video' })
    expect(show.view().video?.clock).toEqual({ playing: true, startAt: now() + 150 - 30_000 })
    ok({ type: 'play_video' })
    expect(show.view().video?.clock).toEqual({ playing: true, startAt: now() + 150 - 30_000 })
    ok({ type: 'seek_video', seconds: 99 })
    expect(show.view().video?.clock).toEqual({ playing: true, startAt: now() + 150 - 60_000 })
    ok({ type: 'seek_video', seconds: -4 })
    expect(show.view().video?.clock).toEqual({ playing: true, startAt: now() + 150 })
    tick(2000)
    ok({ type: 'restart_video' })
    expect(show.view().video?.clock).toEqual({ playing: true, startAt: now() + 150 })
  })

  it('play after the end starts again from the beginning', () => {
    const { ok, add, show, tick, now } = setUp()
    add(CLIP, 20)
    ok({ type: 'go_to_cue', itemId: 'media-3', cueIndex: 0 })
    tick(25_000)
    ok({ type: 'pause_video' })
    expect(show.view().video?.clock).toEqual({ playing: false, position: 20 })
    ok({ type: 'play_video' })
    expect(show.view().video?.clock).toEqual({ playing: true, startAt: now() + 150 })
  })

  it('play after the end, without a pause, replays from 0:00 (A3 §5.2)', () => {
    const { ok, add, show, tick, now } = setUp()
    add(CLIP, 20)
    ok({ type: 'go_to_cue', itemId: 'media-3', cueIndex: 0 })
    tick(25_000)
    ok({ type: 'play_video' })
    expect(show.view().video?.clock).toEqual({ playing: true, startAt: now() + 150 })
  })

  it('restart goes to 0:00 and keeps a paused video paused (A3 §5.4)', () => {
    const { ok, add, show, tick } = setUp()
    add(CLIP, 20)
    ok({ type: 'go_to_cue', itemId: 'media-3', cueIndex: 0 })
    tick(5150)
    ok({ type: 'pause_video' }, { type: 'restart_video' })
    expect(show.view().video?.clock).toEqual({ playing: false, position: 0 })
  })

  it('clearing the Slide layer stops the video where it is; restoring brings it back paused (A3 §5.9)', () => {
    const { ok, add, show, tick } = setUp()
    add(CLIP, 60)
    ok({ type: 'go_to_cue', itemId: 'media-3', cueIndex: 0 })
    tick(10_150)
    ok({ type: 'clear_layer', layer: 'slide' })
    expect(show.view().video?.clock).toEqual({ playing: false, position: 10 })
    tick(30_000)
    ok({ type: 'restore_layer', layer: 'slide' })
    expect(show.view().video?.clock).toEqual({ playing: false, position: 10 })
    ok({ type: 'clear_all' })
    expect(show.view().video?.clock).toEqual({ playing: false, position: 10 })
  })

  it('a paused video seeks before its start to 0', () => {
    const { ok, add, show } = setUp()
    add(CLIP, 20)
    ok({ type: 'go_to_cue', itemId: 'media-3', cueIndex: 0 }, { type: 'pause_video' })
    expect(show.view().video?.clock).toEqual({ playing: false, position: 0 })
  })

  it('leaving the video cue stops its clock; transport actions then say no video is live', () => {
    const { ok, add, show } = setUp()
    add(CLIP)
    ok({ type: 'go_to_cue', itemId: 'media-3', cueIndex: 0 }, { type: 'prev' })
    expect(show.view().video).toBeNull()
    for (const type of ['play_video', 'pause_video', 'restart_video'] as const) {
      expect(show.act({ type })).toEqual({ ok: false, error: 'No video or audio cue is live.' })
    }
  })

  it('turns a cue’s sound off and sets its volume', () => {
    const { ok, add, show } = setUp()
    add(CLIP)
    ok({ type: 'go_to_cue', itemId: 'media-3', cueIndex: 0 }, { type: 'set_cue_video', itemId: 'media-3', slideId: 'media-3-1', sound: false, volume: 0.5 })
    expect(show.view().video).toMatchObject({ sound: false, volume: 0.5 })
    ok({ type: 'set_cue_video', itemId: 'media-3', slideId: 'media-3-1' })
    expect(show.view().video).toMatchObject({ sound: false, volume: 0.5 })
    expect(show.view().layers.find((l) => l.kind === 'slide')).toMatchObject({ detail: 'Video · 1:30 · sound off' })
  })

  it('refuses video settings for something that is not a video cue, and malformed media actions', () => {
    const { add, show } = setUp()
    add(PICTURE, null)
    expect(show.act({ type: 'set_cue_video', itemId: 'media-3', slideId: 'media-3-1', sound: true })).toEqual({ ok: false, error: 'No such video cue.' })
    expect(show.act({ type: 'set_cue_video', itemId: 'hymn', slideId: 'hymn-1', sound: true })).toEqual({ ok: false, error: 'No such video cue.' })
    for (const action of [
      { type: 'set_cue_video', itemId: 'media-3', slideId: 'media-3-1', volume: 2 },
      { type: 'set_cue_video', itemId: 'media-3', slideId: 'media-3-1', sound: 'yes' },
      { type: 'set_cue_video', itemId: 'media-3' },
      { type: 'seek_video', seconds: Number.NaN },
      { type: 'seek_video' },
      { type: 'add_media', file: CLIP, duration: -1 },
      { type: 'add_media', file: { ...CLIP, name: 3 }, duration: 3 },
      { type: 'add_media', file: CLIP },
    ]) {
      expect(show.act(action)).toEqual({ ok: false, error: 'Unknown action.' })
    }
    // An audio file is a cue of its own now, not a malformed action.
    expect(show.act({ type: 'add_media', file: { ...CLIP, kind: 'audio' }, duration: 3 })).toEqual({ ok: true })
  })
})

describe('media items beside songs (slices 1 and 3 with A3)', () => {
  it('has no lyrics to edit or style, and Build shows it with no sections', () => {
    const { add, show } = setUp()
    add(PICTURE, null)
    expect(show.act({ type: 'update_slide', itemId: 'media-3', slideId: 'media-3-1', lines: ['x'] })).toEqual({ ok: false, error: 'Only songs have lyrics to edit.' })
    expect(show.act({ type: 'set_arrangement', itemId: 'media-3', sectionIds: [] })).toEqual({ ok: false, error: 'Only songs have lyrics to edit.' })
    expect(show.act({ type: 'set_lyric_style', scope: 'item', itemId: 'media-3', style: { caps: true } })).toEqual({ ok: false, error: 'Pick a song to style.' })
    expect(show.view().items[2]).toMatchObject({ id: 'media-3', sections: [], arrangement: [], style: null })
  })

  it('stays as it is when a style goes to every song, and can be deleted', () => {
    const { ok, add, show } = setUp()
    add(PICTURE, null)
    ok({ type: 'set_lyric_style', scope: 'item', itemId: 'hymn', style: { caps: true } }, { type: 'apply_style_to_all_songs', from: 'item', itemId: 'hymn' })
    expect(show.view().items.map((i) => i.style)).toEqual([null, null, null])
    expect(show.view().serviceStyle).toEqual({ caps: true })
    expect(show.view().items[2]?.cues[0]?.thumb.layers.map((l) => l.kind)).toEqual(['media'])
    ok({ type: 'delete_item', itemId: 'media-3' })
    expect(show.view().items.map((i) => i.id)).toEqual(['hymn', 'own'])
  })
})

describe('the media door (spec 1.1, Q-G)', () => {
  it('serves only the files the service references', () => {
    const { ok, add, show } = setUp()
    expect(referencedPaths(show.state().service)).toEqual(new Set())
    add(CLIP)
    ok({ type: 'set_default_background', spec: loopSpec })
    expect(referencedPaths(show.state().service)).toEqual(new Set(['/media/loop.mp4', '/media/announce.mp4']))
  })

  it('never lets a page bring in a new file: those come through the open dialog only', () => {
    const { ok, show } = setUp()
    const state = () => show.state().service
    expect(pageMayAct({ type: 'add_media', file: CLIP, duration: 3 }, state())).toBe(false)
    expect(pageMayAct({ type: 'set_default_background', spec: loopSpec }, state())).toBe(false)
    expect(pageMayAct({ type: 'set_default_background', spec: { media: { type: 'color', value: '#000000' }, dim: 0 } }, state())).toBe(true)
    expect(pageMayAct({ type: 'set_default_background', spec: { media: { type: 'media', ref: { type: 'builtin', id: 'aurora' } }, dim: 0 } }, state())).toBe(true)
    expect(pageMayAct({ type: 'next' }, state())).toBe(true)
    expect(pageMayAct('junk', state())).toBe(true)
    ok({ type: 'set_default_background', spec: loopSpec })
    expect(pageMayAct({ type: 'set_default_background', spec: loopSpec }, state())).toBe(true)
  })
})

it('A2 uses a song override only for that song and returns to the default when removed', () => {
  const { show, ok, last } = setUp()
  const action = { type: 'set_item_background' as const, itemId: 'hymn', spec: loopSpec }
  expect(pageMayAct(action, service())).toBe(false)
  ok({ type: 'go_to_cue', itemId: 'hymn', cueIndex: 0 }, action)
  expect(referencedPaths(show.state().service).has(LOOP.path)).toBe(true)
  expect(drawn(last())).toEqual([`background:${JSON.stringify(loopSpec.media)}:0.2`, 'hymn one'])
  ok({ type: 'set_default_background', spec: { media: { type: 'color', value: '#010203' }, dim: 0 } })
  expect(drawn(last())[0]).toContain(LOOP.path)
  ok({ ...action, spec: null })
  expect(drawn(last())[0]).toContain('#010203')
})

it.each([PICTURE, CLIP])('A3 Fill crops $kind on the output and Fit restores the whole picture', file => {
  const { ok, add, last } = setUp()
  add(file)
  ok({ type: 'go_to_cue', itemId: 'media-3', cueIndex: 0 })
  for (const fit of ['fill', 'fit'] as const) {
    ok({ type: 'set_cue_video', itemId: 'media-3', slideId: 'media-3-1', fit })
    expect(last()?.layers).toContainEqual(expect.objectContaining({ kind: 'media', fit }))
  }
})

const backdrop = (snapshot: Snapshot | undefined) => {
  const layer = snapshot?.layers.find((l) => l.kind === 'background')
  return layer?.kind !== 'background' ? 'none' : layer.media.type === 'color' ? layer.media.value : layer.media.ref.type === 'file' ? layer.media.ref.name : layer.media.ref.id
}

const files = (show: ReturnType<typeof setUp>['show']) => show.view().media.map((m) => [m.file.name, m.duration, m.used])

describe('media put on one slide', () => {
  const picture: BackgroundSpec = { media: { type: 'media', ref: PICTURE }, dim: 0 }
  const put = (itemId: string, slideId: string, spec: BackgroundSpec | null = picture): Action => ({ type: 'set_slide_background', itemId, slideId, spec })

  it('goes with a slide that is duplicated or split, and not onto other new slides', () => {
    const { ok, show } = setUp()
    ok(put('hymn', 'hymn-2'), { type: 'edit_slides', itemId: 'hymn', sections: [{ id: 'v', slides: [
      { id: 'hymn-1', lines: ['hymn one'] }, { id: 'hymn-2', lines: ['hymn'] }, { copyOf: 'hymn-2', lines: ['two'] }, { lines: ['new'] },
    ] }] })
    expect(show.view().items[0]?.cues.map((c) => [c.lines[0], c.background])).toEqual([
      ['hymn one', undefined], ['hymn', 'welcome.png'], ['two', 'welcome.png'], ['new', undefined],
    ])
  })

  it('restores the prior background when the editor removes the previewed slide', () => {
    const { ok, last } = setUp()
    ok({ type: 'end_show' }, { type: 'set_default_background', spec: loopSpec },
      { type: 'add_text_item', title: 'Sermon', text: 'One\n\nTwo' }, put('text-3', 'text-3-1'),
      { type: 'go_to_cue', itemId: 'text-3', cueIndex: 0 },
      { type: 'edit_slides', itemId: 'text-3', sections: [{ id: 'text-3', slides: [{ id: 'text-3-2', lines: ['Two'] }] }] },
      { type: 'go_live' })
    expect(backdrop(last())).toBe('loop.mp4')
  })

  it('plays behind that slide only: the song background comes back on the next one', () => {
    const { ok, last, show } = setUp()
    ok({ type: 'set_default_background', spec: loopSpec }, put('hymn', 'hymn-2'), { type: 'go_to_cue', itemId: 'hymn', cueIndex: 0 })
    expect(backdrop(last())).toBe('loop.mp4')
    expect(show.view().items[0]?.cues.map((c) => [c.slideId, c.background, backdrop(c.thumb)])).toEqual([
      ['hymn-1', undefined, 'loop.mp4'],
      ['hymn-2', 'welcome.png', 'welcome.png'],
    ])
    ok({ type: 'next' })
    expect(backdrop(last())).toBe('welcome.png')
    ok({ type: 'prev' })
    expect(backdrop(last())).toBe('loop.mp4')
  })

  it('reaches the screens at once on the shown slide, survives a new default, and leaves when removed or undone', () => {
    const { ok, last } = setUp()
    ok({ type: 'go_to_cue', itemId: 'hymn', cueIndex: 0 }, put('hymn', 'hymn-1'))
    expect(backdrop(last())).toBe('welcome.png')
    ok({ type: 'set_default_background', spec: loopSpec }, { type: 'set_item_background', itemId: 'hymn', spec: loopSpec })
    expect(backdrop(last())).toBe('welcome.png')
    ok(put('hymn', 'hymn-1', null))
    expect(backdrop(last())).toBe('loop.mp4')
    ok({ type: 'end_show' }, put('hymn', 'hymn-1'), { type: 'undo' }, { type: 'go_live' })
    expect(backdrop(last())).toBe('loop.mp4')
  })

  it('a cleared background stays cleared between slides that share one', () => {
    const { ok, last } = setUp()
    ok({ type: 'go_to_cue', itemId: 'hymn', cueIndex: 0 }, { type: 'clear_layer', layer: 'background' }, { type: 'next' })
    expect(backdrop(last())).toBe('none')
  })

  it('on a text item stays up until another slide brings its own, and goes when removed', () => {
    const { ok, last } = setUp()
    ok({ type: 'add_text_item', title: 'Sermon', text: 'One\n\nTwo' }, { type: 'go_to_cue', itemId: 'text-3', cueIndex: 0 })
    expect(backdrop(last())).toBe('none')
    ok(put('text-3', 'text-3-1'))
    expect(backdrop(last())).toBe('welcome.png')
    ok({ type: 'next' })
    expect(backdrop(last())).toBe('welcome.png')
    ok({ type: 'prev' }, put('text-3', 'text-3-1', null))
    expect(backdrop(last())).toBe('none')
  })

  it('on the last slide of a song, gives way to the song background when a text item follows', () => {
    const { ok, last } = setUp()
    ok({ type: 'set_item_background', itemId: 'own', spec: loopSpec }, { type: 'go_to_cue', itemId: 'own', cueIndex: 0 },
      { type: 'add_text_item', title: 'Sermon', text: 'One' }, put('own', 'own-2'), { type: 'go_to_cue', itemId: 'own', cueIndex: 1 })
    expect(backdrop(last())).toBe('welcome.png')
    ok({ type: 'next' })
    expect(backdrop(last())).toBe('loop.mp4')
  })

  it('taken off a shown text slide, or undone, brings back the background that played before it', () => {
    const { ok, last } = setUp()
    ok({ type: 'set_item_background', itemId: 'own', spec: loopSpec }, { type: 'go_to_cue', itemId: 'own', cueIndex: 0 },
      { type: 'add_text_item', title: 'Sermon', text: 'One\n\nTwo' }, { type: 'go_to_cue', itemId: 'own', cueIndex: 1 }, { type: 'next' })
    ok(put('text-3', 'text-3-1'))
    expect(backdrop(last())).toBe('welcome.png')
    ok(put('text-3', 'text-3-1', null))
    expect(backdrop(last())).toBe('loop.mp4')
    ok(put('text-3', 'text-3-1'), { type: 'next' }, { type: 'prev' })
    expect(backdrop(last())).toBe('welcome.png')
    ok(put('text-3', 'text-3-1', null))
    expect(backdrop(last())).toBe('loop.mp4')
    ok({ type: 'end_show' }, put('text-3', 'text-3-1'), { type: 'undo' }, { type: 'go_live' })
    expect(backdrop(last())).toBe('loop.mp4')
  })

  it('leaves the screens when an off-air lyrics edit changes the words of the shown slide', () => {
    const { ok, last, show } = setUp()
    ok({ type: 'end_show' }, { type: 'set_default_background', spec: loopSpec }, { type: 'add_song_from_lyrics', title: 'Grace', lyrics: 'One\nTwo' })
    const id = String(show.view().selectedItemId)
    ok({ type: 'go_to_cue', itemId: id, cueIndex: 0 }, put(id, String(show.view().items.find((i) => i.id === id)?.cues[0]?.slideId)),
      { type: 'edit_lyrics', scope: 'service', itemId: id, lyrics: 'Zero\nTwo', linesPerSlide: 2 }, { type: 'go_live' })
    expect(backdrop(last())).toBe('loop.mp4')
  })

  it('stays on one of two slides with the same words when the lyrics are edited', () => {
    const { ok, show } = setUp()
    ok({ type: 'add_song_from_lyrics', title: 'Praise', lyrics: '[Verse 1]\nHallelujah\n\n[Verse 2]\nHallelujah' })
    const id = String(show.view().selectedItemId)
    const backgrounds = () => show.view().items.find((i) => i.id === id)?.cues.map((c) => c.background)
    ok(put(id, String(show.view().items.find((i) => i.id === id)?.cues[1]?.slideId)))
    expect(backgrounds()).toEqual([undefined, 'welcome.png'])
    ok({ type: 'edit_lyrics', scope: 'service', itemId: id, lyrics: '[Verse 1]\nHallelujah\n\n[Verse 2]\nHallelujah\n\n[Verse 3]\nAmen', linesPerSlide: 2 })
    expect(backgrounds()).toEqual([undefined, 'welcome.png', undefined])
  })

  it('names the slide on screen even after its section leaves the arrangement', () => {
    const { ok, show } = setUp()
    ok({ type: 'go_to_cue', itemId: 'hymn', cueIndex: 0 }, { type: 'set_arrangement', scope: 'service', itemId: 'hymn', sectionIds: [] })
    expect(show.view()).toMatchObject({ live: null, onScreen: { itemId: 'hymn', slideId: 'hymn-1' } })
  })

  it('dropped from Finder: refuses sound, and a slide that went live since, unless the operator said yes', () => {
    const { ok, show } = setUp()
    ok({ type: 'set_default_background', spec: loopSpec }, { type: 'go_to_cue', itemId: 'hymn', cueIndex: 0 })
    const dimmed = { ...picture, dim: 0.2 }
    const drop = (slideId: string, confirmed: boolean, file = PICTURE) => slideDrop(show.state(), file, 'hymn', slideId, confirmed)
    expect(drop('hymn-1', false)).toBe('That slide went live. Drop the file again to change it.')
    expect(drop('hymn-1', true)).toEqual(put('hymn', 'hymn-1', dimmed))
    expect(drop('hymn-2', false)).toEqual(put('hymn', 'hymn-2', dimmed))
    expect(drop('hymn-2', true, { type: 'file', path: '/media/song.mp3', kind: 'audio', name: 'song.mp3' })).toContain("Sound can't go on a slide")
    ok({ type: 'end_show' })
    expect(drop('hymn-1', false)).toEqual(put('hymn', 'hymn-1', dimmed))
  })

  it('is refused on a media cue or a slide that is not there', () => {
    const { add, show } = setUp()
    add(PICTURE, null)
    for (const action of [put('media-3', 'media-3-1'), put('hymn', 'gone'), put('gone', 'hymn-1')]) {
      expect(show.act(action)).toEqual({ ok: false, error: 'Choose a slide with words.' })
    }
  })

  it('stays on slides whose words did not change when the lyrics are edited, and out of the song library', () => {
    const { ok, show } = setUp()
    ok({ type: 'add_song_from_lyrics', title: 'Grace', lyrics: 'One\nTwo\n\nThree\nFour' })
    const id = String(show.view().selectedItemId)
    const slideId = String(show.view().items.find((i) => i.id === id)?.cues[1]?.slideId)
    ok(put(id, slideId), { type: 'edit_lyrics', scope: 'library', itemId: id, lyrics: 'Zero\nTwo\n\nNew\nSlide\n\nThree\nFour', linesPerSlide: 2 })
    expect(show.view().items.find((i) => i.id === id)?.cues.map((c) => c.background)).toEqual([undefined, undefined, 'welcome.png'])
    expect(JSON.stringify(show.state().library)).not.toContain('welcome.png')
  })
})

describe('the media bin', () => {
  it('keeps files without adding cues, once each, and the media door serves them', () => {
    const { ok, show } = setUp()
    ok({ type: 'add_to_bin', file: PICTURE, duration: null }, { type: 'add_to_bin', file: PICTURE, duration: null }, { type: 'add_to_bin', file: CLIP, duration: 9 })
    expect(files(show)).toEqual([['welcome.png', null, false], ['announce.mp4', 9, false]])
    expect(show.view().items).toHaveLength(2)
    expect(referencedPaths(show.state().service)).toEqual(new Set([PICTURE.path, CLIP.path]))
  })

  it('also lists files in use, with the length their cue knows', () => {
    const { add, ok, show } = setUp()
    ok({ type: 'set_default_background', spec: { media: { type: 'media', ref: CLIP }, dim: 0 } })
    add(CLIP, 12)
    ok({ type: 'set_item_background', itemId: 'own', spec: loopSpec })
    expect(files(show)).toEqual([['announce.mp4', 12, true], ['loop.mp4', null, true]])
  })

  it('adds a cue from the bin where it is dropped, or at the end', () => {
    const { ok, show } = setUp()
    ok({ type: 'add_to_bin', file: CLIP, duration: 9 }, { type: 'add_bin_cue', path: CLIP.path, before: 'own' }, { type: 'add_bin_cue', path: CLIP.path })
    expect(show.view().items.map((i) => i.title)).toEqual(['hymn', 'announce', 'own', 'announce'])
    expect(show.view().items[1]?.cues[0]?.duration).toBe(9)
    expect(show.act({ type: 'add_bin_cue', path: '/etc/hosts' })).toEqual({ ok: false, error: 'That media is not in the bin.' })
    // A video known only as a background has no length to play it by.
    ok({ type: 'set_default_background', spec: loopSpec })
    expect(show.act({ type: 'add_bin_cue', path: LOOP.path })).toEqual({ ok: false, error: 'Add this file again with Add media to use it as a cue.' })
  })

  it('removes a file only while nothing uses it', () => {
    const { ok, show } = setUp()
    ok({ type: 'add_to_bin', file: PICTURE, duration: null }, { type: 'add_to_bin', file: CLIP, duration: 9 },
      { type: 'set_slide_background', itemId: 'hymn', slideId: 'hymn-1', spec: { media: { type: 'media', ref: PICTURE }, dim: 0 } })
    expect(show.act({ type: 'remove_from_bin', path: PICTURE.path })).toEqual({ ok: false, error: 'The service uses that media. Take it off its slides and cues first.' })
    expect(show.act({ type: 'remove_from_bin', path: '/gone.png' })).toMatchObject({ ok: false })
    ok({ type: 'remove_from_bin', path: CLIP.path })
    expect(files(show)).toEqual([['welcome.png', null, true]])
    ok({ type: 'set_slide_background', itemId: 'hymn', slideId: 'hymn-1', spec: null }, { type: 'remove_from_bin', path: PICTURE.path })
    expect(show.state().service).not.toHaveProperty('mediaBin')
  })

  it('leaves out the pages of a PDF deck, which still play, unless one is used elsewhere too', () => {
    const { ok, show } = setUp()
    ok({ type: 'add_to_bin', file: PICTURE, duration: null },
      { type: 'add_deck', title: 'Grace', after: null, pages: [{ page: 1, file: page(1) }, { page: 2, file: page(2) }] })
    expect(files(show)).toEqual([['welcome.png', null, false]])
    expect([...referencedPaths(show.state().service)]).toEqual([PICTURE.path, page(1).path, page(2).path])
    ok({ type: 'set_slide_background', itemId: 'hymn', slideId: 'hymn-1', spec: { media: { type: 'media', ref: page(2) }, dim: 0 } })
    expect(show.view().media.map((m) => [m.file.path, m.used])).toEqual([[PICTURE.path, false], [page(2).path, true]])
  })

  it('lists a file once when another is relinked to it', () => {
    const { ok, show } = setUp()
    ok({ type: 'add_to_bin', file: CLIP, duration: 9 }, { type: 'add_to_bin', file: LOOP, duration: 5 }, { type: 'end_show' })
    expect(show.act(new RelinkMedia(CLIP.path, LOOP, 5))).toEqual({ ok: true })
    expect(files(show)).toEqual([['loop.mp4', 5, false]])
  })

  it('a page can put bin files on slides but never bring in a new one', () => {
    const { ok, show } = setUp()
    const slideAction = { type: 'set_slide_background', itemId: 'hymn', slideId: 'hymn-1', spec: { media: { type: 'media', ref: PICTURE }, dim: 0 } }
    expect(pageMayAct({ type: 'add_to_bin', file: PICTURE, duration: null }, show.state().service)).toBe(false)
    expect(pageMayAct(slideAction, show.state().service)).toBe(false)
    ok({ type: 'add_to_bin', file: PICTURE, duration: null })
    expect(pageMayAct(slideAction, show.state().service)).toBe(true)
  })

  it('refuses malformed bin and slide actions', () => {
    const { ok, show } = setUp()
    ok({ type: 'add_to_bin', file: CLIP, duration: 9 })
    for (const action of [
      { type: 'add_to_bin', file: PICTURE, duration: 'long' },
      { type: 'add_to_bin', file: PICTURE, duration: -1 },
      { type: 'add_to_bin', file: { ...PICTURE, path: 'relative.png' }, duration: null },
      { type: 'remove_from_bin' },
      { type: 'add_bin_cue' },
      { type: 'add_bin_cue', path: CLIP.path, before: 3 },
      { type: 'set_slide_background', itemId: 'hymn', spec: null },
      { type: 'set_slide_background', slideId: 'hymn-1', spec: null },
      { type: 'set_slide_background', itemId: 'hymn', slideId: 'hymn-1', spec: { media: 'loop' } },
    ]) expect(show.act(action)).toEqual({ ok: false, error: 'Unknown action.' })
    ok({ type: 'add_bin_cue', path: CLIP.path, before: null })
    expect(show.view().items.at(-1)?.title).toBe('announce')
  })
})
