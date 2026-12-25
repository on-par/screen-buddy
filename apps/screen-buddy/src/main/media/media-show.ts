// Media in the show state: media cues, the default background, the live video's clock and the media actions
// (A2, A3, spec 13.5). Pure; `apply` in show.ts hands media actions here.
import type { Item, Service, Slide, SnapshotLayer } from '../../shared/model'
import {
  AUDIO_ON_SLIDE,
  fileRef,
  isVideoEnd,
  positionAt,
  type VideoEnd,
  mediaUrl,
  slideMedia,
  type BackgroundSpec,
  type BinMedia,
  type FileRef,
  type MediaAction,
  type MediaItem,
  type MediaSlide,
  type VideoClock,
  type VideoPlayback,
} from '../../shared/media'
import { designFiles } from '../../shared/design'
import { isPageNumber } from '../../shared/deck'
import { START_AHEAD_MS } from '../../shared/playback'
import type { Cue } from '../cues'
import type { Applied, ShowState } from '../show'
import { applyMusic } from './music'
import { isFreeId } from '../macros'

/** A media item's cues: one per slide, each one file. */
export const mediaCues = (item: MediaItem): Cue[] =>
  item.slides.map((slide, cueIndex) => ({
    itemId: item.id,
    cueIndex,
    slide,
    sectionName: slide.page ? `Page ${slide.page}` : slide.content.media.kind === 'audio' ? 'Audio' : slide.content.media.kind === 'video' ? 'Video' : 'Image',
  }))

/** The words of a cue's slide; a media slide has none. */
export const slideLines = (slide: Cue['slide']): string[] => (slide.content.type === 'text' ? slide.content.lines : [])

export const mediaSlide = (item: Item | undefined, slideId: string): MediaSlide | undefined =>
  item?.kind === 'media' ? item.slides.find((s) => s.id === slideId) : undefined

const textSlide = (item: Item, slideId: string): Slide | undefined =>
  item.kind === 'song' || item.kind === 'text' ? item.sections.flatMap((s) => s.slides).find((s) => s.id === slideId) : undefined

/** The Slide layer's drawing when it holds a media slide, or null when it does not. */
export function mediaLayer(item: Item | undefined, slideId: string, opacity: number): SnapshotLayer | null {
  const slide = mediaSlide(item, slideId)
  return slide ? { kind: 'media', media: slide.content.media, fit: slide.fit ?? 'fit', opacity } : null
}

/** The theme background (A2 §3, step 3): the built-in Aurora. */
export const THEME_BACKGROUND: BackgroundSpec = { media: { type: 'media', ref: { type: 'builtin', id: 'aurora' } }, dim: 0 }

/**
 * The background a cue of `item` brings (A2 §3): the slide's own, else a song's own, else the service default, else
 * the theme's Aurora. Media items, and text slides without their own, bring none (S-3): the current background keeps playing.
 */
export function backgroundFor(service: Service, item: Item | undefined, slide?: Slide | MediaSlide): BackgroundSpec | undefined {
  if (slide && 'background' in slide) return slide.background
  if (item?.kind !== 'song') return undefined
  if (item.background) return 'media' in item.background ? item.background : { media: { type: 'media', ref: item.background }, dim: 0 }
  return service.defaultBackground ?? THEME_BACKGROUND
}

/** The item on the Slide layer, and its slide when that is one with words. */
function shown(service: Service): { item?: Item | undefined; slide?: Slide | undefined } {
  const content = service.layers.find((l) => l.kind === 'slide')?.content
  const item = service.items.find((i) => i.id === content?.itemId)
  return item && content ? { item, slide: textSlide(item, content.slideId) } : {}
}

/** The background the slide now on the Slide layer brings. */
export function shownBackground(service: Service): BackgroundSpec | undefined {
  const { item, slide } = shown(service)
  return backgroundFor(service, item, slide)
}

