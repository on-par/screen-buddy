// Designed slides and themes in the show (issue 18, ADR-010): checking what comes in, and the actions. A theme is copied
// onto a slide. A slide on a live screen changes only when the caller says so with `updateScreen`.
import { BUILT_IN_STYLE, parseStyle, STYLE_FIELDS } from '../shared/style'
import {
  blank, designFiles, follows, MAX_ELEMENTS, MAX_THEME_NAME, TEXT_SIZE, themedLook, type Box, type DesignElement, type SlideDesign, type Theme,
} from '../shared/design'
import type { BackgroundSpec } from '../shared/media'
import type { Action, Item, Service, Slide, SongItem, TextItem } from '../shared/model'
import { slideText } from '../shared/slide-draft'
import { followBackground, isFile, isSpec, referencedPaths, sameBackground } from './media/media-show'
import type { Applied, ShowState } from './show'
import { keepsLines, verified } from './songs'

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null
const isText = (value: unknown): value is string => typeof value === 'string'
const isFlag = (value: unknown): boolean => value === undefined || value === true
const inRange = (value: unknown, min: number, max: number): value is number => typeof value === 'number' && value >= min && value <= max
const isColor = (value: unknown): boolean => isText(value) && /^#[0-9a-f]{6}([0-9a-f]{2})?$/i.test(value)

/** On the slide, allowing for rounding. */
const isBox = (value: unknown): value is Box =>
  isRecord(value) && inRange(value['x'], 0, 100) && inRange(value['y'], 0, 100) && inRange(value['width'], 0.1, 100) && inRange(value['height'], 0.1, 100) &&
  value['x'] + value['width'] <= 100.1 && value['y'] + value['height'] <= 100.1

/** A complete style: the lyric style's fields, with the wider range of sizes a design may use. */
const isFullStyle = (value: unknown): boolean =>
  isRecord(value) && STYLE_FIELDS.every((field) => value[field] !== undefined) && inRange(value['size'], TEXT_SIZE.min, TEXT_SIZE.max) &&
  isRecord(value['position']) && value['position']['mode'] !== 'custom' && typeof parseStyle({ ...value, size: BUILT_IN_STYLE.size }) !== 'string'

function isElement(value: unknown): value is DesignElement {
  if (!isRecord(value) || !isText(value['id']) || !isText(value['name']) || !value['name'].trim() || !isBox(value['box'])) return false
  switch (value['kind']) {
    case 'text': return isText(value['text']) && isFlag(value['words']) && isFlag(value['fixed']) && isFullStyle(value['style'])
    case 'picture': return (value['file'] === null || (isFile(value['file']) && value['file'].kind === 'image')) && isFlag(value['fixed']) &&
      (value['fit'] === 'fit' || value['fit'] === 'fill')
    case 'shape': return (value['shape'] === 'box' || value['shape'] === 'ellipse') && isColor(value['color'])
    default: return false
  }
}

export const isElements = (value: unknown): value is DesignElement[] =>
  Array.isArray(value) && value.length > 0 && value.length <= MAX_ELEMENTS && value.every(isElement) &&
  new Set(value.map((e) => e.id)).size === value.length && value.filter((e) => e.kind === 'text' && e.words).length <= 1

export const isDesign = (value: unknown): value is SlideDesign =>
  isRecord(value) && (value['themeId'] === undefined || isText(value['themeId'])) && isElements(value['elements'])

export const isTheme = (value: unknown): value is Theme =>
  isRecord(value) && isText(value['id']) && isText(value['name']) && value['name'].trim() !== '' && isElements(value['elements']) &&
  (value['background'] === undefined || isSpec(value['background']))

export type DesignAction = Extract<Action, { type: 'set_slide_design' | 'apply_theme' | 'add_slide_from_theme' | 'save_theme' | 'delete_theme' }>

const isBackground = (value: unknown): boolean => value === null || isSpec(value)
const isYes = (value: unknown): boolean => value === undefined || typeof value === 'boolean'

/** The fields each action needs; actions arrive over IPC, so none is trusted before it is checked. */
export const DESIGN_SHAPES: Record<DesignAction['type'], (action: Record<string, unknown>) => boolean> = {
  set_slide_design: (a) => isText(a['itemId']) && isText(a['slideId']) && Array.isArray(a['lines']) && a['lines'].every(isText) &&
    (a['design'] === null || isDesign(a['design'])) && isBackground(a['background']) && isYes(a['updateScreen']),
  apply_theme: (a) => isText(a['itemId']) && Array.isArray(a['slideIds']) && a['slideIds'].length > 0 && a['slideIds'].every(isText) &&
    (a['themeId'] === null || isText(a['themeId'])) && isYes(a['updateScreen']),
  add_slide_from_theme: (a) => isText(a['themeId']) && isText(a['words']) && (a['after'] === undefined || isText(a['after'])),
  save_theme: (a) => (a['id'] === undefined || isText(a['id'])) && isText(a['name']) && isElements(a['elements']) &&
    isBackground(a['background']) && isYes(a['updateSlides']),
  delete_theme: (a) => isText(a['id']),
}

