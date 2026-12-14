// Media in the show (spec 16, addenda A2 and A3): file references, the default background, media items and
// video playback. Pure data and functions, shared by main, the control window, the outputs and the audio window.

/** A file on this Mac, referenced by absolute path (relative paths wait for the service file). */
export interface FileRef {
  type: 'file'
  path: string
  kind: 'image' | 'video'
  name: string
}

/** A background (Q-W): a media file or built-in, or a plain color, darkened by `dim` (0..0.8). */
export interface BackgroundSpec {
  media: { type: 'media'; ref: { type: 'builtin'; id: 'aurora' } | FileRef } | { type: 'color'; value: string }
  dim: number
}

/** Per-cue video settings (A3 §10). `end` is 'stop' only so far: hold the last frame. */
export interface VideoSettings {
  sound: boolean
  volume: number
}

export interface MediaSlide {
  fit?: 'fit' | 'fill'
  id: string
  content: { type: 'media'; media: FileRef }
  edited: boolean
  /** Video only. */
  video?: VideoSettings
  /** Seconds, from the import probe. Video only. */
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
} & ({ playing: true; startAt: number } | { playing: false; position: number })

/** What a renderer needs to play the live video cue in step with the others. */
export type VideoClock = { playing: true; startAt: number } | { playing: false; position: number }

/** Actions on media (catalog names from A2 §13 and A3 §10). */
export type MediaAction =
  | { type: 'add_media'; file: FileRef; duration: number | null }
  | { type: 'set_default_background'; spec: BackgroundSpec | null }
  | { type: 'set_item_background'; itemId: string; spec: BackgroundSpec | null }
  | { type: 'play_video' }
  | { type: 'pause_video' }
  | { type: 'seek_video'; seconds: number }
  | { type: 'restart_video' }
  | { type: 'set_cue_video'; itemId: string; slideId: string; sound?: boolean; volume?: number; fit?: 'fit' | 'fill' }

/** The live media cue on the Slide layer, as an output draws it. */
export interface MediaSnapshotLayer {
  fit?: 'fit' | 'fill'
  kind: 'media'
  media: FileRef
  opacity: number
  /** Video only. */
  clock?: VideoClock
}

/** The scheme renderers load media through (spec 1.1, Q-G). Main serves only paths the service references. */
export const MEDIA_SCHEME = 'sb-media'

export const mediaUrl = (path: string): string => `${MEDIA_SCHEME}://file/${encodeURIComponent(path)}`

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

const IMAGE_EXTENSIONS = new Set(['png', 'jpg', 'jpeg', 'webp', 'gif'])

/** The file's kind by extension: images by name, everything else is tried as video. */
export function fileRef(path: string): FileRef {
  const name = path.split('/').at(-1) ?? path
  const extension = name.includes('.') ? (name.split('.').at(-1) ?? '').toLowerCase() : ''
  return { type: 'file', path, kind: IMAGE_EXTENSIONS.has(extension) ? 'image' : 'video', name }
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

/** Seconds into the video at `now`, clamped to its length. */
export function positionAt(clock: VideoClock, duration: number, now: number): number {
  const position = clock.playing ? (now - clock.startAt) / 1000 : clock.position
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
