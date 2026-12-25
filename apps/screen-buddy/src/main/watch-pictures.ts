// The latest picture of each screen for watching devices. Pictures are taken only while someone asks,
// one at a time per screen and shared by every device, so more devices never mean more work for the outputs.
import { warn } from '../shared/warn'

export interface Picture {
  jpeg: Buffer
  /** It was drawn with a Stage screen's private parts. */
  isPrivate: boolean
}

/** Takes a picture of a screen. It may never answer: a stuck window must not stop the others. */
export type Capture = (screenId: string) => Promise<Picture | null>

/** About four pictures a second. */
const EVERY = 250
/** How long to wait for a picture, and how old one may be before it no longer counts as what is on screen. */
const TOO_LONG = 3000

export function watchPictures(capture: Capture, now: () => number = Date.now) {
  const latest = new Map<string, Picture & { version: number; at: number }>()
  /** When the picture being taken of each screen was asked for. */
  const taking = new Map<string, number>()
  const asked = new Map<string, number>()
  let version = 0

  const take = (screenId: string): void => {
    const at = now()
    if (at - (taking.get(screenId) ?? -Infinity) < TOO_LONG || at - (asked.get(screenId) ?? -Infinity) < EVERY) return
    if (taking.has(screenId)) warn(`watch-picture ${screenId}`, Object.assign(new Error('No answer'), { code: 'TIMEOUT' }))
    taking.set(screenId, at)
    asked.set(screenId, at)
    capture(screenId).then((picture) => {
      if (taking.get(screenId) !== at) return
      taking.delete(screenId)
      if (!picture) return
      const before = latest.get(screenId)
      const same = before?.isPrivate === picture.isPrivate && before.jpeg.equals(picture.jpeg)
      latest.set(screenId, { ...picture, version: same ? before.version : ++version, at })
    }, (error: unknown) => {
      warn(`watch-picture ${screenId}`, error)
      if (taking.get(screenId) === at) taking.delete(screenId)
    })
  }

  return {
    /** The screen's current picture, or null when there is none fresh enough to trust. Asks for the next one. */
    current(screenId: string) {
      take(screenId)
      const picture = latest.get(screenId)
      return picture && now() - picture.at < TOO_LONG ? picture : null
    },
  }
}
