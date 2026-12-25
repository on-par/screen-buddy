// Designed slides and themes (issue 18): text, pictures and shapes placed on a slide. Pure data and functions, used by
// main, the control window and the compositor. Everything is placed in percent of a 16:9 area, so the editor, the
// previews and every output put it in the same place.
import type { BackgroundSpec, FileRef } from './media'
import { BUILT_IN_STYLE, displayLines, type ResolvedStyle } from './style'
import { fitText, type Measure } from './text-fit'

/** Percent of the design area: 0 to 100 across and down. */
export interface Box {
  x: number
  y: number
  width: number
  height: number
}

interface Placed {
  id: string
  /** The field's name ("Speaker"). Content follows its field from one theme to another by this name. */
  name: string
  box: Box
}

export interface TextElement extends Placed {
  kind: 'text'
  /** The one field that shows the slide's own words, the ones Edit text and Stage screens use. */
  words?: true
  /** What it says; empty for the words field. An empty field is never drawn. */
  text: string
  /** Same on every slide: the text belongs to the theme (a church name), not to one slide. */
  fixed?: true
  /** `size` is in percent of the design area's width, `position` places the text inside its box. */
  style: ResolvedStyle
}

export interface PictureElement extends Placed {
  kind: 'picture'
  file: FileRef | null
  fixed?: true
  /** Fill crops the picture to its box; fit shows all of it. */
  fit: 'fit' | 'fill'
}

export interface ShapeElement extends Placed {
  kind: 'shape'
  shape: 'box' | 'ellipse'
  /** '#RRGGBB' or '#RRGGBBAA'. */
  color: string
}

/** Drawn in list order: the last one is in front. */
export type DesignElement = TextElement | PictureElement | ShapeElement

export interface SlideDesign {
  /** The theme it was copied from. The copy is the slide's own: changing the theme never changes the slide by itself. */
  themeId?: string
  elements: DesignElement[]
}

export interface Theme {
  id: string
  name: string
  elements: DesignElement[]
  background?: BackgroundSpec
}

export const MAX_ELEMENTS = 40
export const MAX_THEME_NAME = 60
export const TEXT_SIZE = { min: 1.5, max: 20 }
/** Text and pictures inside this margin are safe on a projector that cuts off the edges. */
export const SAFE_MARGIN = 5

/** The files a design shows. */
export const designFiles = (elements: DesignElement[] = []): FileRef[] =>
  elements.flatMap((e) => (e.kind === 'picture' && e.file ? [e.file] : []))

/** What a text field says on a slide with these words. */
export const textOf = (element: TextElement, words: string[]): string[] =>
  element.words ? words : element.text.split('\n').some((line) => line.trim()) ? element.text.split('\n') : []

/** All the text a design shows, back to front. */
export const drawnText = (elements: DesignElement[], words: string[]): string[] =>
  elements.flatMap((e) => (e.kind === 'text' ? displayLines(textOf(e, words), e.style.caps) : []))

/** Where the 16:9 design area sits on an output: as large as fits, in the middle. The background fills the rest. */
export function designArea(width: number, height: number): Box {
  const across = Math.min(width, (height * 16) / 9)
  const down = (across * 9) / 16
  return { x: (width - across) / 2, y: (height - down) / 2, width: across, height: down }
}

export const boxIn = (area: Box, box: Box): Box => ({
  x: area.x + (box.x / 100) * area.width,
  y: area.y + (box.y / 100) * area.height,
  width: (box.width / 100) * area.width,
  height: (box.height / 100) * area.height,
})

/** The part of a picture to draw (`from`, in its pixels) and where it goes (`to`). */
export function placePicture(size: { width: number; height: number }, box: Box, fit: 'fit' | 'fill'): { from: Box; to: Box } {
  const across = box.width / size.width
  const down = box.height / size.height
  if (fit === 'fit') {
    const scale = Math.min(across, down)
    const [width, height] = [size.width * scale, size.height * scale]
    return { from: { x: 0, y: 0, ...size }, to: { x: box.x + (box.width - width) / 2, y: box.y + (box.height - height) / 2, width, height } }
  }
  const scale = Math.max(across, down)
  const [width, height] = [box.width / scale, box.height / scale]
  return { from: { x: (size.width - width) / 2, y: (size.height - height) / 2, width, height }, to: box }
}

/** A text field fitted to its box on an area this wide: it shrinks to 60% of its size before any words are cut off. */
export function fitField(element: TextElement, words: string[], box: Box, areaWidth: number, measure: Measure) {
  const { style } = element
  return fitText(displayLines(textOf(element, words), style.caps), box, (areaWidth * style.size) / 100, measure, style.lineSpacing)
}

/** The text fields whose words are cut off. The same on every output, because everything scales together. */
export function tooLong(elements: DesignElement[], words: string[], measureWith: (style: ResolvedStyle) => Measure): TextElement[] {
  const area = designArea(1920, 1080)
  return elements.filter((e): e is TextElement =>
    e.kind === 'text' && textOf(e, words).length > 0 && fitField(e, words, boxIn(area, e.box), area.width, measureWith(e.style)).clipped)
}

/** The look without what each slide fills in: what a theme keeps. */
export const blank = (elements: DesignElement[]): DesignElement[] =>
  elements.map((e) => {
    if (e.kind === 'shape' || e.fixed) return e
    return e.kind === 'text' ? { ...e, text: '' } : { ...e, file: null }
  })

