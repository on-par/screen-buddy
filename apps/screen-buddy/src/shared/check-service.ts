// Check service (spec 12.5): what the pass before going live finds, as main works it out and the Check panel lists it.
import type { DesignElement } from './design'
import type { FileRef } from './media'
import type { StyleScope } from './model'
import type { ResolvedStyle } from './style'

export interface MediaCheck {
  file: FileRef
  uses: string[]
  /** The first item that uses it; none for the default background. */
  itemId?: string
  status: 'available' | 'missing' | 'unreadable' | 'unsupported' | 'ready'
}

/** Where a checked text lives. */
export type SpellingPlace =
  | { at: 'title'; itemId: string }
  | { at: 'slide'; itemId: string; slideId: string; line: number }
  | { at: 'lowerThird'; field: 'title' | 'subtitle' }
  | { at: 'message' }

/** Puts one word right: `word` must still stand at `start`, or the fix is skipped. */
export interface SpellingFix {
  place: SpellingPlace
  start: number
  word: string
  replacement: string
}

/** Panel order (spec 12.5). */
export const FINDING_GROUPS = ['fix', 'spelling', 'look'] as const
export type FindingGroup = (typeof FINDING_GROUPS)[number]

export type FindingKind =
  | 'media_missing' | 'media_unplayable' | 'text_too_long' | 'font_missing' | 'empty_slide' | 'countdown_no_time' | 'no_slides' | 'screen_missing'
  | 'misspelled' | 'unverified_lyrics' | 'layer_unseen' | 'no_screens'

export interface Finding {
  /** The same problem keeps its id from one pass to the next. */
  id: string
  group: FindingGroup
  kind: FindingKind
  title: string
  /** One line: "Amazing Grace · Verse 1 · slide 1". */
  location: string
  /** What a click goes to. */
  itemId?: string
  slideId?: string
  screenId?: string
  /** The song's slides waiting for review. */
  slideIds?: string[]
  /** Whose lyric style names the missing font. Not set when a slide's design does. */
  styleScope?: StyleScope
  /** The media file to replace. */
  path?: string
  /** Set on a misspelled word: where it stands and its replacements, best first. */
  spelling?: Omit<SpellingFix, 'replacement'> & { suggestions: string[] }
}

export interface CheckView {
  /** A pass the operator (or a client) asked for is running. */
  checking: boolean
  /** When the findings were last worked out (ms since epoch); null before the first pass. */
  at: number | null
  findings: Finding[]
  /** The language's name when its dictionary can't load: spelling rows are left out. */
  spellingUnavailable: string | null
}

/** A slide's words and style, for the page that can measure text to say whether they fit. */
export interface FitQuestion {
  id: number
  slides: { lines: string[]; style: ResolvedStyle; design?: DesignElement[] }[]
}

/** Font families for the page to look for on this Mac. It answers, for each, whether it is missing. */
export interface FontQuestion {
  id: number
  families: string[]
}

/** The findings worth stopping for: the Go Live nudge counts these (spec 12.5). */
export const blocking = (findings: Finding[]): Finding[] => findings.filter((f) => f.group !== 'look')

/** The first suggestion for each misspelled word that has one: "Fix N spelling mistakes". */
export const firstFixes = (findings: Finding[]): SpellingFix[] =>
  findings.flatMap(({ spelling }) => {
    const replacement = spelling?.suggestions[0]
    return spelling && replacement ? [{ place: spelling.place, start: spelling.start, word: spelling.word, replacement }] : []
  })
