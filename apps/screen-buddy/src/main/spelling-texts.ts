// The service's words as spell check reads and corrects them (spec 12.5): slide lines, item titles, the lower third
// and the overlay message. Speaker notes and media file names are left out:
// the audience never sees them (a Stage screen can show the notes).
import type { SpellingFix, SpellingPlace } from '../shared/check-service'
import { retitled } from '../shared/deck'
import { wordsToCheck } from '../shared/spelling'
import { stepCue } from './cues'
import { startItemId } from './groups'
import type { ShowState } from './show'
import { fieldsOf, nextStageItem } from './stage'
import { isBibleText } from './bible'
import type { Item, Service, Slide } from '../shared/model'

export interface ServiceText {
  place: SpellingPlace
  text: string
  /** "Amazing Grace · Verse 1 · slide 1" */
  location: string
  /** The passages this text may come from, its own slide's first. */
  references: string[]
}

/** A media item keeps its file's name as its title until someone renames it. */
const isFileTitle = (item: Item): boolean =>
  item.kind === 'media' && item.slides.some((s) => s.content.media.name.replace(/\.[^.]+$/, '') === item.title)

/** A duplicated or split Scripture slide has no reference of its own, so the item's other references count too. */
function referencesFor(item: Item, slide: Slide): string[] {
  if (item.kind !== 'text') return []
  const all = item.sections.flatMap((s) => s.slides.flatMap(({ reference }) => reference ?? []))
  return [...new Set(slide.reference ? [slide.reference, ...all] : all)]
}

/** Scripture stays as it is: a fix must never reword the bundled Bible text. */
export const isScripture = (references: string[], text: string): boolean => references.some((reference) => isBibleText(reference, text))

export function serviceTexts(service: Service): ServiceText[] {
  const texts: ServiceText[] = []
  for (const item of service.items) {
    if (item.kind === 'slot') continue // only the operator sees what an empty slot is for
    if (!isFileTitle(item)) texts.push({ place: { at: 'title', itemId: item.id }, text: item.title, location: `${item.title} · title`, references: [] })
    if (item.kind !== 'song' && item.kind !== 'text') continue
    for (const section of item.sections) {
      for (const [n, slide] of section.slides.entries()) {
        const references = referencesFor(item, slide)
        for (const [line, text] of slide.content.lines.entries()) {
          texts.push({ place: { at: 'slide', itemId: item.id, slideId: slide.id, line }, text, location: `${item.title} · ${section.name} · slide ${n + 1}`, references })
        }
      }
    }
  }
  for (const layer of service.layers) {
    if (layer.kind === 'lowerThird' && layer.content) {
      texts.push(
        { place: { at: 'lowerThird', field: 'title' }, text: layer.content.title, location: 'Lower third · title', references: [] },
        { place: { at: 'lowerThird', field: 'subtitle' }, text: layer.content.subtitle, location: 'Lower third · subtitle', references: [] },
      )
    }
    if (layer.kind === 'overlay' && layer.content?.type === 'message') {
      texts.push({ place: { at: 'message' }, text: layer.content.text, location: 'Overlay · message', references: [] })
    }
  }
  return texts
}

/** `text` with the word replaced, or null when it no longer stands there. */
const corrected = (text: string, { start, word, replacement }: SpellingFix): string | null =>
  wordsToCheck(text).some((w) => w.start === start && w.text === word) ? text.slice(0, start) + replacement + text.slice(start + word.length) : null

