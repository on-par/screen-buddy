import type { Item, Section, SectionEdit, Service, Slide, SongItem, TextItem } from '../shared/model'
import { slideText } from '../shared/slide-draft'
import { splitLyrics, type LinesPerSlide } from '../shared/lyrics'
import type { ParsedSong, SongMatch } from '../shared/song-import'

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

/** What a slide wears besides its words. */
const lookOf = (slide: Slide | undefined): Pick<Slide, 'background' | 'design'> =>
  ({ ...(slide?.background && { background: slide.background }), ...(slide?.design && { design: slide.design }) })

const words = (slide: Section['slides'][number]) => slide.content.lines.join('\n')

/**
 * Slides whose words are unchanged keep their design and the media put on them when the lyrics are split again. Slides
 * with the same words are matched in order, so media on one of them stays on that one.
 */
export function keepLooks(before: Section[], after: Section[]): Section[] {
  const old = before.flatMap((s) => s.slides)
  return after.map((section) => ({
    ...section,
    slides: section.slides.map((slide) => {
      const match = old.findIndex((o) => words(o) === words(slide))
      return match < 0 ? slide : { ...slide, ...lookOf(old.splice(match, 1)[0]) }
    }),
  }))
}

/** Inserts `item` after the item `after` (spec 13: after the selected item), or at the end. */
export function insertAfter(items: Item[], item: Item, after: string | null): Item[] {
  const at = items.findIndex((i) => i.id === after)
  return at === -1 ? [...items, item] : [...items.slice(0, at + 1), item, ...items.slice(at + 1)]
}

/** The slide without its mark. `apply` puts it back when the new words are the assistant's, or only a waiting line touched up. */
export function verified(slide: Slide): Slide {
  const { unverified: _, ...rest } = slide
  return rest
}

export const isUnverified = (item: Item | undefined): boolean =>
  item?.kind === 'song' && item.sections.some((s) => s.slides.some((slide) => slide.unverified))

/** Replaces one slide's lines; the section is shared, so the edit shows wherever it repeats (AC 12). */
export function withSlideLines<T extends SongItem | TextItem>(item: T, slideId: string, lines: string[]): T | null {
  if (!item.sections.some((s) => s.slides.some((slide) => slide.id === slideId))) return null
  return {
    ...item,
    sections: item.sections.map((s) => ({
      ...s,
      slides: s.slides.map((slide) => (slide.id === slideId ? { ...verified(slide), content: { type: 'text' as const, lines }, edited: true } : slide)),
    })),
  }
}

/** The item without one slide. A section left with no slides goes too, wherever the arrangement plays it. */
export function withoutSlide<T extends SongItem | TextItem>(item: T, slideId: string): T | null {
  const sections = item.sections
    .map((s) => (s.slides.some((slide) => slide.id === slideId) ? { ...s, slides: s.slides.filter((slide) => slide.id !== slideId) } : s))
  if (sections.every((s, n) => s === item.sections[n])) return null
  const kept = sections.filter((s, n) => s === item.sections[n] || s.slides.length > 0)
  return { ...item, sections: kept, arrangement: item.arrangement.filter((id) => kept.some((s) => s.id === id)) }
}

const sameLines = (a: string[], b: string[]): boolean => a.length === b.length && a.every((line, i) => line === b[i])

/** Does saving `lines` leave a slide that holds `old` as it is? Imported text may hold indents; those alone are no edit. */
export const keepsLines = (old: string[], lines: string[]): boolean => sameLines(old, lines) || sameLines(old, slideText(lines))

const slideNumber = (id: string): number => Number(/-(\d+)$/.exec(id)?.[1] ?? 0)

/**
 * The numbers a section's slide ids end in. A copy keeps them, so a song and its library entry can be matched slide by
 * slide after slides come and go in one of them. Ids without their own numbers are counted instead.
 */
function slideNumbers(slides: { id: string }[]): number[] {
  const numbers = slides.map((slide) => slideNumber(slide.id))
  return numbers.every(Boolean) && new Set(numbers).size === numbers.length ? numbers : slides.map((_, i) => i + 1)
}

/** Do two songs hold the same slides at the same places? True for the same numbers, or the same words throughout. */
export const sameSplit = (a: SongItem, b: SongItem): boolean => numbersIn(a) === numbersIn(b) || wordsIn(a) === wordsIn(b)

const numbersIn = (song: SongItem) => JSON.stringify(song.sections.map((s) => slideNumbers(s.slides)))
const wordsIn = (song: SongItem) => JSON.stringify(song.sections.map((s) => s.slides.map((slide) => slide.content.lines)))

/**
 * The item with new slides in the sections `edits` names, or why not. Untouched slides stay the same objects and
 * keep their ids, so the live slide can be followed. A section with no slides left is dropped, with its places in the
 * arrangement. Answers the item itself when nothing changed.
 */
