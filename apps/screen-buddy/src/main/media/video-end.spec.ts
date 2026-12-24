import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { FileRef, VideoEnd } from '../../shared/media'
import { positionAt } from '../../shared/media'
import type { Action, DisplayInfo, Snapshot } from '../../shared/model'
import { START_AHEAD_MS } from '../../shared/playback'
import { FakeDisplays } from '../fake-displays'
import { runShow, type OutputWindows } from '../outputs'
import { emptyService } from '../songs'

const laptop: DisplayInfo = { id: '1', label: 'Built-in', bounds: { x: 0, y: 0, width: 1512, height: 982 } }
const projector: DisplayInfo = { id: '2', label: 'Projector', bounds: { x: 1512, y: 0, width: 1920, height: 1080 } }
const lobby: DisplayInfo = { id: '3', label: 'Lobby TV', bounds: { x: 3432, y: 0, width: 1920, height: 1080 } }

const CLIP: FileRef = { type: 'file', path: '/media/announce.mp4', kind: 'video', name: 'announce.mp4' }
const PICTURE: FileRef = { type: 'file', path: '/media/welcome.png', kind: 'image', name: 'welcome.png' }
const LENGTH = 90

beforeEach(() => {
  vi.useFakeTimers()
})
afterEach(() => {
  vi.useRealTimers()
})

const wait = (seconds: number) => vi.advanceTimersByTime(seconds * 1000)

/** A 90 second clip live on two screens with the given end mode, then a picture (or nothing) after it in the service. */
function playing(end: VideoEnd, { last = false } = {}) {
  const displays = new FakeDisplays([laptop, projector, lobby])
  const showing = new Map<string, Snapshot>()
  const windows: OutputWindows = {
    open: ({ displayId }) => ({
      show: (snapshot) => showing.set(String(displayId), snapshot),
      close: () => showing.delete(String(displayId)),
    }),
  }
  const show = runShow(displays, windows, { getBounds: () => laptop.bounds, setBounds: () => undefined }, emptyService())
  const ok = (...actions: Action[]) => {
    for (const action of actions) expect(show.act(action)).toEqual({ ok: true })
  }
  ok({ type: 'add_media', file: CLIP, duration: LENGTH })
  if (!last) ok({ type: 'add_media', file: PICTURE, duration: null })
  ok(
    { type: 'add_screen', name: 'Main', target: { type: 'display', displayId: '2' } },
    { type: 'add_screen', name: 'Lobby', target: { type: 'display', displayId: '3' } },
    { type: 'set_cue_video', itemId: 'media-1', slideId: 'media-1-1', end },
    { type: 'go_live' },
    { type: 'go_to_cue', itemId: 'media-1', cueIndex: 0 },
  )
  /** What a display shows: the file, and for a video where it is and whether it runs. "-" for black, "off" with no output. */
  const on = (displayId: string) => {
    const snapshot = showing.get(displayId)
    if (!snapshot) return 'off'
    const layer = snapshot.layers.find((l) => l.kind === 'media')
    if (!layer) return '-'
    if (!layer.clock) return layer.media.name
    return `${layer.media.name} at ${Math.round(positionAt(layer.clock, LENGTH, Date.now()))}${layer.clock.playing ? '' : ' paused'}`
  }
  /** Both screens, which must agree. */
  const screens = () => {
    expect(on('3')).toBe(on('2'))
    return on('2')
  }
  // Every start and seek is scheduled a moment ahead so all screens can make it; let that pass.
  const seek = (seconds: number) => {
    ok({ type: 'seek_video', seconds })
    vi.advanceTimersByTime(START_AHEAD_MS)
  }
  vi.advanceTimersByTime(START_AHEAD_MS)
  return { ok, screens, on, seek, displays }
}

/** What the screens show once the clip has ended, for the modes that change the picture. */
const AFTER = [['clear', '-'], ['advance', 'welcome.png']] as const

