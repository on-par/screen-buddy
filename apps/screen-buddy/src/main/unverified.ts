// Unverified lyrics: any lyric slide created or edited by the assistant and not yet reviewed. The words decide, not the
// action that changed them, so every present and future action is covered. Only the operator's review clears the mark.
import type { Item, Slide, SongItem } from '../shared/model'

/** Whose change it is: the operator in the control window, or an assistant (an MCP client). */
export type Author = 'operator' | 'assistant'

const words = (slide: Slide): string => slide.content.lines.join('\n')
const slidesOf = (song: SongItem | undefined): Slide[] => song?.sections.flatMap((s) => s.slides) ?? []

/** Pairs of neighbouring letters, without capitals, spaces and punctuation. */
const pairs = (line: string): Set<string> => {
  const letters = Array.from(line.toLowerCase().replace(/[^\p{L}\p{M}\p{N}]/gu, ''))
  return new Set(letters.length < 2 ? letters : letters.slice(1).map((letter, n) => `${letters[n]}${letter}`))
}
/** Whether one line is the other touched up (a typo put right, a word changed): at least half of their letter pairs are shared. */
function touchedUp(line: Set<string>, waiting: Set<string>): boolean {
  const shared = [...line].filter((pair) => waiting.has(pair)).length
  return shared > 0 && shared * 4 >= line.size + waiting.size
}

function mark(before: SongItem | undefined, song: SongItem, by: Author): SongItem {
  if (before?.sections === song.sections) return song
  const old = slidesOf(before)
  const waiting = old.filter((s) => s.unverified).flatMap((s) => s.content.lines.map(pairs))
  // Each old slide stands for one slide at most: another slide given the same words was edited, not kept.
  const left = [...old]
  const kept = new Map<Slide, Slide>()
  const keep = (slide: Slide, at: number) => {
    for (const was of at < 0 ? [] : left.splice(at, 1)) kept.set(slide, was)
  }
  for (const slide of slidesOf(song)) keep(slide, left.findIndex((s) => s.id === slide.id && words(s) === words(slide)))
  for (const slide of slidesOf(song)) if (!kept.has(slide)) keep(slide, left.findIndex((s) => words(s) === words(slide)))
  const unverified = (slide: Slide): boolean => {
    const same = kept.get(slide)
    if (same) return same.unverified === true
    // The operator's own words need no review, but splitting or touching up a waiting slide is not a review of it.
    return by === 'assistant' || slide.unverified === true || slide.content.lines.some((line) => waiting.some((was) => touchedUp(pairs(line), was)))
  }
  if (slidesOf(song).every((slide) => (slide.unverified === true) === unverified(slide))) return song
  return {
    ...song,
    sections: song.sections.map((section) => ({
      ...section,
      slides: section.slides.map((slide) => {
        const { unverified: _was, ...rest } = slide
        return unverified(slide) ? { ...rest, unverified: true as const } : rest
      }),
    })),
  }
}

/** `after` with the lyric slides `by` created or changed since `before` marked, or left as they were. */
export function markUnverified(before: readonly Item[], after: SongItem[], by: Author): SongItem[]
export function markUnverified(before: readonly Item[], after: Item[], by: Author): Item[]
export function markUnverified(before: readonly Item[], after: Item[], by: Author): Item[] {
  if (before === after) return after
  const next = after.map((item) => {
    if (item.kind !== 'song') return item
    const old = before.find((i) => i.id === item.id)
    return mark(old?.kind === 'song' ? old : undefined, item, by)
  })
  return next.every((item, n) => item === after[n]) ? after : next
}

/** The song with its mark cleared on `slideIds`, or on every slide; null when none was waiting. */
export function reviewed(song: SongItem, slideIds?: readonly string[]): SongItem | null {
  const done = (slide: Slide) => slide.unverified === true && (slideIds?.includes(slide.id) ?? true)
  if (!slidesOf(song).some(done)) return null
  return {
    ...song,
    sections: song.sections.map((section) => ({
      ...section,
      slides: section.slides.map((slide) => {
        if (!done(slide)) return slide
        const { unverified: _was, ...rest } = slide
        return rest
      }),
    })),
  }
}

/** The library's copy of a reviewed song: the slides with the same words are reviewed too. */
export function reviewedCopy(copy: SongItem, song: SongItem): SongItem {
  const fine = new Set(slidesOf(song).filter((s) => !s.unverified).map(words))
  return reviewed(copy, slidesOf(copy).filter((s) => fine.has(words(s))).map((s) => s.id)) ?? copy
}