/** The service with one word put right, or null when that word is no longer there. */
function fixOne(service: Service, fix: SpellingFix): Service | null {
  const { place } = fix
  const done: string[] = []
  const change = (text: string): string => {
    const next = corrected(text, fix)
    if (next === null) return text
    done.push(next)
    return next
  }
  const next: Service = place.at === 'title' || place.at === 'slide'
    ? {
        ...service,
        items: service.items.map((item): Item => {
          if (item.id !== place.itemId) return item
          if (place.at === 'title') {
            const title = change(item.title)
            return item.kind === 'media' ? retitled(item, title) : { ...item, title }
          }
          if (item.kind !== 'song' && item.kind !== 'text') return item
          return {
            ...item,
            sections: item.sections.map((section) => ({
              ...section,
              slides: section.slides.map((slide) => slide.id !== place.slideId ? slide : {
                ...slide, edited: true,
                content: { type: 'text' as const, lines: slide.content.lines.map((line, n) => {
                  if (n !== place.line) return line
                  // An old suggestion can outlive the edit it was for.
                  if (isScripture(referencesFor(item, slide), line)) return line
                  return change(line)
                }) },
              }),
            })),
          }
        }),
      }
    : {
        ...service,
        layers: service.layers.map((layer) => {
          if (place.at === 'lowerThird' && layer.kind === 'lowerThird' && layer.content) {
            return { ...layer, content: { ...layer.content, [place.field]: change(layer.content[place.field]) } }
          }
          if (place.at === 'message' && layer.kind === 'overlay' && layer.content?.type === 'message') {
            return { ...layer, content: { ...layer.content, text: change(layer.content.text) } }
          }
          return layer
        }),
      }
  return done.length ? next : null
}

/** Words on a live screen stay as they are: the operator takes another cue (or clears the layer) first. */
export function liveWords(state: ShowState): (place: SpellingPlace) => boolean {
  if (!state.onAir) return () => false
  const { service } = state
  const stages = state.screens.filter((s) => s.layout === 'stage').map(fieldsOf)
  const next = stages.length ? stepCue(service, startItemId(state), 1) : null
  const upcoming = stages.some((s) => s.next) ? next : null
  const titles = new Set<string>()
  const after = stages.some((s) => s.nextItem) && nextStageItem(state, next)
  if (after) titles.add(after.id)
  if (upcoming && 'page' in upcoming.slide) titles.add(upcoming.itemId)
  const current = service.layers.find((l) => l.kind === 'slide')
  if (stages.length && current?.content && !current.cleared) {
    const item = service.items.find((i) => i.id === current.content?.itemId)
    if (item?.kind === 'media' && item.slides.some((s) => s.page !== undefined)) titles.add(item.id)
  }
  const overlay = service.layers.find((l) => l.kind === 'overlay')
  if (!overlay?.cleared && overlay?.content?.type === 'countdown' && overlay.content.itemId) titles.add(overlay.content.itemId)
  return (place) => {
    if (place.at === 'title') return titles.has(place.itemId)
    if (place.at === 'slide') return current?.content?.itemId === place.itemId ||
      (upcoming?.itemId === place.itemId && upcoming.slide.id === place.slideId)
    return service.layers.some((l) => l.kind === (place.at === 'message' ? 'overlay' : 'lowerThird') && !l.cleared)
  }
}

/** Applies every fix that still fits. Later words go first, so a fix never moves the next one in its line. */
export function fixSpelling(state: ShowState, fixes: SpellingFix[]) {
  const onScreen = liveWords(state)
  let next = state.service
  const places: SpellingPlace[] = []
  let live = 0
  for (const fix of fixes.toSorted((a, b) => b.start - a.start)) {
    if (onScreen(fix.place)) {
      live++
      continue
    }
    const done = fixOne(next, fix)
    if (!done) continue
    next = done
    places.push(fix.place)
  }
  return { service: next, fixed: places.length, places, live }
}

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null
const isText = (value: unknown): value is string => typeof value === 'string'

function isPlace(value: unknown): boolean {
  if (!isRecord(value)) return false
  switch (value['at']) {
    case 'title': return isText(value['itemId'])
    case 'slide': return isText(value['itemId']) && isText(value['slideId']) && Number.isInteger(value['line'])
    case 'lowerThird': return value['field'] === 'title' || value['field'] === 'subtitle'
    case 'message': return true
    default: return false
  }
}

/** The fields `fix_spelling` needs. */
export const isFixAction = (action: Record<string, unknown>): boolean =>
  Array.isArray(action['fixes']) && action['fixes'].every((fix: unknown) =>
    isRecord(fix) && isPlace(fix['place']) && Number.isInteger(fix['start']) && Number(fix['start']) >= 0 &&
    isText(fix['word']) && fix['word'] !== '' && isText(fix['replacement']) && fix['replacement'].trim() !== '' && !/[\r\n]/.test(fix['replacement']))
