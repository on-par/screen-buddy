// Media in the show (spec 16, addenda A2 and A3): file references, the default background, media items and
// video playback. Pure data and functions, shared by main, the control window, the outputs and the audio window.

/** A file on this Mac, referenced by absolute path (relative paths wait for the service file). */
export interface FileRef {
  type: 'file'
  path: string
  kind: 'image' | 'video' | 'audio'
  name: string
  /** When the operator chose it (ms since epoch), so choosing the same path again loads the file afresh. The logo only. */
  chosenAt?: number
}

/** A file in the service's media bin, with its length from the import probe (null for a picture). */
export interface BinMedia {
  file: FileRef
  duration: number | null
}

/** A background (Q-W): a media file or built-in, or a plain color, darkened by `dim` (0..0.8). */
export interface BackgroundSpec {
  media: { type: 'media'; ref: { type: 'builtin'; id: 'aurora' } | FileRef } | { type: 'color'; value: string }
  dim: number
}

export const AUDIO_ON_SLIDE = "Sound can't go on a slide. Drag it into the service order instead."

/** Media as a slide's background, dimmed like the background for all songs so the words stay readable. */
export const slideMedia = (file: FileRef, standard: BackgroundSpec | undefined): BackgroundSpec => ({
  media: { type: 'media', ref: file },
  dim: standard?.dim ?? 0,
})

export const VIDEO_ENDS = { hold: 'Hold last frame', loop: 'Loop', clear: 'Clear slide', advance: 'Next cue' }
export type VideoEnd = keyof typeof VIDEO_ENDS
export const isVideoEnd = (value: unknown): value is VideoEnd =>
  typeof value === 'string' && Object.hasOwn(VIDEO_ENDS, value)

/** Older videos default to holding their last frame. */
export interface VideoSettings {
  /** Audio only: a music bed, which keeps playing while other cues are taken. */
  music?: boolean
  end?: VideoEnd
  sound: boolean
  volume: number
}

export interface MediaSlide {
  fit?: 'fit' | 'fill'
  id: string
  content: { type: 'media'; media: FileRef }
  edited: boolean
  /** The page of a finished PDF deck this slide shows (issue 15). */
  page?: number
  /** Timed media only. */
  video?: VideoSettings
  /** Seconds, from the import probe. Timed media only. */
  duration?: number
}

export interface MediaItem {
  kind: 'media'
  id: string
  title: string
  /** Each slide is one media file, and one cue. */
  slides: MediaSlide[]
  loop: boolean
}

/**
 * The live video cue's clock. Playing: position 0 is at `startAt` (ms since epoch, on the app clock).
 * Paused: it stays at `position` seconds.
 */
export type VideoPlayback = {
  itemId: string
  slideId: string
  duration: number
} & ({ playing: true; startAt: number } | { playing: false; position: number; queued?: boolean })

/** The music bed's clock. `fadeAt` is when its fade out began (ms since epoch). */
export type MusicPlayback = VideoPlayback & { fadeAt?: number }

/** What a renderer needs to play the live video cue in step with the others. */
export type VideoClock = { playing: true; startAt: number; loop?: boolean } | { playing: false; position: number }

/** Actions on media (catalog names from A2 §13 and A3 §10). */
export type MediaAction =
  | { type: 'add_media'; file: FileRef; duration: number | null }
  | { type: 'add_to_bin'; file: FileRef; duration: number | null }
  | { type: 'remove_from_bin'; path: string }
  /** Adds media the service already has as a cue, before the item `before` (null or absent: at the end). */
  | { type: 'add_bin_cue'; path: string; before?: string | null; groupId?: string }
  | { type: 'set_slide_background'; itemId: string; slideId: string; spec: BackgroundSpec | null }
  /** A finished PDF deck, one picture per page. `after` null: the end of the service. */
  | { type: 'add_deck'; title: string; pages: { page: number; file: FileRef }[]; after: string | null }
  | { type: 'set_default_background'; spec: BackgroundSpec | null }
  | { type: 'set_item_background'; itemId: string; spec: BackgroundSpec | null }
  | { type: 'play_video' }
  | { type: 'pause_video' }
  | { type: 'seek_video'; seconds: number; itemId?: string; slideId?: string }
  | { type: 'restart_video' }
  | { type: 'set_cue_video'; itemId: string; slideId: string; end?: VideoEnd; sound?: boolean; volume?: number; fit?: 'fit' | 'fill'; music?: boolean }
  | { type: 'fade_out_music' }
  | { type: 'keep_music' }
  | { type: 'stop_music' }

