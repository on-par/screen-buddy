// The music bed (issue 16): an audio cue marked "keep playing" leaves the Slide layer's clock and plays on its own
// until it is faded out, stopped, replaced by another bed, or the show ends. Pure; `apply` in show.ts calls it.
import { fadeLevel, type MusicCue } from '../../shared/audio'
import { mediaUrl, positionAt, type MediaSlide, type MusicPlayback, type VideoPlayback } from '../../shared/media'
import type { Service } from '../../shared/model'
import { START_AHEAD_MS } from '../../shared/playback'
import type { MusicView } from '../../shared/view'
import type { Applied, ShowState } from '../show'
import { clockOf, mediaSlide } from './media-show'

type Place = Pick<VideoPlayback, 'itemId' | 'slideId'>

const slideOf = (service: Service, { itemId, slideId }: Place): MediaSlide | undefined =>
  mediaSlide(service.items.find(i => i.id === itemId), slideId)

const samePlace = (a: Place, b: Place): boolean => a.itemId === b.itemId && a.slideId === b.slideId

/** A bed repeats until it is stopped, so a short track covers a long wait. */
const musicClock = (music: MusicPlayback) => clockOf(music, 'loop')

/** An audio cue marked as music becomes the bed once it plays or waits for Go Live. A paused cue stays a cue. */
function takeOver(state: ShowState): ShowState {
  const { video, music, service } = state
  if (!video) return state
  if (!slideOf(service, video)?.video?.music) {
    // The same track taken as an ordinary cue must not play twice.
    return music && samePlace(music, video) ? { ...state, music: null } : state
  }
  if (!video.playing && !video.queued) return state
  // Coming back to the bed's own cue leaves it playing. While it fades, taking the cue starts it again.
  const keep = music && samePlace(music, video) && music.fadeAt === undefined
  return { ...state, video: null, music: keep ? music : video }
}

/** Unmarking the bed whose cue is still on the Slide layer makes it that cue again, from where it is and without the repeat. */
function handBack(state: ShowState, music: MusicPlayback, now: number): ShowState | null {
  const layer = state.service.layers.find(l => l.kind === 'slide')
  if (!layer?.content || layer.cleared || !samePlace(layer.content, music) || music.fadeAt !== undefined) return null
  const video = music.playing && music.startAt < now
    ? { ...music, startAt: now - positionAt(musicClock(music), music.duration, now) * 1000 } : music
  return { ...state, video, music: null }
}

/** Keeps the bed right after any action: Go Live starts a waiting one, End show stops it, and its file must still be in the service and marked as music. */
export function settleMusic(before: ShowState, after: ShowState, now: number): Applied {
  const state = takeOver(after)
  const { music } = state
  if (!music) return { ok: true, state }
  const slide = slideOf(state.service, music)
  if (!slide?.video?.music) {
    const cue = slide && handBack(state, music, now)
    if (cue) return { ok: true, state: cue }
    return state.onAir && music.playing
      ? { ok: false, error: 'That music is playing. Stop it first.' }
      : { ok: true, state: { ...state, music: null } }
  }
  if (before.onAir && !state.onAir) return { ok: true, state: { ...state, music: null } }
  const { itemId, slideId } = music
  const duration = slide.duration ?? 0
  // Another file was linked while the bed waited for Go Live.
  const current: MusicPlayback = duration === music.duration ? music : { itemId, slideId, duration, playing: false, position: 0, queued: true }
  if (!state.onAir || current.playing) return { ok: true, state: { ...state, music: current } }
  return {
    ok: true,
    state: { ...state, music: { itemId, slideId, duration, playing: true, startAt: now + START_AHEAD_MS - current.position * 1000 } },
  }
}

export function applyMusic(state: ShowState, type: 'fade_out_music' | 'keep_music' | 'stop_music', now: number): Applied {
  const { music } = state
  if (!music) return { ok: false, error: 'No music is playing.' }
  if (type === 'stop_music') return { ok: true, state: { ...state, music: null } }
  if (!music.playing) return { ok: false, error: 'Music has not started yet.' }
  const { fadeAt, ...steady } = music
  return { ok: true, state: { ...state, music: type === 'keep_music' ? steady : { ...steady, fadeAt: fadeAt ?? now } } }
}

/** What the audio window plays under the slides, only while on air. Muted music keeps its place at volume 0. */
export function musicCue(state: ShowState, masterVolume = 1): MusicCue | null {
  const { music, service, onAir } = state
  const slide = music && slideOf(service, music)
  if (!onAir || !music?.playing || !slide?.video) return null
  return {
    url: mediaUrl(slide.content.media.path), clock: musicClock(music), duration: music.duration,
    volume: slide.video.sound ? slide.video.volume * masterVolume : 0,
    ...(music.fadeAt !== undefined && { fadeAt: music.fadeAt }),
  }
}

export function musicView(state: ShowState): MusicView | null {
  const { music, service } = state
  const slide = music && slideOf(service, music)
  if (!music || !slide?.video) return null
  const { itemId, slideId, duration, fadeAt } = music
  return {
    itemId, slideId, duration, clock: musicClock(music), queued: !music.playing,
    title: service.items.find(i => i.id === itemId)?.title ?? '',
    sound: slide.video.sound, volume: slide.video.volume,
    ...(fadeAt !== undefined && { fadeAt }),
  }
}

/** The bed for a remote controller: where it is now, and how loud the fade has left it. */
export function musicStatus(state: ShowState, now: number) {
  const music = musicView(state)
  return music && {
    itemId: music.itemId, duration: music.duration, queued: music.queued,
    position: positionAt(music.clock, music.duration, now), fading: music.fadeAt !== undefined, level: fadeLevel(music.fadeAt, now),
  }
}
