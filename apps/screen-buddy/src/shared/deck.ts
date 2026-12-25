// A finished PDF deck (issue 15): each page becomes one picture slide. The checks, messages and the draft the operator
// reviews before anything reaches the service. Pure data and functions.
import type { MediaItem } from './media'

export const MAX_DECK_BYTES = 200 * 1024 * 1024
export const MAX_DECK_PAGES = 300
/** One page's picture, as the control window hands it to main. */
export const MAX_PAGE_BYTES = 64 * 1024 * 1024

/** The frame a page is drawn to fit, in pixels: sharper than Full HD, light enough to load between two slides. */
export const PAGE_FRAME = { width: 2560, height: 1440 }

export const DECK_MESSAGE = {
  cantOpen: "This PDF can't be opened. Export it again, then retry.",
  locked: 'This PDF needs a password. Save a copy without one, then import that.',
  tooBig: 'That PDF is over 200 MB. Export a smaller copy, or split it.',
  tooLong: `That PDF has more than ${MAX_DECK_PAGES} pages. Split it into shorter decks.`,
  cantSave: "The pages couldn't be saved. Check free disk space, then try again. Nothing was added.",
  cantRead: (page: number) => `Page ${page} can't be read. Leave it out, or export the PDF again. Nothing was added.`,
}

export const isPdf = (name: string): boolean => /\.pdf$/i.test(name)
/** A page's number in its PDF: 1 and up. */
export const isPageNumber = (value: unknown): value is number => Number.isInteger(value) && Number(value) > 0
/** What a page's slide is called where a screen or the operator needs words for it. */
export const pageName = (title: string, page: number): string => `${title} · page ${page}`
/** A media item under a new title. Its deck pages carry the title too, on Stage screens. */
export const retitled = (item: MediaItem, title: string): MediaItem => ({
  ...item, title,
  slides: item.slides.map((slide) => slide.page === undefined ? slide
    : { ...slide, content: { ...slide.content, media: { ...slide.content.media, name: pageName(title, slide.page) } } }),
})
export const deckTitle = (name: string): string => name.replace(/\.pdf$/i, '').trim() || 'Slides'

/** How much to scale a page so it fits `frame` with its proportions kept. */
export const pageScale = (page: { width: number; height: number }, frame: { width: number; height: number }): number =>
  Math.min(frame.width / page.width, frame.height / page.height)

/** One page under review. `page` is its number in the PDF, whatever its place in the new order. */
export interface DeckPage {
  page: number
  /** 'damaged': it can be used, but a picture on it can't be read. */
  state: 'reading' | 'ready' | 'damaged' | 'unreadable'
  kept: boolean
}

export const deckPages = (count: number): DeckPage[] =>
  Array.from({ length: count }, (_, i) => ({ page: i + 1, state: 'reading', kept: true }))

/** A page has been read. One that can't be is left out, and can't be put back. */
export const pageRead = (pages: DeckPage[], page: number, state: 'ready' | 'damaged' | 'unreadable'): DeckPage[] =>
  pages.map((p) => (p.page !== page ? p : { ...p, state, kept: p.kept && state !== 'unreadable' }))

export const togglePage = (pages: DeckPage[], page: number): DeckPage[] =>
  pages.map((p) => (p.page === page && p.state !== 'unreadable' ? { ...p, kept: !p.kept } : p))

export function movePage(pages: DeckPage[], page: number, step: 1 | -1): DeckPage[] {
  const from = pages.findIndex((p) => p.page === page)
  const moved = pages[from]
  const other = pages[from + step]
  if (!moved || !other) return pages
  return pages.map((p) => (p === moved ? other : p === other ? moved : p))
}

/** The page numbers to add, in the reviewed order. */
export const keptPages = (pages: DeckPage[]): number[] => pages.filter((p) => p.kept).map((p) => p.page)

export type DeckRead = { ok: true; bytes: Uint8Array } | { ok: false; error: string }
