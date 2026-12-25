import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { FADE_OUT_MS, fadeLevel, glide, musicLevel, type AudioCue, type MusicCue } from '../../shared/audio'
import type { FileRef } from '../../shared/media'
import type { Action, DisplayInfo } from '../../shared/model'
import { FakeDisplays } from '../fake-displays'
import { callTool } from '../mcp-tools'
import { runShow } from '../outputs'
import { emptyService } from '../songs'
import { audioCue } from './audio-output'
import { RelinkMedia } from './check-service'
import { musicCue } from './music'

const laptop: DisplayInfo = { id: '1', label: 'Built-in', bounds: { x: 0, y: 0, width: 1512, height: 982 } }
const BED: FileRef = { type: 'file', path: '/media/bed.mp3', kind: 'audio', name: 'bed.mp3' }
const OTHER: FileRef = { type: 'file', path: '/media/other.mp3', kind: 'audio', name: 'other.mp3' }
const CLIP: FileRef = { type: 'file', path: '/media/clip.mp4', kind: 'video', name: 'clip.mp4' }
const bed = { itemId: 'media-1', slideId: 'media-1-1' }
const takeBed: Action = { type: 'go_to_cue', itemId: 'media-1', cueIndex: 0 }
const markBed: Action = { type: 'set_cue_video', ...bed, music: true }
const next: Action = { type: 'next' }

beforeEach(() => {
  vi.useFakeTimers({ now: 10_000 })
})
afterEach(() => {
  vi.useRealTimers()
})

/** A 60 s track, three announcement slides, a 20 s video with sound and a second track. */
function setUp(live = true) {
  const show = runShow(new FakeDisplays([laptop]), { open: () => ({ show: () => undefined, close: () => undefined }) },
    { getBounds: () => laptop.bounds, setBounds: () => undefined }, emptyService())
  const ok = (...actions: Action[]) => {
    for (const action of actions) expect(show.act(action)).toEqual({ ok: true })
  }
  ok({ type: 'add_screen', name: 'Main', target: { type: 'window' } }, { type: 'add_media', file: BED, duration: 60 },
    { type: 'add_text_item', title: 'News', text: 'One\n\nTwo\n\nThree' },
    { type: 'add_media', file: CLIP, duration: 20 }, { type: 'add_media', file: OTHER, duration: 30 })
  if (live) ok({ type: 'go_live' })
  return { show, ok, playing: () => musicCue(show.state()) }
}