const fileOf = (spec: BackgroundSpec | null | undefined) =>
  spec?.media.type === 'media' && spec.media.ref.type === 'file' ? [spec.media.ref] : []

/** Every file the saved themes show: the media scheme serves these too, so a theme can be seen before it is used. */
export const themePaths = (themes: Theme[]): Set<string> =>
  new Set(themes.flatMap((t) => [...designFiles(t.elements), ...fileOf(t.background)]).map((file) => file.path))

/** The files an action would bring in. */
function pathsIn(action: Record<string, unknown>): string[] {
  const elements = action['type'] === 'set_slide_design' && isDesign(action['design']) ? action['design'].elements
    : action['type'] === 'save_theme' && isElements(action['elements']) ? action['elements'] : []
  const spec = action['type'] === 'set_slide_design' || action['type'] === 'save_theme' ? action['background'] : null
  return [...designFiles(elements), ...fileOf(isSpec(spec) ? spec : null)].map((file) => file.path)
}

/** Like `pageMayAct`: a page may only use files the operator picked before, in this service or in a theme. */
export const pageMayDesign = (action: unknown, { service, themes }: Pick<ShowState, 'service' | 'themes'>): boolean =>
  !isRecord(action) || pathsIn(action).every((path) => referencedPaths(service).has(path) || themePaths(themes).has(path))

type Worded = SongItem | TextItem
const hasSlides = (item: Item | undefined): item is Worded => item?.kind === 'song' || item?.kind === 'text'
const slidesOf = (item: Worded): Slide[] => item.sections.flatMap((s) => s.slides)
const fail = (error: string): Applied => ({ ok: false, error })
export const LIVE_SLIDE = 'That slide is on screen. Take another slide first, or choose Update screen.'

/** The slide with this design and background, or the same slide when nothing would change. */
function dressed(slide: Slide, design: SlideDesign | null, background: BackgroundSpec | null, lines = slide.content.lines): Slide {
  const { design: oldDesign, background: oldBackground, ...rest } = slide
  if (lines === slide.content.lines && JSON.stringify(oldDesign ?? null) === JSON.stringify(design) && sameBackground(oldBackground, background ?? undefined)) return slide
  return {
    ...(lines === slide.content.lines ? rest : { ...verified(rest), content: { type: 'text', lines }, edited: true }),
    ...(background && { background }), ...(design && { design }),
  }
}

/** The slide as `theme` makes it (null: plain), keeping its words and what its fields say. */
function themed(slide: Slide, theme: Theme | null, from: Theme | undefined): Slide {
  const look = themedLook(theme, from, slide)
  return dressed(slide, look.design, look.background)
}

const onScreen = (state: ShowState) => (state.onAir ? state.service.layers.find((l) => l.kind === 'slide')?.content : null)

const mapSlides = (service: Service, change: (slide: Slide, item: Worded) => Slide): Service => ({
  ...service,
  items: service.items.map((item) => {
    if (!hasSlides(item)) return item
    const sections = item.sections.map((section) => {
      const slides = section.slides.map((slide) => change(slide, item))
      return slides.some((slide, i) => slide !== section.slides[i]) ? { ...section, slides } : section
    })
    return sections.some((section, i) => section !== item.sections[i]) ? { ...item, sections } : item
  }),
})

/** Changes slides of one item. Refused when that would change what the audience sees and the caller did not say so. */
function changeSlides(state: ShowState, itemId: string, ids: string[], change: (slide: Slide) => Slide, updateScreen: boolean, now: number): Applied {
  const item = state.service.items.find((i) => i.id === itemId)
  if (!hasSlides(item)) return fail('Choose a song or text item.')
  const slides = slidesOf(item)
  if (!ids.every((id) => slides.some((s) => s.id === id))) return fail('No such slide.')
  const live = onScreen(state)
  const changed = new Map(slides.filter((s) => ids.includes(s.id)).flatMap((s) => {
    const next = change(s)
    return next === s ? [] : [[s.id, next] as const]
  }))
  if (!changed.size) return { ok: true, state }
  if (!updateScreen && live?.itemId === itemId && changed.has(live.slideId)) return fail(LIVE_SLIDE)
  const service = mapSlides(state.service, (slide, owner) => (owner === item ? changed.get(slide.id) ?? slide : slide))
  return { ok: true, state: followBackground(state, { ...state, service, changedAt: now }) }
}