export const sameBackground = (a: BackgroundSpec | undefined, b: BackgroundSpec | undefined): boolean =>
  JSON.stringify(a) === JSON.stringify(b)

/** Off-air audio waits for Go Live. Video previews and live cues share the scheduled clock. */
export function videoForCue(item: Item | undefined, slideId: string, now: number, onAir = true): VideoPlayback | null {
  const slide = mediaSlide(item, slideId)
  if (!item || !slide || slide.content.media.kind === 'image') return null
  const base = { itemId: item.id, slideId, duration: slide.duration ?? 0 }
  return !onAir && slide.content.media.kind === 'audio'
    ? { ...base, playing: false, position: 0, queued: true }
    : { ...base, playing: true, startAt: now + START_AHEAD_MS }
}

export function isAudioCue(service: Service, playback: VideoPlayback): boolean {
  const item = service.items.find(i => i.id === playback.itemId)
  return mediaSlide(item, playback.slideId)?.content.media.kind === 'audio'
}

export function endOfCue(service: Service, video: VideoPlayback): VideoEnd {
  const item = service.items.find(i => i.id === video.itemId)
  return mediaSlide(item, video.slideId)?.video?.end ?? 'hold'
}

export const clockOf = (video: VideoPlayback, end?: VideoEnd): VideoClock =>
  video.playing ? { playing: true, startAt: video.startAt, ...(end === 'loop' && { loop: true }) }
    : { playing: false, position: video.position }

/** Gives the live media layer its clock and lists the next cue's picture or video to load ahead (Q-X 5). */
export function withMedia(layers: SnapshotLayer[], video: VideoPlayback | null, next: Cue | null, end?: VideoEnd): { layers: SnapshotLayer[]; preload?: string[] } {
  const timed = layers.map((l) => (l.kind === 'media' && video && l.media.kind === 'video' ? { ...l, clock: clockOf(video, end) } : l))
  const files = !next ? [] : 'design' in next.slide ? designFiles(next.slide.design.elements) : next.slide.content.type === 'media' ? [next.slide.content.media] : []
  const preload = files.filter((file) => file.kind !== 'audio').map((file) => mediaUrl(file.path))
  return { layers: timed, ...(preload.length && { preload }) }
}

const fromSpec = (spec: BackgroundSpec | null | undefined): FileRef | undefined =>
  spec?.media.type === 'media' && spec.media.ref.type === 'file' ? spec.media.ref : undefined

/** Files the service shows or plays, by path, with or without PDF deck pages. Only a media cue knows how long its file is. */
function usedMedia(service: Service, deckPages = true): Map<string, BinMedia> {
  const used = new Map<string, BinMedia>()
  const add = (file: FileRef | undefined, duration: number | null = null) => {
    if (file && !used.get(file.path)?.duration) used.set(file.path, { file, duration })
  }
  add(fromSpec(service.defaultBackground))
  for (const layer of service.layers) if (layer.kind === 'background') add(fromSpec(layer.content))
  for (const item of service.items) {
    if (item.kind === 'media') for (const slide of item.slides) {
      if (deckPages || slide.page === undefined) add(slide.content.media, slide.duration ?? null)
    }
    else if ('sections' in item) {
      if (item.background) add(fromSpec(backgroundFor(service, item)))
      for (const slide of item.sections.flatMap((s) => s.slides)) {
        add(fromSpec(slide.background))
        for (const file of designFiles(slide.design?.elements)) add(file)
      }
    }
  }
  return used
}

/** Every media file the service has: its bin, then files used without being in the bin. */
export function mediaOf(service: Service): (BinMedia & { used: boolean })[] {
  const used = usedMedia(service)
  const bin = service.mediaBin ?? []
  return [
    ...bin.map((entry) => ({ ...entry, used: used.has(entry.file.path) })),
    ...[...used.values()].filter((entry) => !bin.some((b) => b.file.path === entry.file.path)).map((entry) => ({ ...entry, used: true })),
  ]
}