describe('a music bed across slides (issue 16)', () => {
  it('keeps one clock through three slide changes, repeats, and leaves the Slide layer to the slides', () => {
    const { show, ok, playing } = setUp()
    ok(markBed, takeBed)
    const started = playing()
    expect(started).toEqual({ url: 'sb-media://file/%2Fmedia%2Fbed.mp3', clock: { playing: true, startAt: 10_150, loop: true }, duration: 60, volume: 1 })
    expect(show.view().layers.find(l => l.kind === 'slide')?.detail).toBe('Music · 1:00 · keeps playing')
    for (const line of ['One', 'Two', 'Three']) {
      vi.advanceTimersByTime(40_000)
      ok(next)
      expect(show.view().screens[0]?.label).toBe(line)
      expect(playing()).toEqual(started)
      expect(audioCue(show.state())).toBeNull()
    }
    ok({ type: 'clear_all' })
    expect(playing()).toEqual(started)
  })

  it('an audio cue that is not marked still stops at the next cue', () => {
    const { show, ok, playing } = setUp()
    ok(takeBed, next)
    expect(playing()).toBeNull()
    expect(audioCue(show.state())).toBeNull()
  })

  it('marking the track that is playing carries it on without a restart; a paused one waits for Play', () => {
    const { show, ok, playing } = setUp()
    ok(takeBed)
    vi.advanceTimersByTime(5150)
    ok(markBed)
    expect(playing()?.clock).toEqual({ playing: true, startAt: 10_150, loop: true })
    expect(audioCue(show.state())).toBeNull()

    ok({ type: 'stop_music' }, { ...markBed, music: false }, takeBed)
    vi.advanceTimersByTime(4150)
    ok({ type: 'pause_video' }, markBed)
    expect(playing()).toBeNull()
    expect(show.view().video).toMatchObject({ music: true, clock: { playing: false, position: 4 } })
    ok({ type: 'play_video' })
    expect(playing()?.clock).toEqual({ playing: true, startAt: Date.now() + 150 - 4000, loop: true })
  })

  it('marking a finished track does not start it again', () => {
    const { show, ok, playing } = setUp()
    ok(takeBed)
    vi.advanceTimersByTime(60_150)
    ok(markBed)
    expect(playing()).toBeNull()
    expect(show.view().video?.clock).toEqual({ playing: false, position: 60 })
  })

  it('coming back to its cue leaves it playing; another bed replaces it; taken as a plain cue it plays once', () => {
    const { show, ok, playing } = setUp()
    ok(markBed, takeBed, next)
    vi.advanceTimersByTime(3000)
    ok(takeBed)
    expect(playing()?.clock).toMatchObject({ startAt: 10_150 })
    ok({ type: 'set_cue_video', itemId: 'media-4', slideId: 'media-4-1', music: true }, { type: 'go_to_cue', itemId: 'media-4', cueIndex: 0 })
    expect(show.view().music).toMatchObject({ title: 'other', duration: 30 })
    ok({ type: 'set_cue_video', itemId: 'media-4', slideId: 'media-4-1', music: false }, { type: 'go_to_cue', itemId: 'media-4', cueIndex: 0 })
    expect(playing()).toBeNull()
    expect(audioCue(show.state())?.url).toContain('other.mp3')
  })

  it('runs on under a video with its own sound', () => {
    const { show, ok, playing } = setUp()
    ok(markBed, takeBed, { type: 'go_to_cue', itemId: 'media-3', cueIndex: 0 })
    expect(audioCue(show.state())?.url).toContain('clip.mp4')
    expect(playing()?.clock).toMatchObject({ startAt: 10_150 })
  })

  it('comes back when the last video holds its final frame, even if that video would go to the next cue', () => {
    const { show, ok } = setUp()
    const level = () => {
      const music = musicCue(show.state())
      return music && musicLevel(music, audioCue(show.state()), Date.now())
    }
    ok({ type: 'delete_item', itemId: 'media-4' },
      { type: 'set_cue_video', itemId: 'media-3', slideId: 'media-3-1', end: 'advance' },
      markBed, takeBed, { type: 'go_to_cue', itemId: 'media-3', cueIndex: 0 })
    expect(level()).toBe(0)
    vi.advanceTimersByTime((show.state().video?.duration ?? 0) * 1000 + 1000)
    expect(show.state().video).toMatchObject({ playing: false })
    expect(level()).toBeGreaterThan(0)
  })

  it('takes its volume and mute from the cue, and follows the master volume', () => {
    const { show, ok } = setUp()
    ok(markBed, takeBed, next, { type: 'set_cue_video', ...bed, volume: 0.5 })
    expect(musicCue(show.state(), 0.5)?.volume).toBe(0.25)
    ok({ type: 'set_cue_video', ...bed, sound: false })
    expect(musicCue(show.state(), 0.5)?.volume).toBe(0)
    expect(show.view().music).toMatchObject({ sound: false, volume: 0.5 })
  })
})

describe('fading out and stopping', () => {
  it('fades to silence over five seconds, then stops by itself', () => {
    const { show, ok, playing } = setUp()
    ok(markBed, takeBed, next)
    ok({ type: 'fade_out_music' })
    const { fadeAt } = playing() ?? {}
    expect(fadeAt).toBe(10_000)
    vi.advanceTimersByTime(2500)
    ok({ type: 'fade_out_music' }, next)
    expect(playing()?.fadeAt).toBe(10_000)
    vi.advanceTimersByTime(2499)
    expect(playing()).not.toBeNull()
    vi.advanceTimersByTime(1)
    expect(playing()).toBeNull()
    expect(show.view().music).toBeNull()
  })

  it('Keep brings a fading bed back, and its old deadline no longer stops it', () => {
    const { ok, playing } = setUp()
    ok(markBed, takeBed, { type: 'fade_out_music' })
    vi.advanceTimersByTime(2000)
    ok({ type: 'keep_music' })
    vi.advanceTimersByTime(20_000)
    expect(playing()).toMatchObject({ clock: { startAt: 10_150 } })
    expect(playing()).not.toHaveProperty('fadeAt')
  })

  it('Stop interrupts a fade at once, and the next cue still works', () => {
    const { show, ok, playing } = setUp()
    ok(markBed, takeBed, { type: 'fade_out_music' }, { type: 'stop_music' })
    expect(playing()).toBeNull()
    for (const type of ['stop_music', 'fade_out_music', 'keep_music'] as const) {
      expect(show.act({ type })).toEqual({ ok: false, error: 'No music is playing.' })
    }
    ok({ type: 'go_to_cue', itemId: 'media-3', cueIndex: 0 })
    expect(audioCue(show.state())?.url).toContain('clip.mp4')
    ok(takeBed)
    expect(playing()?.clock).toMatchObject({ startAt: Date.now() + 150 })
  })

  it('taking the cue of a fading bed starts it again', () => {
    const { ok, playing } = setUp()
    ok(markBed, takeBed, { type: 'fade_out_music' })
    vi.advanceTimersByTime(1000)
    ok(takeBed)
    expect(playing()).toMatchObject({ clock: { startAt: Date.now() + 150 } })
    expect(playing()).not.toHaveProperty('fadeAt')
  })
})