/** An id no theme has and no slide remembers, so a slide made from a deleted theme never takes up with a new one. */
function nextThemeId({ themes, service }: ShowState): string {
  const used = [...themes.map((t) => t.id), ...service.items.flatMap((i) => (hasSlides(i) ? slidesOf(i).map((s) => s.design?.themeId ?? '') : []))]
  return `theme-${1 + Math.max(0, ...used.map((id) => Number(/^theme-(\d+)$/.exec(id)?.[1] ?? 0)))}`
}

function saveTheme(state: ShowState, action: Extract<DesignAction, { type: 'save_theme' }>, now: number): Applied {
  const name = action.name.trim()
  if (!name) return fail('Name the theme.')
  if (name.length > MAX_THEME_NAME) return fail(`Use a name of up to ${MAX_THEME_NAME} letters.`)
  const old = state.themes.find((t) => t.id === action.id)
  if (action.id !== undefined && !old) return fail('No such theme.')
  if (state.themes.some((t) => t !== old && t.name.toLowerCase() === name.toLowerCase())) return fail('Another theme has that name.')
  const theme: Theme = {
    id: old?.id ?? nextThemeId(state), name, elements: blank(action.elements), ...(action.background && { background: action.background }),
  }
  const themes = old ? state.themes.map((t) => (t === old ? theme : t)) : [...state.themes, theme]
  const saved = { ...state, themes }
  if (!old || !action.updateSlides) return { ok: true, state: saved }
  const live = onScreen(state)
  const done = { count: 0, left: false }
  const service = mapSlides(state.service, (slide, item) => {
    // A slide changed by hand keeps its own look.
    if (!follows(slide, old)) return slide
    // What the operator put behind it stays, also when the theme now has a background.
    const next = themed(slide, !old.background && slide.background ? { ...theme, background: slide.background } : theme, old)
    if (next === slide) return slide
    if (live?.itemId === item.id && live.slideId === slide.id) {
      done.left = true
      return slide
    }
    done.count++
    return next
  })
  const { count, left } = done
  const text = `Saved ${name} · ${count} ${count === 1 ? 'slide' : 'slides'} updated${left ? '. The one on screen stays as it is.' : ''}`
  const notice = { id: (state.notice?.id ?? 0) + 1, text }
  return { ok: true, state: count ? followBackground(state, { ...saved, service, changedAt: now, notice }) : { ...saved, notice } }
}

/** Applies a design action. `add` is the show's way of putting a new item in the service. */
export function applyDesign(state: ShowState, action: DesignAction, now: number, add: (item: Omit<TextItem, 'id' | 'sections' | 'arrangement'>, slide: Slide, after?: string) => Applied): Applied {
  switch (action.type) {
    case 'set_slide_design':
      // A slide always has words: they name it for the operator and the Stage screens.
      if (!slideText(action.lines).length) return fail('A slide needs at least one line.')
      return changeSlides(state, action.itemId, [action.slideId], (slide) => {
        const lines = keepsLines(slide.content.lines, action.lines) ? slide.content.lines : slideText(action.lines)
        return dressed(slide, action.design, action.background, lines)
      }, action.updateScreen === true, now)
    case 'apply_theme': {
      const theme = action.themeId === null ? null : state.themes.find((t) => t.id === action.themeId)
      if (theme === undefined) return fail('No such theme.')
      return changeSlides(state, action.itemId, action.slideIds,
        (slide) => themed(slide, theme, state.themes.find((t) => t.id === slide.design?.themeId)), action.updateScreen === true, now)
    }
    case 'add_slide_from_theme': {
      const theme = state.themes.find((t) => t.id === action.themeId)
      if (!theme) return fail('No such theme.')
      const lines = slideText(action.words.split('\n'))
      if (!lines.length) return fail('Type the words for this slide.')
      const slide: Slide = themed({ id: '', content: { type: 'text', lines }, edited: false }, theme, undefined)
      return add({ kind: 'text', title: lines[0] ?? theme.name, themeId: 'deep' }, slide, action.after)
    }
    case 'save_theme':
      return saveTheme(state, action, now)
    default:
      if (!state.themes.some((t) => t.id === action.id)) return fail('No such theme.')
      return { ok: true, state: { ...state, themes: state.themes.filter((t) => t.id !== action.id) } }
  }
}