export function withSlides<T extends SongItem | TextItem>(item: T, edits: SectionEdit[]): T | string {
  if (!edits.every((edit) => item.sections.some((s) => s.id === edit.id))) return 'No such section.'
  if (new Set(edits.map((edit) => edit.id)).size !== edits.length) return 'Name each section once.'
  let changed = false
  const sections: T['sections'] = []
  for (const section of item.sections) {
    const edit = edits.find((e) => e.id === section.id)
    if (!edit) {
      sections.push(section)
      continue
    }
    const kept = edit.slides.flatMap((slide) => slide.id ?? [])
    const named = [...kept, ...edit.slides.flatMap((slide) => slide.copyOf ?? [])]
    if (new Set(kept).size !== kept.length || !named.every((id) => section.slides.some((slide) => slide.id === id))) return 'No such slide.'
    let last = Math.max(0, ...section.slides.map((slide) => slideNumber(slide.id)))
    const slides = edit.slides.map((slide) => {
      const old = section.slides.find((s) => s.id === slide.id)
      if (old && keepsLines(old.content.lines, slide.lines)) return old
      // Words the operator typed are read. A copy of a slide still to be read is not.
      const unread = !old && section.slides.some((s) => s.unverified && keepsLines(s.content.lines, slide.lines))
      return {
        ...(old && verified(old)), ...lookOf(old ?? section.slides.find((s) => s.id === slide.copyOf)), id: old?.id ?? `${section.id}-${++last}`, content: { type: 'text' as const, lines: slideText(slide.lines) }, edited: true,
        ...(unread && { unverified: true as const }),
      }
    })
    if (slides.some((slide) => !slide.content.lines.length)) return 'A slide needs at least one line.'
    changed ||= slides.length !== section.slides.length || slides.some((slide, i) => slide !== section.slides[i])
    if (slides.length) sections.push({ ...section, slides })
  }
  if (!sections.length) return 'Keep at least one slide.'
  return changed ? { ...item, sections, arrangement: item.arrangement.filter((id) => sections.some((s) => s.id === id)) } : item
}

/** The library song after `before` became `after`: only the slides that changed, so edits kept to this service stay out. */
export function librarySlides(song: SongItem, before: SongItem, after: SongItem): SongItem {
  const sections = before.sections.flatMap((old, i) => {
    const own = song.sections[i]
    const now = after.sections.find((s) => s.id === old.id)
    if (!own || !now) return []
    const numbers = slideNumbers(now.slides)
    const slides = now.slides.map((slide, n) => ({ ...(own.slides[old.slides.indexOf(slide)] ?? slide), id: `${own.id}-${numbers[n]}` }))
    return [{ ...own, slides }]
  })
  const arrangement = song.arrangement.filter((id) => sections.some((s) => s.id === id))
  // Library sections are numbered by place, so they are numbered again after one goes.
  const renumbered = copySong({ ...song, sections, arrangement }, song.id)
  return { ...song, sections: renumbered.sections, arrangement: renumbered.arrangement }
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
    const numbers = slideNumbers(section.slides)
    return {
      id: sectionId, name: section.name,
      slides: section.slides.map(({ background: _media, design: _design, ...slide }, i) => ({ ...slide, id: sectionId + '-' + numbers[i] })),
    }
  })
  const arrangement = song.arrangement.flatMap(key => sectionIds.get(key) ?? [])
  return { kind: 'song', id, title: song.title, linesPerSlide: song.linesPerSlide, themeId: song.themeId, sections, arrangement,
    ...(song.credits && { credits: song.credits }) }
}

const wordsOf = (item: SongItem) => item.sections.map(section => section.slides.flatMap(slide => slide.content.lines))

export const songIdentity = (item: SongItem) => JSON.stringify([item.title.trim().toLowerCase(), wordsOf(item)])

export function catalogSong(library: SongItem[], song: SongItem) {
  const key = songIdentity(song)
  const match = library.find(entry => songIdentity(entry) === key)
  const libraryId = match?.id ?? 'library-' + (library.length + 1)
  return {
    library: match ? library : [...library, copySong(song, libraryId)],
    song: { ...song, libraryId },
  }
}

/** Finds an imported song in the library: the same title and words, else the same CCLI number, title or words. */
export function matchSong(library: SongItem[], { title, lyrics, linesPerSlide, credits }: ParsedSong): SongMatch {
  const song = songFromLyrics('import', title, lyrics, linesPerSlide)
  if (typeof song === 'string') return { kind: 'new' }
  const same = library.find(entry => songIdentity(entry) === songIdentity(song))
  if (same) return { kind: 'same', title: same.title }
  const name = song.title.trim().toLowerCase()
  const other = library.find(entry => credits.ccli && entry.credits?.ccli === credits.ccli) ??
    library.find(entry => entry.title.trim().toLowerCase() === name) ??
    library.find(entry => JSON.stringify(wordsOf(entry)) === JSON.stringify(wordsOf(song)))
  return other ? { kind: 'different', title: other.title } : { kind: 'new' }
}