describe('starting and ending the show', () => {
  it('waits off air, starts with Go Live, and stops with End show', () => {
    const { show, ok, playing } = setUp(false)
    ok(markBed, takeBed, next)
    expect(playing()).toBeNull()
    expect(show.view().music).toMatchObject({ title: 'bed', queued: true, clock: { playing: false, position: 0 } })
    expect(show.act({ type: 'fade_out_music' })).toEqual({ ok: false, error: 'Music has not started yet.' })
    vi.advanceTimersByTime(9000)
    ok({ type: 'go_live' })
    expect(playing()?.clock).toEqual({ playing: true, startAt: Date.now() + 150, loop: true })
    ok({ type: 'end_show' })
    expect(show.view().music).toBeNull()
    ok({ type: 'go_live' })
    expect(playing()).toBeNull()
  })

  it('stopping a waiting bed cancels its start', () => {
    const { ok, playing } = setUp(false)
    ok(markBed, takeBed, { type: 'stop_music' }, { type: 'go_live' })
    expect(playing()).toBeNull()
  })

  it('a bed queued partway through starts there', () => {
    const { ok, playing } = setUp(false)
    ok(takeBed, { type: 'seek_video', seconds: 12 }, markBed, next, { type: 'go_live' })
    expect(playing()?.clock).toMatchObject({ startAt: 10_150 - 12_000 })
  })

  it('refuses to delete the track while it plays; off air, deleting it clears the wait', () => {
    const { show, ok } = setUp()
    ok(markBed, takeBed, next)
    expect(show.act({ type: 'delete_item', itemId: 'media-1' })).toEqual({ ok: false, error: 'That music is playing. Stop it first.' })
    expect(show.view().items.map(i => i.id)).toContain('media-1')
    ok({ type: 'end_show' }, takeBed, next, { type: 'delete_item', itemId: 'media-1' })
    expect(show.view().music).toBeNull()
  })

  it('a replaced file waits from its beginning with its own length', () => {
    const { show, ok } = setUp(false)
    ok(takeBed, { type: 'seek_video', seconds: 50 }, markBed, next)
    expect(show.act(new RelinkMedia(BED.path, { ...BED, path: '/media/short.mp3' }, 40))).toEqual({ ok: true })
    expect(show.view().music).toMatchObject({ duration: 40, queued: true, clock: { position: 0 } })
  })

  it('unmarking a waiting bed stops it starting under other slides', () => {
    const { show, ok, playing } = setUp(false)
    ok(markBed, takeBed, next, { ...markBed, music: false })
    expect(show.view().music).toBeNull()
    ok({ type: 'go_live' })
    expect(playing()).toBeNull()
    expect(audioCue(show.state())).toBeNull()
  })

  it('unmarking a waiting bed on its own cue still starts it with Go Live, as an ordinary cue', () => {
    const { show, ok, playing } = setUp(false)
    ok(markBed, takeBed, { ...markBed, music: false }, { type: 'go_live' })
    expect(playing()).toBeNull()
    expect(audioCue(show.state())?.clock).toEqual({ playing: true, startAt: 10_150 })
  })

  it('unmarking a playing bed on its own cue finishes the current pass, then the next cue ends it', () => {
    const { show, ok, playing } = setUp()
    ok(markBed, takeBed)
    vi.advanceTimersByTime(70_150)
    ok({ ...markBed, music: false })
    expect(playing()).toBeNull()
    expect(audioCue(show.state())?.clock).toEqual({ playing: true, startAt: 70_150 })
    ok(next)
    expect(audioCue(show.state())).toBeNull()
  })

  it.each<[string, Action]>([
    ['under another slide', next],
    ['under a cleared layer', { type: 'clear_all' }],
    ['while it fades', { type: 'fade_out_music' }],
  ])('refuses to unmark a bed playing %s, so it never goes silent or loud by surprise', (_where, action) => {
    const { show, ok, playing } = setUp()
    ok(markBed, takeBed, action)
    const before = playing()
    expect(show.act({ ...markBed, music: false })).toEqual({ ok: false, error: 'That music is playing. Stop it first.' })
    expect(playing()).toEqual(before)
  })

  it('a fade, a timed name and a timed Stage message each end on their own time', () => {
    const { show, ok, playing } = setUp()
    const nameUp = () => show.view().layers.find(l => l.kind === 'lowerThird')?.cleared === false
    ok(markBed, takeBed, next, { type: 'add_screen', name: 'Band', layout: 'stage', target: { type: 'window' } },
      { type: 'set_layer_content', layer: 'lowerThird', content: { title: 'Ann Lee', subtitle: '', hideAfter: 8 } },
      { type: 'set_stage_message', text: 'Wrap up', screenId: null, seconds: 10 }, { type: 'fade_out_music' })
    vi.advanceTimersByTime(FADE_OUT_MS)
    expect([playing(), nameUp(), show.state().stageMessage !== null]).toEqual([null, true, true])
    vi.advanceTimersByTime(3000)
    expect([nameUp(), show.state().stageMessage !== null]).toEqual([false, true])
    vi.advanceTimersByTime(2000)
    expect(show.state().stageMessage).toBeNull()
  })

  it('only audio can be a bed', () => {
    const { show } = setUp()
    expect(show.act({ type: 'set_cue_video', itemId: 'media-3', slideId: 'media-3-1', music: true })).toEqual({ ok: false, error: 'Only audio can keep playing across slides.' })
    expect(show.act({ ...markBed, music: 'yes' })).toEqual({ ok: false, error: 'Unknown action.' })
  })
})

