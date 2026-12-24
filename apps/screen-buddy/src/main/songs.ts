import type { Item, Service, Slide, SongItem, TextItem } from '../shared/model'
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

/** A new service from a template: everything the operator built, with nothing on the layers and no live cue. */
export function serviceFromTemplate(template: Service, name: string): Service {
  const { layers, live } = emptyService()
  return {
    ...template, name, live,
    layers: layers.map(layer => ({ ...layer, opacity: template.layers.find(l => l.kind === layer.kind)?.opacity ?? layer.opacity })),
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

function verified(slide: Slide): Slide {
  const { unverified: _, ...rest } = slide
  return rest
}

/** Lyrics the operator still has to read: every slide of `song`, or only those whose words `before` did not have. */
export function markUnverified(song: SongItem, before?: SongItem): SongItem {
  const known = new Map(before?.sections.flatMap((s) => s.slides.map((slide) => [slide.content.lines.join('\n'), slide.unverified === true] as const)))
  return withSlides(song, (slide) => (known.get(slide.content.lines.join('\n')) === false ? slide : { ...slide, unverified: true }))
}

export const isUnverified = (item: Item | undefined): boolean =>
  item?.kind === 'song' && item.sections.some((s) => s.slides.some((slide) => slide.unverified))

/** The same song with nothing left to review. */
export const markVerified = (song: SongItem): SongItem => withSlides(song, verified)

const withSlides = (song: SongItem, change: (slide: Slide) => Slide): SongItem =>
  ({ ...song, sections: song.sections.map((s) => ({ ...s, slides: s.slides.map(change) })) })

/** Replaces one slide's lines; the section is shared, so the edit shows wherever it repeats (AC 12). */
export function withSlideLines<T extends SongItem | TextItem>(item: T, slideId: string, lines: string[], unverified = false): T | null {
  if (!item.sections.some((s) => s.slides.some((slide) => slide.id === slideId))) return null
  return {
    ...item,
    sections: item.sections.map((s) => ({
      ...s,
      slides: s.slides.map((slide) => (slide.id === slideId ? { ...verified(slide), content: { type: 'text' as const, lines }, edited: true, ...(unverified && { unverified }) } : slide)),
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

// Copy only the song itself. The service owns styling, file references and its own item IDs.
export function copySong(song: SongItem, id: string): SongItem {
  const sectionIds = new Map(song.sections.map((section, i) => [section.id, id + '-s' + (i + 1)]))
  const sections = song.sections.map(section => {
    const sectionId = sectionIds.get(section.id) ?? section.id
    return {
      id: sectionId, name: section.name,
      slides: section.slides.map((slide, i) => ({ ...slide, id: sectionId + '-' + (i + 1) })),
    }
  })
  const arrangement = song.arrangement.flatMap(key => sectionIds.get(key) ?? [])
  return { kind: 'song', id, title: song.title, linesPerSlide: song.linesPerSlide, themeId: song.themeId, sections, arrangement }
}

export const songIdentity = (item: SongItem) => JSON.stringify([item.title.trim().toLowerCase(),
    item.sections.map(section => section.slides.flatMap(slide => slide.content.lines))])

export function catalogSong(library: SongItem[], song: SongItem) {
  const key = songIdentity(song)
  const match = library.find(entry => songIdentity(entry) === key)
  const libraryId = match?.id ?? 'library-' + (library.length + 1)
  return {
    // Words the operator adds themselves are words they know, also when the assistant wrote the same ones before.
    library: match ? (isUnverified(song) ? library : library.map((entry) => (entry === match && isUnverified(entry) ? markVerified(entry) : entry))) : [...library, copySong(song, libraryId)],
    song: { ...song, libraryId },
  }
}
