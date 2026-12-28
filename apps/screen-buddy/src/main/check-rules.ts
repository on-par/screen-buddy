// The Check service rules (spec 12.5): pure, from the show and what was learned about its words, media and slide sizes.
import type { Finding, MediaCheck } from '../shared/check-service'
import { textOf } from '../shared/design'
import type { Item, LayerKind, Slide, StyleScope } from '../shared/model'
import { cuesOf } from './cues'
import { statusOf, type ShowState } from './show'
import { layersFor } from './snapshot'
import { countdownTime } from './songs'
import type { ServiceText } from './spelling-texts'

export interface Misspelling {
  where: ServiceText
  word: string
  start: number
  /** Best first. */
  suggestions: string[]
}

export interface Learned {
  media: MediaCheck[]
  misspellings: Misspelling[]
  /** Ids of slides whose text is still too big at the smallest size. */
  tooLong: ReadonlySet<string>
  /** Font families that are not on this Mac. */
  missingFonts: ReadonlySet<string>
}

/** A font the slides are drawn with, and what names it: a lyric style, or the designs of one item's slides. */
export interface FontUse {
  family: string
  styleScope?: StyleScope
  item?: Extract<Item, { sections: unknown }>
  /** The designed slides that use it. */
  slides?: { slide: Slide; location: string }[]
}

/** The fonts behind the words on the slides. A style no slide takes its font from has nothing to fix. */
export function fontsUsed({ service, appStyle }: Pick<ShowState, 'service' | 'appStyle'>): FontUse[] {
  const uses = new Map<string, FontUse>()
  for (const item of service.items) {
    if (item.kind !== 'song' && item.kind !== 'text') continue
    for (const section of item.sections) {
      for (const [n, slide] of section.slides.entries()) {
        const { lines } = slide.content
        for (const element of slide.design?.elements ?? []) {
          if (element.kind !== 'text' || !textOf(element, lines).length) continue
          const { family } = element.style.font
          const key = `design:${item.id}:${family}`
          const use = uses.get(key) ?? { family, item, slides: [] }
          if (!use.slides?.some((s) => s.slide === slide)) use.slides?.push({ slide, location: `${item.title} · ${section.name} · slide ${n + 1}` })
          uses.set(key, use)
        }
        if (slide.design || lines.every((line) => !line.trim())) continue
        const own = item.kind === 'song' ? item.style?.font : undefined
        if (own) uses.set(`item:${item.id}`, { family: own.family, styleScope: 'item', item })
        else if (service.style?.font) uses.set('service', { family: service.style.font.family, styleScope: 'service' })
        else if (appStyle.font) uses.set('app', { family: appStyle.font.family, styleScope: 'app' })
      }
    }
  }
  return [...uses.values()]
}

const LAYER_NAMES: Record<LayerKind, string> = { background: 'Background', slide: 'Slide', lowerThird: 'Lower third', overlay: 'Overlay' }

function mediaFindings(media: MediaCheck[]): Finding[] {
  return media.flatMap(({ file, uses, status, itemId }): Finding[] => {
    if (status === 'available' || status === 'ready') return []
    const base = { group: 'fix' as const, location: [file.name, ...uses.filter((use) => use !== file.name)].join(' · '), ...(itemId && { itemId }) }
    return status === 'unsupported'
      ? [{ ...base, id: `media_unplayable:${file.path}`, kind: 'media_unplayable', title: "Media can't be played" }]
      : [{ ...base, id: `media_missing:${file.path}`, kind: 'media_missing', path: file.path, title: status === 'missing' ? 'Media not found' : "Media can't be read" }]
  })
}

function itemFindings(state: ShowState, tooLong: ReadonlySet<string>): Finding[] {
  return state.service.items.flatMap((item): Finding[] => {
    const base = { group: 'fix' as const, itemId: item.id }
    if (item.kind === 'countdown') {
      const time = item.mode === 'until' ? countdownTime(undefined, item.until) : countdownTime(item.seconds, undefined)
      return time ? [] : [{ ...base, id: `countdown_no_time:${item.id}`, kind: 'countdown_no_time', title: 'Countdown needs a time', location: item.title }]
    }
    // Left empty on purpose until someone fills it: the audience never sees it and Next skips it.
    if (item.kind === 'slot') return []
    const found: Finding[] = cuesOf(item).length ? [] : [{ ...base, id: `no_slides:${item.id}`, kind: 'no_slides', title: `No slides in ${item.title}`, location: item.title }]
    if (item.kind === 'media') return found
    for (const section of item.sections) {
      for (const [n, slide] of section.slides.entries()) {
        const at = { ...base, slideId: slide.id, location: `${item.title} · ${section.name} · slide ${n + 1}` }
        // A slide with no words but its own picture, video or design is there on purpose.
        if (slide.content.lines.every((line) => !line.trim())) {
          if (!slide.background && !slide.design) found.push({ ...at, id: `empty_slide:${item.id}:${slide.id}`, kind: 'empty_slide', title: 'Empty slide' })
        } else if (tooLong.has(slide.id)) found.push({ ...at, id: `text_too_long:${item.id}:${slide.id}`, kind: 'text_too_long', title: 'Text too long' })
      }
    }
    return found
  })
}

