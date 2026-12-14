import type { Item, Service, SongItem, TextItem } from '../shared/model'
import { splitLyrics, type LinesPerSlide } from '../shared/lyrics'

/** A new service has no items (spec 14.4) and four empty layers. */
export function emptyService(): Service {
  return {
    id: 'service',
    name: 'Untitled service',
    items: [],
    transition: { kind: 'cut', seconds: 0 },
    layers: [
      { kind: 'background', content: null, cleared: false, opacity: 1 },
      { kind: 'slide', content: null, cleared: false, opacity: 1 },
      { kind: 'lowerThird', content: null, cleared: false, opacity: 1 },
      { kind: 'overlay', content: null, cleared: false, opacity: 1 },
    ],
    live: { itemId: null, cueIndex: null },
  }
}

/**
 * A song item from pasted lyrics (spec 8), or the reason there is none. A blank title becomes the first lyric line.
 * Section ids are `{id}-s{n}`, slide ids `{section id}-{n}`. A pasted song has no background of its own: it plays
 * the service default, else its theme's Aurora (A2 §3).
 */
export function songFromLyrics(id: string, title: string, lyrics: string, linesPerSlide: LinesPerSlide): SongItem | string {
  const split = splitLyrics(lyrics, linesPerSlide)
  if (!split.ok) return split.error
  const sections = split.sections.map((section, index) => {
    const sectionId = `${id}-s${index + 1}`
    return {
      id: sectionId,
      name: section.name,
      slides: section.slides.map((lines, n) => ({ id: `${sectionId}-${n + 1}`, content: { type: 'text' as const, lines }, edited: false })),
    }
  })
  return {
    kind: 'song',
    id,
    title: title.trim() || (split.sections[0]?.slides[0]?.[0] ?? ''),
    linesPerSlide,
    sections,
    arrangement: split.arrangement.flatMap((index) => sections[index]?.id ?? []),
    themeId: 'deep',
  }
}

/** Inserts `item` after the item `after` (spec 13: after the selected item), or at the end. */
export function insertAfter(items: Item[], item: Item, after: string | null): Item[] {
  const at = items.findIndex((i) => i.id === after)
  return at === -1 ? [...items, item] : [...items.slice(0, at + 1), item, ...items.slice(at + 1)]
}

/** Replaces one slide's lines; the section is shared, so the edit shows wherever it repeats (AC 12). */
export function withSlideLines(item: SongItem | TextItem, slideId: string, lines: string[]): SongItem | TextItem | null {
  if (!item.sections.some((s) => s.slides.some((slide) => slide.id === slideId))) return null
  return {
    ...item,
    sections: item.sections.map((s) => ({
      ...s,
      slides: s.slides.map((slide) => (slide.id === slideId ? { ...slide, content: { type: 'text' as const, lines }, edited: true } : slide)),
    })),
  }
}

export function countdownTime(seconds: unknown, until: unknown) {
  if (until === undefined && typeof seconds === 'number' && Number.isSafeInteger(seconds) && seconds > 0) {
    return { mode: 'duration' as const, seconds }
  }
  if (seconds === undefined && typeof until === 'string' && /^([01][0-9]|2[0-3]):[0-5][0-9]$/.test(until)) {
    return { mode: 'until' as const, until }
  }
  return null
}
