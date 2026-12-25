// What a Stream screen sends to the livestream (issue 25, ADR-008). Pure: main, the compositor and the control window use it.
export interface StreamFields {
  /** The words of the slide: small at the bottom, as large as in the room, or not at all. */
  words: 'lowerThird' | 'full' | 'off'
  /** A flat color for the video switcher to replace with the camera, or the same background as the room. */
  background: 'green' | 'black' | 'room'
  /** Names and credits from the Lower third layer. */
  lowerThird: boolean
  /** Picture and video cues. */
  media: boolean
  /** The Overlay layer: clock, countdown and messages. */
  overlay: boolean
}

/** Words over the camera. Overlays start off: a message for the room ("Move the blue car") is not for the stream. */
export const STREAM_DEFAULT: StreamFields = { words: 'lowerThird', background: 'green', lowerThird: true, media: true, overlay: false }

export const KEY_COLORS = { green: '#00FF00', black: '#000000' } as const

const WORDS: unknown[] = ['lowerThird', 'full', 'off'] satisfies StreamFields['words'][]
const BACKGROUNDS: unknown[] = ['green', 'black', 'room'] satisfies StreamFields['background'][]
const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null

export const isStreamFields = (value: unknown): value is StreamFields =>
  isRecord(value) && WORDS.includes(value['words']) && BACKGROUNDS.includes(value['background']) &&
  ['lowerThird', 'media', 'overlay'].every((field) => typeof value[field] === 'boolean')

/** A strip of the picture, in parts of its height. */
export interface Band {
  top: number
  height: number
}

const BAND_HEIGHT = 0.33

/** Where the small words go: along the bottom, or above the name and the message banner when those are showing. */
export function wordsBand(name: boolean, banner: boolean): Band {
  const bottom = name ? (banner ? 0.6 : 0.73) : banner ? 0.87 : 0.95
  return { top: bottom - BAND_HEIGHT, height: BAND_HEIGHT }
}