/** What the media bin lists: everything but pages only a PDF deck uses, which would bury the rest. */
export function binOf(service: Service): ReturnType<typeof mediaOf> {
  const listed = new Set([...(service.mediaBin ?? []).map((entry) => entry.file.path), ...usedMedia(service, false).keys()])
  return mediaOf(service).filter((entry) => listed.has(entry.file.path))
}

/** Every file path the service has: the only ones the media scheme serves (spec 1.1, Q-G). */
export const referencedPaths = (service: Service): Set<string> => new Set(mediaOf(service).map((entry) => entry.file.path))

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null
const isText = (value: unknown): value is string => typeof value === 'string'
const isUnit = (value: unknown): value is number => typeof value === 'number' && value >= 0 && value <= 1

export const isFile = (value: unknown): value is FileRef =>
  isRecord(value) &&
  value['type'] === 'file' &&
  isText(value['path']) &&
  value['path'].startsWith('/') &&
  (value['kind'] === 'image' || value['kind'] === 'video' || value['kind'] === 'audio') &&
  isText(value['name'])

const isDuration = (value: unknown): value is number | null =>
  value === null || (typeof value === 'number' && Number.isFinite(value) && value >= 0)

export const isBinMedia = (value: unknown): value is BinMedia =>
  isRecord(value) && isFile(value['file']) && isDuration(value['duration'])

export function isSpec(value: unknown): value is BackgroundSpec {
  if (!isRecord(value) || !isRecord(value['media'])) return false
  const media = value['media']
  const dim = value['dim']
  const ok =
    media['type'] === 'color'
      ? isText(media['value']) && /^#[0-9a-f]{6}$/i.test(media['value'])
      : media['type'] === 'media' && ((isFile(media['ref']) && media['ref'].kind !== 'audio') || (isRecord(media['ref']) && media['ref']['type'] === 'builtin' && media['ref']['id'] === 'aurora'))
  return ok && typeof dim === 'number' && dim >= 0 && dim <= 0.8
}

const isDeckPage = (value: unknown): boolean =>
  isRecord(value) && isPageNumber(value['page']) && isFile(value['file']) && value['file'].kind === 'image'

/** The fields each media action needs; actions arrive over IPC, so none is trusted before it is checked. */
export const MEDIA_SHAPES: Record<MediaAction['type'], (action: Record<string, unknown>) => boolean> = {
  add_media: isBinMedia,
  add_to_bin: isBinMedia,
  remove_from_bin: (a) => isText(a['path']),
  add_bin_cue: (a) => isText(a['path']) && (a['before'] === undefined || a['before'] === null || isText(a['before'])) &&
    (a['groupId'] === undefined || isText(a['groupId'])),
  set_slide_background: (a) => isText(a['itemId']) && isText(a['slideId']) && (a['spec'] === null || isSpec(a['spec'])),
  add_deck: (a) => isText(a['title']) && (a['after'] === null || isText(a['after'])) && Array.isArray(a['pages']) && a['pages'].every(isDeckPage),
  set_item_background: (a) => isText(a['itemId']) && (a['spec'] === null || isSpec(a['spec'])),
  set_default_background: (a) => a['spec'] === null || isSpec(a['spec']),
  play_video: () => true,
  pause_video: () => true,
  seek_video: (a) => typeof a['seconds'] === 'number' && Number.isFinite(a['seconds']) &&
    ((a['itemId'] === undefined && a['slideId'] === undefined) || (isText(a['itemId']) && isText(a['slideId']))),
  restart_video: () => true,
  set_cue_video: (a) =>
    isText(a['itemId']) &&
    isText(a['slideId']) &&
    (a['end'] === undefined || isVideoEnd(a['end'])) &&
    (a['fit'] === undefined || a['fit'] === 'fit' || a['fit'] === 'fill') &&
    (a['music'] === undefined || typeof a['music'] === 'boolean') &&
    (a['sound'] === undefined || typeof a['sound'] === 'boolean') &&
    (a['volume'] === undefined || isUnit(a['volume'])),
  fade_out_music: () => true,
  keep_music: () => true,
  stop_music: () => true,
}