it('a controller over MCP can read, fade, keep and stop the bed', async () => {
  const { show, ok } = setUp()
  ok(markBed, takeBed, next)
  const call = async (tool: string, args: Record<string, unknown>) => await callTool(show, () => Promise.reject(new Error('unused')), tool, args)
  const read = async (): Promise<unknown> => JSON.parse((await call('get_show', {})).content[0]?.text ?? '')
  const command = (name: string) => call('control_music', { command: name })
  vi.advanceTimersByTime(5150)
  expect(await read()).toMatchObject({ music: { itemId: 'media-1', duration: 60, position: 5, queued: false, fading: false, level: 1 } })
  expect((await command('fade_out')).isError).toBeUndefined()
  vi.advanceTimersByTime(2500)
  expect(await read()).toMatchObject({ music: { fading: true, level: 0.5 } })
  await command('keep')
  expect(await read()).toMatchObject({ music: { fading: false, level: 1 } })
  await command('stop')
  expect(await read()).toMatchObject({ music: null })
  expect(await command('stop')).toMatchObject({ isError: true })
})

describe('how loud the bed is', () => {
  const music: MusicCue = { url: 'm', clock: { playing: true, startAt: 0, loop: true }, duration: 60, volume: 0.8 }
  const cue: AudioCue = { url: 'c', clock: { playing: true, startAt: 1000 }, duration: 10, volume: 1 }

  it('is silent under a cue with sound, playing, paused or looping, and returns when that sound ends', () => {
    expect(musicLevel(music, null, 5000)).toBe(0.8)
    expect(musicLevel(music, cue, 10_999)).toBe(0)
    expect(musicLevel(music, cue, 11_000)).toBe(0.8)
    expect(musicLevel(music, { ...cue, clock: { playing: false, position: 3 } }, 90_000)).toBe(0)
    expect(musicLevel(music, { ...cue, clock: { playing: false, position: 10 } }, 90_000)).toBe(0.8)
    expect(musicLevel(music, { ...cue, clock: { playing: true, startAt: 1000, loop: true } }, 90_000)).toBe(0)
  })

  it('falls evenly through a fade', () => {
    expect(fadeLevel(1000, 900)).toBe(1)
    expect(musicLevel({ ...music, fadeAt: 1000 }, null, 1000 + FADE_OUT_MS / 2)).toBe(0.4)
    expect(fadeLevel(1000, 1000 + FADE_OUT_MS * 2)).toBe(0)
  })

  it('moves in small steps and lands on its target', () => {
    expect(glide(0, 1)).toBeCloseTo(0.1)
    expect(glide(1, 0)).toBeCloseTo(0.9)
    expect(glide(0.5, 0.55)).toBeCloseTo(0.55)
  })
})
