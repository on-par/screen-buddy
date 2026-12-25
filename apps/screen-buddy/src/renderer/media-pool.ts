// The media elements of one page (an output, or the control window's previews). Thin: every decision is in
// shared/playback.ts. Elements are always muted; sound plays only in the audio window (G10, Q-D).
import { fileRef, mediaUrl, pathOfUrl, playbackTarget, positionAt, type FileRef, type VideoClock } from '../shared/media'
import type { Snapshot } from '../shared/model'
import { designFiles } from '../shared/design'
import { isLastFrame, loadStep, syncStep } from '../shared/playback'

export interface MediaFrame {
  source: HTMLVideoElement | HTMLImageElement
  width: number
  height: number
  /** Changes when the element has a new picture to upload. */
  version: number
}

export interface MediaFrames {
  frame(ref: FileRef, role: 'background' | 'cue'): MediaFrame | null
}

export type VideoStatus = 'loading' | 'playing' | 'paused' | 'ended' | 'error'

export interface MediaPool extends MediaFrames {
  /** Loads, plays and parks elements for this snapshot. Call once per animation frame. */
  update(snapshot: Snapshot, now: number): void
  /** For a take of a picture or video that is not ready yet: keep showing what was there ('hold'), for at most 3 s (Q-X 5). */
  loadStep(snapshot: Snapshot, now: number): 'hold' | 'show' | 'error'
  status(ref: FileRef, now: number): VideoStatus
}

const warnMedia = (where: string, element: HTMLMediaElement): void =>
  console.warn(`[screen-buddy] media-${where} failed code=${element.error?.code ?? 'unknown'}`)

function videoElement(url: string): HTMLVideoElement {
  const video = document.createElement('video')
  video.muted = true
  video.defaultMuted = true
  video.playsInline = true
  video.preload = 'auto'
  video.crossOrigin = 'anonymous'
  video.src = url
  return video
}

/** The file as chosen: the same logo path chosen again is a new picture. */
const urlOf = (ref: FileRef): string => mediaUrl(ref.path, ref.chosenAt)

const ready = (video: HTMLVideoElement): boolean => video.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA

const play = (video: HTMLVideoElement): void => {
  if (!video.paused) return
  video.play().catch((error: unknown) => {
    // Pausing or replacing the element interrupts play(); that is expected.
    if (!(error instanceof DOMException && error.name === 'AbortError')) {
      console.warn(`[screen-buddy] media-play failed code=${error instanceof Error ? error.name : 'unknown'}`)
    }
  })
}

/** A seamless background loop (G8): A plays, B waits parked at 0; on A's last frame B takes over and A is parked. */
class Loop {
  readonly elements: [HTMLVideoElement, HTMLVideoElement]
  active = 0
  failed = false
  private previous: number | null = null
  version = 0

  constructor(url: string) {
    this.elements = [videoElement(url), videoElement(url)]
    for (const element of this.elements) {
      element.addEventListener('error', () => {
        if (!this.failed) warnMedia('loop', element)
        this.failed = true
      })
      // A fallback in case the last-frame callback was missed: never sit on an ended clip.
      element.addEventListener('ended', () => {
        if (element === this.current) this.swap()
      })
    }
    play(this.current)
    this.watch()
  }

  get current(): HTMLVideoElement {
    return this.active === 0 ? this.elements[0] : this.elements[1]
  }

  private watch(): void {
    const element = this.current
    element.requestVideoFrameCallback((_now, metadata) => {
      if (element !== this.current) return
      this.version += 1
      if (isLastFrame(metadata.mediaTime, this.previous, element.duration)) this.swap()
      else {
        this.previous = metadata.mediaTime
        this.watch()
      }
    })
  }

  private swap(): void {
    const old = this.current
    this.active = 1 - this.active
    this.previous = null
    play(this.current)
    old.pause()
    old.currentTime = 0
    this.watch()
  }

  frame(): MediaFrame | null {
    const element = this.current
    if (this.failed || !ready(element)) return null
    return { source: element, width: element.videoWidth, height: element.videoHeight, version: this.version }
  }