/**
 * Whether the control window's IPC door may send this action. New file paths only come in through the import door
 * (main's open dialog), so a page can never make the media scheme serve a file the operator did not pick.
 */
export function pageMayAct(action: unknown, service: Service): boolean {
  if (isRecord(action) && action['type'] === 'set_logo' && action['file'] !== null) return false
  if (!isRecord(action)) return true
  // Edits in a list would not be looked at one by one here. Only the assistant's gate sends them, from main.
  if (['add_media', 'add_to_bin', 'add_deck', 'apply_edits'].some((type) => type === action['type'])) return false
  const setsBackground = ['set_default_background', 'set_item_background', 'set_slide_background'].some((type) => type === action['type'])
  if (!setsBackground || !isSpec(action['spec'])) return true
  const { media } = action['spec']
  return media.type !== 'media' || media.ref.type !== 'file' || referencedPaths(service).has(media.ref.path)
}

const fail = (error: string): Applied => ({ ok: false, error })

/** Pauses, plays, seeks or restarts the live video. Seeks and starts are scheduled a little ahead (G11). */
function transport(video: VideoPlayback, action: MediaAction, now: number, queue: boolean, end: VideoEnd): VideoPlayback {
  const position = positionAt(clockOf(video, end), video.duration, now)
  const base = { itemId: video.itemId, slideId: video.slideId, duration: video.duration }
  const playFrom = (seconds: number): VideoPlayback => queue
    ? { ...base, playing: false, position: seconds, queued: true }
    : { ...base, playing: true, startAt: now + START_AHEAD_MS - seconds * 1000 }
  switch (action.type) {
    case 'pause_video':
      return { ...base, playing: false, position }
    case 'play_video':
      // After the end, Play replays from 0:00 (A3 §5.2).
      if (position >= video.duration) return playFrom(0)
      return video.playing ? video : playFrom(position)
    case 'seek_video': {
      const seconds = Math.min(Math.max(action.seconds, 0), video.duration)
      return video.playing ? playFrom(seconds) : { ...video, position: seconds }
    }
    default:
      // Restart: 0:00, keeping play or pause (A3 §5.4).
      return video.playing ? playFrom(0) : { ...video, position: 0 }
  }
}

/** What to go back to when the shown slide's own media leaves: the last background that was not itself put on a slide. */
export function backgroundUnder(state: ShowState): BackgroundSpec | null {
  const { service } = state
  const playing = service.layers.find((l) => l.kind === 'background')?.content ?? undefined
  const onSlide = playing && service.items.some((item) =>
    (item.kind === 'song' || item.kind === 'text') && item.sections.some((s) => s.slides.some((slide) => sameBackground(slide.background, playing))))
  return (onSlide ? state.backgroundUnder : playing) ?? null
}

/** The song background that returns when a song slide with its own media gives way to a cue that brings none. */
export function returningBackground(service: Service): BackgroundSpec | undefined {
  const { item, slide } = shown(service)
  return item?.kind === 'song' && slide?.background ? backgroundFor(service, item) : undefined
}

/** Puts the shown slide's background on screen when an edit from `before` to `after` changed it. */
export function followBackground(before: ShowState, after: ShowState): ShowState {
  const background = shownBackground(after.service)
  if (sameBackground(shownBackground(before.service), background)) return after
  const under = backgroundUnder(before)
  const layers = after.service.layers.map((l) => (l.kind === 'background' ? { ...l, content: background ?? under } : l))
  return { ...after, service: { ...after.service, layers }, backgroundUnder: under }
}

/**
 * The action that puts a dropped file behind a slide, or why it may not go there. The import takes a moment, so a slide
 * that went live since the drop is refused unless the operator already said yes to changing it live.
 */
