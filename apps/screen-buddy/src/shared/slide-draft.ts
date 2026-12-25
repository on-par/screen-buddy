// The slide editor's draft: a song or text item's slides as text, changed freely and saved in one `edit_slides`.
import type { SectionEdit } from './model'

export interface DraftSlide {
  /** Stable while the editor is open. */
  key: string
  /** The slide it came from; a new slide has none yet. */
  id?: string
  /** The slide a new one was made from, whose design and media it keeps. */
  copyOf?: string
  text: string
}

export interface DraftSection {
  id: string
  name: string
  slides: DraftSlide[]
}

interface Source {
  id: string
  name: string
  slides: { id: string; lines: string[] }[]
}

export const draftOf = (sections: Source[]): DraftSection[] =>
  sections.map(({ id, name, slides }) => ({ id, name, slides: slides.map((s) => ({ key: s.id, id: s.id, text: s.lines.join('\n') })) }))

/** A slide's lines as they are kept: trimmed, without blank lines. */
export const slideText = (lines: string[]): string[] => lines.map((l) => l.trim()).filter(Boolean)

export const linesOf = (text: string): string[] => slideText(text.split('\n'))

/** A slide's lines as they are saved: just as they were while nobody typed in it (imported text may be indented), else tidied. */
export const linesToSave = (text: string, before: string[] | undefined): string[] =>
  before && text === before.join('\n') ? before : linesOf(text)

/** Would saving `text` change the slide that holds `before`? A new slide (no `before`) always counts as changed. */
export const isChanged = (text: string, before: string[] | undefined): boolean =>
  before?.join('\n') !== linesToSave(text, before).join('\n')

export const allSlides = (draft: DraftSection[]): DraftSlide[] => draft.flatMap((s) => s.slides)

/** Replaces the slide `key` with `slides`: itself changed, itself and a new one, or nothing. */
export const replaceSlide = (draft: DraftSection[], key: string, slides: (slide: DraftSlide) => DraftSlide[]): DraftSection[] =>
  draft.map((section) => ({ ...section, slides: section.slides.flatMap((slide) => (slide.key === key ? slides(slide) : [slide])) }))

/** A new slide made from `slide`: its duplicate, or the second part of a split. */
export function copyOfSlide(slide: DraftSlide, key: string, text = slide.text): DraftSlide {
  const copyOf = slide.id ?? slide.copyOf
  return { key, text, ...(copyOf !== undefined && { copyOf }) }
}

/** An empty slide after `slide`. After a designed slide it has the same look; otherwise it starts without media. */
export function newSlide(sections: { slides: { id: string; design?: unknown }[] }[], slide: DraftSlide, key: string): DraftSlide {
  const from = slide.id ?? slide.copyOf
  const designed = sections.some((s) => s.slides.some((one) => one.id === from && one.design !== undefined))
  return designed ? copyOfSlide(slide, key, '') : { key, text: '' }
}

/** Splits a slide's text at the cursor; the first part stays the slide it was. Null when a part would be empty. */
export function splitText(text: string, at: number): [string, string] | null {
  const parts: [string, string] = [text.slice(0, at).trim(), text.slice(at).trim()]
  return parts.every(Boolean) ? parts : null
}

/** The slide to select after `key` is deleted: the next one, else the one before. */
export function neighbour(draft: DraftSection[], key: string): string | null {
  const slides = allSlides(draft)
  const at = slides.findIndex((s) => s.key === key)
  return (slides[at + 1] ?? slides[at - 1])?.key ?? null
}

/** The sections whose slides differ from `sections`, as `edit_slides` takes them. Empty when there is nothing to save. */
export function changesIn(sections: Source[], draft: DraftSection[]): SectionEdit[] {
  return draft.flatMap(({ id, slides }) => {
    const before = sections.find((s) => s.id === id)?.slides ?? []
    const same = before.length === slides.length &&
      slides.every((s, i) => s.id === before[i]?.id && !isChanged(s.text, before[i]?.lines))
    return same ? [] : [{ id, slides: slides.map((s) => ({ ...(s.id !== undefined ? { id: s.id } : s.copyOf !== undefined && { copyOf: s.copyOf }), lines: linesToSave(s.text, before.find((b) => b.id === s.id)?.lines) })) }]
  })
}