  close(): void {
    for (const element of this.elements) {
      element.pause()
      element.removeAttribute('src')
      element.load()
    }
  }
}

interface Cue {
  element: HTMLVideoElement
  failed: boolean
  /** When this page first saw the cue live (for the 3 s wait), or null while it is only preloaded. */
  takenAt: number | null
  clock: VideoClock | null
  /** The version of the last picture handed out, or null before the first. */
  drawn: number | null
}

interface Still {
  image: HTMLImageElement
  failed: boolean
  /** When this page first saw the picture live, or null while it is only preloaded. */
  takenAt: number | null
}
const drawable = ({ image }: Still): boolean => image.complete && image.naturalWidth > 0

/** The still pictures a layer shows as cues. */
const stillsOf = (layer: Snapshot['layers'][number]): string[] => {
  const files = layer.kind === 'media' && layer.media.kind === 'image' ? [layer.media] : layer.kind === 'slide' ? designFiles(layer.design) : []
  return files.map(urlOf)
}

export function mediaPool(): MediaPool {
  const loops = new Map<string, Loop>()
  const cues = new Map<string, Cue>()
  const images = new Map<string, Still>()

  const cueOf = (url: string): Cue => {
    let cue = cues.get(url)
    if (!cue) {
      const element = videoElement(url)
      const created: Cue = { element, failed: false, takenAt: null, clock: null, drawn: null }
      element.addEventListener('error', () => {
        created.failed = true
        warnMedia('video', element)
      })
      element.load()
      cue = created
      cues.set(url, cue)
    }
    return cue
  }

  const imageOf = (url: string) => {
    let entry = images.get(url)
    if (!entry) {
      const image = new Image()
      image.crossOrigin = 'anonymous'
      const created: Still = { image, failed: false, takenAt: null }
      image.addEventListener('error', () => {
        created.failed = true
        console.warn('[screen-buddy] media-image failed code=LOAD_ERROR')
      })
      image.src = url
      entry = created
      images.set(url, entry)
    }
    return entry
  }

  const sync = (cue: Cue, now: number): void => {
    const { element, clock } = cue
    if (!clock || !ready(element) || !Number.isFinite(element.duration)) return
    const loop = clock.playing && !!clock.loop
    if (element.loop !== loop) element.loop = loop
    const target = playbackTarget(clock, element.duration, now)
    const step = syncStep(element.currentTime, target, clock.playing, element.duration, loop)
    if (step.seek !== null && !(element.ended && step.seek >= element.duration)) element.currentTime = step.seek
    element.playbackRate = step.rate
    if (step.play) play(element)
    else if (!element.paused) element.pause()
  }

  const stepOf: MediaPool['loadStep'] = (snapshot, now) => {
    const layer = snapshot.layers.find((l) => l.kind === 'media' || (l.kind === 'slide' && l.design))
    if (!layer) return 'show'
    if (layer.kind !== 'media' || layer.media.kind === 'image') {
      const steps = stillsOf(layer).map((url) => {
        const still = images.get(url)
        return still ? loadStep(still.takenAt ?? now, now, drawable(still), still.failed) : 'hold'
      })
      return steps.find((step) => step === 'hold') ?? steps.find((step) => step === 'error') ?? 'show'
    }
    if (layer.media.kind === 'audio') return 'show'
    const cue = cues.get(urlOf(layer.media))
    if (!cue) return 'hold'
    return loadStep(cue.takenAt ?? now, now, ready(cue.element), cue.failed)
  }

  return {
    update(snapshot, now) {
      const wanted = { loops: new Set<string>(), cues: new Set<string>(), images: new Set<string>() }
      for (const url of snapshot.preload ?? []) {
        (fileRef(pathOfUrl(url) ?? '').kind === 'image' ? wanted.images : wanted.cues).add(url)
      }
      for (const layer of snapshot.layers) {
        if (layer.kind === 'background' && layer.media.type === 'media' && layer.media.ref.type === 'file') {
          const url = mediaUrl(layer.media.ref.path)
          if (layer.media.ref.kind === 'video') wanted.loops.add(url)
          else wanted.images.add(url)
        } else if (layer.kind === 'slide' || (layer.kind === 'media' && layer.media.kind === 'image')) {
          for (const url of stillsOf(layer)) {
            wanted.images.add(url)
            imageOf(url).takenAt ??= now
          }
        } else if (layer.kind === 'media' && layer.media.kind !== 'audio') {
          const url = urlOf(layer.media)
          wanted.cues.add(url)
          const cue = cueOf(url)
          const restarted = JSON.stringify(cue.clock) !== JSON.stringify(layer.clock ?? null)
          const retry = restarted && layer.clock?.playing === true && cue.failed
          if (retry) {
            // Try again: a new clock for a failed video loads it afresh, with a fresh load wait.
            cue.failed = false
            cue.drawn = null
            cue.element.load()
          }
          if (cue.takenAt === null || retry) cue.takenAt = now
          cue.clock = layer.clock ?? null
          sync(cue, now)
        }
      }
      // The logo loads before it is asked for, but is no part of the take that `stepOf` waits for.
      if (snapshot.logo) wanted.images.add(urlOf(snapshot.logo.media))
      for (const url of wanted.loops) if (!loops.has(url)) loops.set(url, new Loop(url))
      for (const url of wanted.cues) cueOf(url)
      for (const url of wanted.images) imageOf(url)
      for (const [url, loop] of loops) {
        if (wanted.loops.has(url)) continue
        loop.close()
        loops.delete(url)
      }
      // What is on screen stays until the picture or video taken after it can be drawn, so a take never shows a gap.
      const holding = stepOf(snapshot, now) === 'hold'
      for (const [url, cue] of cues) {
        if (holding || wanted.cues.has(url)) {
          if (!snapshot.layers.some((l) => l.kind === 'media' && urlOf(l.media) === url)) {
            cue.takenAt = null
            cue.clock = null
            if (!cue.element.paused) cue.element.pause()
          }
          continue
        }
        cue.element.pause()
        cue.element.removeAttribute('src')
        cue.element.load()
        cues.delete(url)
      }
      const settled = !holding && [...wanted.images].every((url) => drawable(imageOf(url)) || imageOf(url).failed)
      for (const [url, still] of images) {
        if (!wanted.images.has(url)) {
          if (settled) images.delete(url)
        } else if (!snapshot.layers.some((l) => stillsOf(l).includes(url))) still.takenAt = null
      }
    },

    loadStep: stepOf,

    status(ref, now) {
      const cue = cues.get(urlOf(ref))
      if (!cue) return 'loading'
      if (!ready(cue.element)) return loadStep(cue.takenAt ?? now, now, false, cue.failed) === 'error' ? 'error' : 'loading'
      if (cue.clock && positionAt(cue.clock, cue.element.duration, now) >= cue.element.duration) return 'ended'
      return cue.element.paused ? 'paused' : 'playing'
    },

    frame(ref, role) {
      const url = urlOf(ref)
      if (ref.kind === 'image') {
        const entry = images.get(url)
        if (!entry || entry.failed || !drawable(entry)) return null
        return { source: entry.image, width: entry.image.naturalWidth, height: entry.image.naturalHeight, version: 0 }
      }
      // The same file can be a muted motion background and an independently timed cue.
      if (role === 'background') return loops.get(url)?.frame() ?? null
      const cue = cues.get(url)
      if (!cue || cue.failed) return null
      const { element } = cue
      // While it seeks there is no picture to upload: the last one stays up, so a seek never flashes black.
      if (!ready(element)) return cue.drawn === null ? null : { source: element, width: element.videoWidth, height: element.videoHeight, version: cue.drawn }
      // Last-frame hold (Q-X 3): after the end the texture keeps the last frame uploaded.
      const version = element.ended ? -2 : element.currentTime
      cue.drawn = version
      return { source: element, width: element.videoWidth, height: element.videoHeight, version }
    },
  }
}