export function slideDrop({ onAir, service }: ShowState, file: FileRef, itemId: string, slideId: string, confirmed: boolean): MediaAction | string {
  if (file.kind === 'audio') return AUDIO_ON_SLIDE
  const { item, slide } = shown(service)
  if (onAir && !confirmed && item?.id === itemId && slide?.id === slideId) {
    return 'That slide went live. Drop the file again to change it.'
  }
  return { type: 'set_slide_background', itemId, slideId, spec: slideMedia(file, service.defaultBackground) }
}

/** Applies a media action (already shape-checked). */
export function applyMedia(state: ShowState, action: Exclude<MediaAction, { type: 'add_deck' }>, now: number): Applied {
  const { service } = state
  switch (action.type) {
    case 'add_media': {
      let n = service.items.length + 1
      while (!isFreeId(service, `media-${n}`)) n++
      const id = `media-${n}`
      const file = fileRef(action.file.path)
      const slide: MediaSlide = {
        id: `${id}-1`,
        content: { type: 'media', media: { ...file, name: action.file.name } },
        edited: false,
        ...(file.kind !== 'image' && { video: { sound: true, volume: 1 }, duration: action.duration ?? 0 }),
      }
      const item: MediaItem = { kind: 'media', id, title: action.file.name.replace(/\.[^.]+$/, ''), slides: [slide], loop: false }
      return { ok: true, state: { ...state, service: { ...service, items: [...service.items, item] }, selectedItemId: id } }
    }
    case 'add_to_bin': {
      const bin = service.mediaBin ?? []
      if (bin.some((entry) => entry.file.path === action.file.path)) return { ok: true, state }
      return { ok: true, state: { ...state, service: { ...service, mediaBin: [...bin, { file: action.file, duration: action.duration }] } } }
    }
    case 'remove_from_bin': {
      const entry = mediaOf(service).find((m) => m.file.path === action.path)
      if (!entry) return fail('That media is not in the bin.')
      if (entry.used) return fail('The service uses that media. Take it off its slides and cues first.')
      const { mediaBin = [], ...rest } = service
      const left = mediaBin.filter((m) => m.file.path !== action.path)
      return { ok: true, state: { ...state, service: left.length ? { ...rest, mediaBin: left } : rest } }
    }
    case 'add_bin_cue': {
      const entry = mediaOf(service).find((m) => m.file.path === action.path)
      if (!entry) return fail('That media is not in the bin.')
      if (entry.file.kind !== 'image' && !entry.duration) return fail('Add this file again with Add media to use it as a cue.')
      const added = applyMedia(state, { type: 'add_media', file: entry.file, duration: entry.duration }, now)
      const at = service.items.findIndex((i) => i.id === action.before)
      if (!added.ok || at < 0) return added
      const cue = added.state.service.items.slice(-1)
      const items = [...service.items.slice(0, at), ...cue, ...service.items.slice(at)]
      return { ok: true, state: { ...added.state, service: { ...added.state.service, items } } }
    }
    case 'set_slide_background': {
      const item = service.items.find((i) => i.id === action.itemId)
      if (!item || (item.kind !== 'song' && item.kind !== 'text') || !textSlide(item, action.slideId)) return fail('Choose a slide with words.')
      const { spec } = action
      const change = (slide: Slide): Slide => {
        if (slide.id !== action.slideId) return slide
        const { background: _old, ...rest } = slide
        return spec ? { ...rest, background: spec } : rest
      }
      const updated = { ...item, sections: item.sections.map((s) => ({ ...s, slides: s.slides.map(change) })) }
      const next = { ...service, items: service.items.map((i) => (i === item ? updated : i)) }
      return { ok: true, state: followBackground(state, { ...state, service: next, changedAt: now }) }
    }
    case 'set_item_background': {
      const song = service.items.find(i => i.id === action.itemId)
      if (song?.kind !== 'song') return fail('Choose a song.')
      const { background: _old, ...rest } = song
      const updated = action.spec ? { ...rest, background: action.spec } : rest
      const items = service.items.map(i => i === song ? updated : i)
      return { ok: true, state: followBackground(state, { ...state, service: { ...service, items }, changedAt: now }) }
    }
    case 'set_default_background': {
      const { defaultBackground: _old, ...rest } = service
      const next: Service = action.spec ? { ...rest, defaultBackground: action.spec } : rest
      // The screens follow when the live song uses the default, or when nothing is live yet (A2 §10.1).
      const live = service.items.find((i) => i.id === service.live.itemId)
      const { slide } = shown(service)
      const follows = !live || (live.kind === 'song' && !live.background && !slide?.background)
      const layers = follows
        ? next.layers.map((l) => (l.kind === 'background' ? { ...l, content: action.spec ?? (live ? THEME_BACKGROUND : null) } : l))
        : next.layers
      return { ok: true, state: { ...state, service: { ...next, layers }, changedAt: now } }
    }
    case 'set_cue_video': {
      const item = service.items.find((i) => i.id === action.itemId)
      const slide = mediaSlide(item, action.slideId)
      if (!item || item.kind !== 'media' || !slide || (!slide.video && (!action.fit || action.volume !== undefined || action.sound !== undefined))) return fail('No such video cue.')
      if (slide.content.media.kind === 'audio' && action.fit) return fail('Audio has no picture fit.')
      if (action.music !== undefined && slide.content.media.kind !== 'audio') return fail('Only audio can keep playing across slides.')
      if (action.end && (slide.content.media.kind !== 'video' || !slide.video)) return fail('Choose a video for an end mode.')
      const video = slide.video && { ...slide.video, ...(action.music !== undefined && { music: action.music }), ...(action.end && { end: action.end }), ...(action.sound !== undefined && { sound: action.sound }), ...(action.volume !== undefined && { volume: action.volume }) }
      const slides = item.slides.map((s) => (s.id === slide.id ? { ...s, ...(video && { video }), ...(action.fit && { fit: action.fit }) } : s))
      const items = service.items.map((i) => (i.id === item.id ? { ...item, slides } : i))
      let playback = state.video
      if (action.music && playback?.playing && playback.itemId === item.id && playback.slideId === slide.id && now >= playback.startAt + playback.duration * 1000) {
        // A finished track must not start again just because it was marked as music.
        playback = { itemId: item.id, slideId: slide.id, duration: playback.duration, playing: false, position: playback.duration }
      }
      if (action.end && playback?.playing && playback.itemId === item.id && playback.slideId === slide.id) {
        const previous = slide.video?.end ?? 'hold'
        const position = positionAt(clockOf(playback, previous), playback.duration, now)
        if (previous === 'loop' && action.end !== 'loop' && playback.startAt < now) {
          // Leaving a loop continues the current pass, even after multiple wraps.
          playback = { ...playback, startAt: now - position * 1000 }
        } else if (position >= playback.duration) {
          // Choosing a new end mode on a finished clip must not unexpectedly take another cue.
          playback = { itemId: item.id, slideId: slide.id, duration: playback.duration, playing: false, position }
        }
      }
      return { ok: true, state: { ...state, service: { ...service, items }, video: playback } }
    }
    case 'fade_out_music':
    case 'keep_music':
    case 'stop_music':
      return applyMusic(state, action.type, now)
    default: {
      if (!state.video) return fail('No video or audio cue is live.')
      if (action.type === 'seek_video' && action.itemId !== undefined &&
          (action.itemId !== state.video.itemId || action.slideId !== state.video.slideId)) {
        return fail('The active cue changed.')
      }
      const audioOnly = isAudioCue(service, state.video)
      if (audioOnly && action.type === 'play_video' && service.layers.some(layer => layer.kind === 'slide' && layer.cleared)) {
        return fail('Restore the Slide layer before playing audio.')
      }
      const queue = !state.onAir && audioOnly
      return { ok: true, state: { ...state, video: transport(state.video, action, now, queue, endOfCue(service, state.video)), changedAt: now } }
    }
  }
}