/** The theme's elements, filled with what `before` said in the fields of the same name. */
export const filled = (theme: DesignElement[], before: DesignElement[] = []): DesignElement[] =>
  theme.map((e) => {
    const same = before.find((b) => b.kind === e.kind && b.name === e.name)
    if (e.kind === 'text' && !e.fixed && !e.words && same?.kind === 'text' && !same.words) return { ...e, text: same.text }
    if (e.kind === 'picture' && !e.fixed && same?.kind === 'picture') return { ...e, file: same.file }
    return e
  })

/** What a slide wears: its design and its own background. */
export interface Look {
  design?: SlideDesign | undefined
  background?: BackgroundSpec | null | undefined
}

/**
 * The look `theme` gives (null: plain), filled with what the slide's fields said. A background the old theme (`from`)
 * brought leaves with it; one the operator put there stays, unless the new theme has its own.
 */
export function themedLook(theme: Theme | null, from: Theme | undefined, { design, background }: Look): { design: SlideDesign | null; background: BackgroundSpec | null } {
  const own = from?.background && JSON.stringify(from.background) === JSON.stringify(background) ? null : background ?? null
  return { design: theme && { themeId: theme.id, elements: filled(theme.elements, design?.elements) }, background: theme?.background ?? own }
}

/** Do two designs look the same, whatever they are filled with? A slide changed by hand no longer matches its theme. */
export const sameLook = (a: DesignElement[], b: DesignElement[]): boolean => JSON.stringify(blank(a)) === JSON.stringify(blank(b))

/** Is the slide still exactly as this theme made it? A theme without a background leaves the slide's own alone. */
export const follows = ({ design, background }: Look, theme: Theme): boolean =>
  design?.themeId === theme.id && sameLook(design.elements, theme.elements) &&
  (!theme.background || JSON.stringify(theme.background) === JSON.stringify(background))

const text = (id: string, name: string, box: Box, style: Partial<ResolvedStyle>): TextElement =>
  ({ id, kind: 'text', name, box, text: '', style: { ...BUILT_IN_STYLE, ...style } })

/** The themes a new Mac starts with. They can be changed or deleted like any other. */
export const STARTER_THEMES: Theme[] = [
  {
    id: 'theme-1',
    name: 'Sermon title',
    elements: [
      { id: 'picture', kind: 'picture', name: 'Picture', box: { x: 55, y: 0, width: 45, height: 100 }, file: null, fit: 'fill' },
      { id: 'line', kind: 'shape', name: 'Line', shape: 'box', box: { x: 6, y: 24, width: 10, height: 1 }, color: '#F5B841' },
      { ...text('title', 'Title', { x: 6, y: 28, width: 45, height: 36 }, { size: 6, align: 'left', position: { mode: 'top' }, lineSpacing: 1.12 }), words: true },
      text('speaker', 'Speaker', { x: 6, y: 67, width: 45, height: 9 }, { size: 2.4, align: 'left', position: { mode: 'top' }, color: '#D5D8E2' }),
    ],
    background: { media: { type: 'color', value: '#14161D' }, dim: 0 },
  },
  {
    id: 'theme-2',
    name: 'Scripture',
    elements: [
      { id: 'panel', kind: 'shape', name: 'Panel', shape: 'box', box: { x: 6, y: 10, width: 88, height: 80 }, color: '#000000A6' },
      { id: 'line', kind: 'shape', name: 'Line', shape: 'box', box: { x: 6, y: 10, width: 0.8, height: 80 }, color: '#F5B841' },
      { ...text('verse', 'Verse', { x: 11, y: 15, width: 78, height: 70 }, { size: 4.2, align: 'left', lineSpacing: 1.35, font: { family: 'Inter', bold: false } }), words: true },
    ],
  },
  {
    id: 'theme-3',
    name: 'Announcement',
    elements: [
      { id: 'picture', kind: 'picture', name: 'Picture', box: { x: 0, y: 0, width: 100, height: 62 }, file: null, fit: 'fill' },
      { id: 'band', kind: 'shape', name: 'Band', shape: 'box', box: { x: 0, y: 62, width: 100, height: 38 }, color: '#F5B841' },
      { ...text('headline', 'Headline', { x: 6, y: 66, width: 88, height: 15 }, { size: 5.4, color: '#14161D', align: 'left', shadow: 'off' }), words: true },
      text('details', 'Details', { x: 6, y: 82, width: 88, height: 11 }, { size: 2.6, color: '#14161D', align: 'left', shadow: 'off', font: { family: 'Inter', bold: false } }),
    ],
    background: { media: { type: 'color', value: '#14161D' }, dim: 0 },
  },
]

/** A theme as its picture in the list: each empty field shows its name, each empty picture a gray box. */
export const sampleOf = (elements: DesignElement[]): DesignElement[] =>
  elements.map((e) => {
    if (e.kind === 'text' && !e.words && !e.text) return { ...e, text: e.name }
    if (e.kind === 'picture' && !e.file) return { id: e.id, kind: 'shape', name: e.name, shape: 'box', box: e.box, color: '#6B7080' }
    return e
  })

export const wordsField = (elements: DesignElement[]): TextElement | undefined =>
  elements.find((e): e is TextElement => e.kind === 'text' && e.words === true)