/** The live media cue on the Slide layer, as an output draws it. */
export interface MediaSnapshotLayer {
  fit?: 'fit' | 'fill'
  kind: 'media'
  media: FileRef
  opacity: number
  /** Timed media only. */
  clock?: VideoClock
}

/** The scheme renderers load media through (spec 1.1, Q-G). Main serves only the logo and paths the service references. */
export const MEDIA_SCHEME = 'sb-media'

export const mediaUrl = (path: string, chosenAt?: number): string =>
  `${MEDIA_SCHEME}://file/${encodeURIComponent(path)}${chosenAt === undefined ? '' : `?v=${chosenAt}`}`

/** The path in a media URL, or null when the URL is not one of ours. */
export function pathOfUrl(url: string): string | null {
  const prefix = `${MEDIA_SCHEME}://file/`
  if (!url.startsWith(prefix)) return null
  try {
    const path = decodeURIComponent(url.slice(prefix.length).split(/[?#]/)[0] ?? '')
    return path.startsWith('/') ? path : null
  } catch {
    console.warn('[screen-buddy] media-url failed code=BAD_ENCODING')
    return null
  }
}

const TYPES = new Map(Object.entries({
  mp3: 'audio/mpeg',
  wav: 'audio/wav',
  m4a: 'audio/mp4',
  aac: 'audio/aac',
  flac: 'audio/flac',
  ogg: 'audio/ogg',
  opus: 'audio/ogg',
  mp4: 'video/mp4',
  m4v: 'video/mp4',
  mov: 'video/quicktime',
  webm: 'video/webm',
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  webp: 'image/webp',
  gif: 'image/gif',
}))

export const mediaExtensions = [...TYPES.keys()]

export function contentType(path: string): string {
  const name = path.split('/').at(-1) ?? path
  const extension = name.includes('.') ? (name.split('.').at(-1) ?? '').toLowerCase() : ''
  return TYPES.get(extension) ?? 'application/octet-stream'
}

/** The file's kind by extension: unknown formats are tried as video. */
export function fileRef(path: string): FileRef {
  const name = path.split('/').at(-1) ?? path
  const type = contentType(name)
  const kind = type.startsWith('audio/') ? 'audio' : type.startsWith('image/') ? 'image' : 'video'
  return { type: 'file', path, kind, name }
}

/** How much to scale a picture of `src` size on a `dst` frame: fit shows it all (bars), fill covers (crop). */
export function fitScale(
  src: { width: number; height: number },
  dst: { width: number; height: number },
  mode: 'fit' | 'fill',
): { x: number; y: number } {
  if (!src.width || !src.height || !dst.width || !dst.height) return { x: 1, y: 1 }
  const ratio = src.width / src.height / (dst.width / dst.height)
  const wide = ratio >= 1
  if ((mode === 'fit') === wide) return { x: 1, y: 1 / ratio }
  return { x: ratio, y: 1 }
}

/** Output sync needs negative targets before the scheduled start. Loop from the same clock on every device. */
export function playbackTarget(clock: VideoClock, duration: number, now: number): number {
  if (!clock.playing) return clock.position
  const elapsed = (now - clock.startAt) / 1000
  return clock.loop && duration > 0 && elapsed >= duration ? elapsed % duration : elapsed
}

/** Seconds into the video at `now`, clamped to its length. */
export function positionAt(clock: VideoClock, duration: number, now: number): number {
  const position = playbackTarget(clock, duration, now)
  return Math.min(Math.max(position, 0), duration)
}

/** A background's name for people and the test hook: "aurora", the file name, or the color. */
export const backgroundName = (media: BackgroundSpec['media']): string =>
  media.type === 'color' ? media.value : media.ref.type === 'builtin' ? media.ref.id : media.ref.name

/** "1:05" from seconds, rounded up so a countdown reads 0:00 only at the end. */
export function clockText(seconds: number): string {
  const whole = Math.max(0, Math.ceil(seconds - 0.001))
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, '0')}`
}