describe('a video reaches its end after a seek', () => {
  it.each(AFTER)('%s: skipping ahead brings the end forward, and it happens once', (end, after) => {
    const { screens, seek } = playing(end)
    wait(10)
    seek(80)
    wait(9)
    expect(screens()).toBe('announce.mp4 at 89')
    wait(1)
    expect(screens()).toBe(after)
    wait(LENGTH)
    expect(screens()).toBe(after)
  })

  it.each(AFTER)('%s: going back near the end plays on past the old end to the new one', (end, after) => {
    const { screens, seek } = playing(end)
    wait(88)
    seek(30)
    wait(59)
    expect(screens()).toBe('announce.mp4 at 89')
    wait(1)
    expect(screens()).toBe(after)
  })

  it.each(AFTER)('%s: only the last of several quick seeks counts', (end, after) => {
    const { screens, ok, seek } = playing(end)
    for (const seconds of [89, 85, 88]) ok({ type: 'seek_video', seconds })
    seek(50)
    wait(39)
    expect(screens()).toBe('announce.mp4 at 89')
    wait(1)
    expect(screens()).toBe(after)
  })

  it.each(AFTER)('%s: a seek to the very end, or past it, ends the clip', (end, after) => {
    for (const seconds of [LENGTH, LENGTH + 20]) {
      const { screens, seek } = playing(end)
      seek(seconds)
      expect(screens()).toBe(after)
    }
  })

  it.each(AFTER)('%s: a paused clip never ends by itself, wherever it is moved; played, it ends from there', (end, after) => {
    const { screens, seek, ok } = playing(end)
    ok({ type: 'pause_video' })
    seek(85)
    wait(LENGTH)
    expect(screens()).toBe('announce.mp4 at 85 paused')
    ok({ type: 'play_video' })
    wait(4)
    expect(screens()).toBe('announce.mp4 at 89')
    wait(1.15)
    expect(screens()).toBe(after)
  })

  it.each(AFTER)('%s: restarted after a seek, the clip runs its full length', (end, after) => {
    const { screens, seek, ok } = playing(end)
    seek(80)
    ok({ type: 'restart_video' })
    wait(89)
    expect(screens()).toBe('announce.mp4 at 89')
    wait(1.15)
    expect(screens()).toBe(after)
  })

  it('advance: the last cue of the service holds its last frame, and a seek back from there still works', () => {
    const { screens, seek, ok } = playing('advance', { last: true })
    seek(80)
    wait(LENGTH)
    expect(screens()).toBe('announce.mp4 at 90 paused')
    seek(85)
    ok({ type: 'play_video' })
    wait(2.15)
    expect(screens()).toBe('announce.mp4 at 87')
  })

  it('hold: the last frame stays up, and a seek back from it plays on to the end again', () => {
    const { screens, seek } = playing('hold')
    seek(80)
    wait(LENGTH)
    expect(screens()).toBe('announce.mp4 at 90')
    seek(20)
    wait(5)
    expect(screens()).toBe('announce.mp4 at 25')
    wait(LENGTH)
    expect(screens()).toBe('announce.mp4 at 90')
  })

  it('loop: starts over from the new position, again and again, and never leaves the cue', () => {
    const { screens, seek } = playing('loop')
    seek(80)
    wait(15)
    expect(screens()).toBe('announce.mp4 at 5')
    wait(3 * LENGTH)
    expect(screens()).toBe('announce.mp4 at 5')
    // A seek on a later pass lands where it was asked to, not a pass away.
    seek(40)
    expect(screens()).toBe('announce.mp4 at 40')
  })

  it('a mode chosen after the seek is the one that applies, from loop too', () => {
    const { screens, seek, ok } = playing('loop')
    seek(80)
    wait(LENGTH + 10)
    expect(screens()).toBe('announce.mp4 at 0')
    seek(85)
    ok({ type: 'set_cue_video', itemId: 'media-1', slideId: 'media-1-1', end: 'clear' })
    wait(4)
    expect(screens()).toBe('announce.mp4 at 89')
    wait(1)
    expect(screens()).toBe('-')
  })

  it('taking another cue after a seek leaves no end behind to move it on', () => {
    const { screens, seek, ok } = playing('clear')
    seek(85)
    ok({ type: 'next' })
    wait(LENGTH)
    expect(screens()).toBe('welcome.png')
  })

  it('clear: the clip restored afterwards waits on its last frame, and Play starts it over', () => {
    const { screens, seek, ok } = playing('clear')
    seek(80)
    wait(10)
    ok({ type: 'restore_layer', layer: 'slide' })
    wait(LENGTH)
    expect(screens()).toBe('announce.mp4 at 90 paused')
    ok({ type: 'play_video' })
    wait(3.15)
    expect(screens()).toBe('announce.mp4 at 3')
  })
})

describe('a display that comes back during a video', () => {
  it('joins at the position the other screen is at, a seek while it was gone included', () => {
    const { displays, on, screens, seek } = playing('hold')
    displays.unplug(lobby.id)
    wait(5)
    seek(40)
    wait(2)
    expect([on('2'), on('3')]).toEqual(['announce.mp4 at 42', 'off'])

    displays.plug(lobby)
    expect(screens()).toBe('announce.mp4 at 42')
  })

  it.each(AFTER)('%s: finds the clip ended when it ended without it', (end, after) => {
    const { displays, screens, seek } = playing(end)
    displays.unplug(lobby.id)
    seek(85)
    wait(20)

    displays.plug(lobby)
    expect(screens()).toBe(after)
  })

  it.each(AFTER)('%s: the end still comes on time with every display gone', (end, after) => {
    const { displays, screens, seek } = playing(end)
    seek(80)
    displays.unplug(projector.id)
    displays.unplug(lobby.id)
    wait(10)

    displays.plug(projector, lobby)
    expect(screens()).toBe(after)
  })
})
