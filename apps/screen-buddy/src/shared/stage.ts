// What a Stage screen shows besides the current words (issue 17), and where each part goes. Pure: main, the compositor
// and the control window all use it.
export interface StageFields {
  /** The upcoming slide. */
  next: boolean
  /** The title of the item after this one. */
  nextItem: boolean
  /** The live item's speaker notes. */
  notes: boolean
  clock: boolean
  /** A running countdown. */
  countdown: boolean
}

export const STAGE_FIELDS = ['next', 'nextItem', 'notes', 'clock', 'countdown'] as const satisfies (keyof StageFields)[]

export type StagePreset = 'worship' | 'sermon'

/** Worship is for singers and the band, Sermon for the speaker. A Stage screen starts as Worship. */
export const STAGE_PRESETS: Record<StagePreset, StageFields> = {
  worship: { next: true, nextItem: true, notes: false, clock: true, countdown: true },
  sermon: { next: true, nextItem: false, notes: true, clock: true, countdown: true },
}

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null

export const isStageFields = (value: unknown): value is StageFields =>
  isRecord(value) && STAGE_FIELDS.every((field) => typeof value[field] === 'boolean')

/** The preset these fields match, or null once the operator has changed one. */
export function presetOf(fields: StageFields): StagePreset | null {
  const same = (preset: StagePreset) => STAGE_FIELDS.every((field) => STAGE_PRESETS[preset][field] === fields[field])
  return same('worship') ? 'worship' : same('sermon') ? 'sermon' : null
}

export type StagePart = 'message' | 'current' | 'next' | 'nextItem' | 'notes' | 'strip'

const FIXED = { message: 0.14, nextItem: 0.08, strip: 0.15 }
const SHARE = { current: 50, next: 35, notes: 60 }
const ORDER: StagePart[] = ['message', 'current', 'next', 'nextItem', 'notes', 'strip']

/**
 * The parts on screen, top to bottom, in whole pixels that add up to `height`. The message, next item and clock strip
 * have fixed heights; the current words, next words and notes share the rest.
 */
export function stageRegions(shown: ReadonlySet<StagePart>, height: number): { part: StagePart; top: number; height: number }[] {
  const parts = ORDER.filter((part) => part === 'current' || shown.has(part))
  const fixed = (part: StagePart) => (part === 'message' || part === 'nextItem' || part === 'strip' ? FIXED[part] : 0)
  const share = (part: StagePart) => (part === 'current' || part === 'next' || part === 'notes' ? SHARE[part] : 0)
  const free = 1 - parts.reduce((sum, part) => sum + fixed(part), 0)
  const shares = parts.reduce((sum, part) => sum + share(part), 0)
  let end = 0
  let top = 0
  return parts.map((part) => {
    end += fixed(part) + (free * share(part)) / shares
    const bottom = Math.round(end * height)
    const region = { part, top, height: bottom - top }
    top = bottom
    return region
  })
}