function fontFindings(state: ShowState, missing: ReadonlySet<string>): Finding[] {
  return fontsUsed(state).filter(({ family }) => missing.has(family)).map(({ family, styleScope, item, slides = [] }) => {
    const base = { group: 'fix' as const, kind: 'font_missing' as const, title: `Font not on this Mac: ${family}`, ...(item && { itemId: item.id }) }
    const [first] = slides
    if (!first) {
      const place = styleScope === 'app' ? 'All songs' : styleScope === 'service' ? 'This service' : item?.title
      return { ...base, id: `font_missing:${styleScope}:${item?.id ?? ''}`, location: `${place} · lyric style`, ...(styleScope && { styleScope }) }
    }
    return {
      ...base, id: `font_missing:design:${item?.id}:${family}`, slideId: first.slide.id,
      location: slides.length === 1 ? first.location : `${item?.title} · ${slides.length} designed slides`,
    }
  })
}

function screenFindings(state: ShowState): Finding[] {
  return state.screens.flatMap((screen): Finding[] => {
    const status = statusOf(screen, state)
    if (status !== 'missing' && status !== 'lost') return []
    return [{
      id: `screen_missing:${screen.id}`, group: 'fix', kind: 'screen_missing', screenId: screen.id, title: `${screen.name} has no display`,
      location: status === 'lost' ? 'Display unplugged' : 'Display not found',
    }]
  })
}

function spellingFindings(misspellings: Misspelling[]): Finding[] {
  return misspellings.map(({ where, word, start, suggestions }) => {
    const { place } = where
    return {
      id: `misspelled:${JSON.stringify(place)}:${start}`, group: 'spelling', kind: 'misspelled', title: word, location: where.location,
      ...('itemId' in place && { itemId: place.itemId }), ...('slideId' in place && { slideId: place.slideId }),
      spelling: { place, start, word, suggestions },
    }
  })
}

/** Lyric slides the assistant created or edited and nobody has reviewed yet: one row per song, going to the first. */
function unverifiedFindings({ service }: ShowState): Finding[] {
  return service.items.flatMap((item): Finding[] => {
    if (item.kind !== 'song') return []
    const slideIds = item.sections.flatMap((s) => s.slides).filter((s) => s.unverified).map((s) => s.id)
    const [slideId] = slideIds
    return slideId === undefined ? [] : [{
      id: `unverified_lyrics:${item.id}`, group: 'look', kind: 'unverified_lyrics', title: 'Unverified lyrics', itemId: item.id, slideId, slideIds,
      location: `${item.title} · ${slideIds.length} ${slideIds.length === 1 ? 'slide' : 'slides'} from the assistant`,
    }]
  })
}

/** Until Looks land there is one: every screen carries the layers its layout can take, and a Stream screen those it is set to. */
function routingFindings({ screens, service }: ShowState): Finding[] {
  if (!screens.length) return [{ id: 'no_screens', group: 'look', kind: 'no_screens', title: 'No screens to show this service', location: 'Screens' }]
  const carried = new Set(screens.flatMap((screen) => layersFor(screen)))
  return service.layers.flatMap((layer): Finding[] =>
    layer.content === null || carried.has(layer.kind) ? [] : [{
      id: `layer_unseen:${layer.kind}`, group: 'look', kind: 'layer_unseen', title: `${LAYER_NAMES[layer.kind]} isn't shown on any screen`, location: 'Screens',
    }])
}

/** Every finding, in panel order: Needs a fix, Spelling, Worth a look; each in service order. */
export const findingsOf = (state: ShowState, { media, misspellings, tooLong, missingFonts }: Learned): Finding[] => [
  ...mediaFindings(media),
  ...itemFindings(state, tooLong),
  ...fontFindings(state, missingFonts),
  ...screenFindings(state),
  ...spellingFindings(misspellings),
  ...unverifiedFindings(state),
  ...routingFindings(state),
]
