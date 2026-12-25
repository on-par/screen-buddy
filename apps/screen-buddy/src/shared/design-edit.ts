// The slide designer's draft: moving, resizing, snapping, stacking and undo. Pure, so nothing here can reach a screen.
import { SAFE_MARGIN, type Box, type DesignElement, type TextElement } from './design'
import type { BackgroundSpec } from './media'
import { BUILT_IN_STYLE, type ResolvedStyle } from './style'

export interface DesignDraft {
  elements: DesignElement[]
  /** The slide's own words. */
  words: string
  background: BackgroundSpec | null
  themeId?: string
}

export const SMALLEST = 1
/** How close, in percent, an edge must be to a line before it snaps to it. */
const SNAP = 1.2

export type Handle = 'n' | 's' | 'e' | 'w' | 'ne' | 'nw' | 'se' | 'sw'
export const HANDLES: Handle[] = ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w']

/** Lines to draw while something snaps to them, in percent. */
export interface Guides {
  x: number[]
  y: number[]
}

const clamp = (value: number, min: number, max: number): number => Math.min(Math.max(value, min), max)
const tidy = (value: number): number => Math.round(value * 100) / 100
const tidyBox = ({ x, y, width, height }: Box): Box => ({ x: tidy(x), y: tidy(y), width: tidy(width), height: tidy(height) })

/** What a box can line up with: the slide's edges, middle and safe margins, and the other elements' edges and middles. */
export function linesOf(others: Box[]): Guides {
  const own = [0, SAFE_MARGIN, 50, 100 - SAFE_MARGIN, 100]
  return {
    x: [...own, ...others.flatMap((b) => [b.x, b.x + b.width / 2, b.x + b.width])],
    y: [...own, ...others.flatMap((b) => [b.y, b.y + b.height / 2, b.y + b.height])],
  }
}

/** The nearest line to any of `edges`, as how far to move and the line itself. */
function nearest(edges: number[], lines: number[]): { by: number; line: number } | null {
  let best: { by: number; line: number } | null = null
  for (const edge of edges) {
    for (const line of lines) {
      const by = line - edge
      if (Math.abs(by) <= SNAP && (!best || Math.abs(by) < Math.abs(best.by))) best = { by, line }
    }
  }
  return best
}

/** Moves a box, snapped to `lines` and kept on the slide. */
export function moveBox(box: Box, dx: number, dy: number, lines: Guides = { x: [], y: [] }): { box: Box; guides: Guides } {
  const x = clamp(box.x + dx, 0, 100 - box.width)
  const y = clamp(box.y + dy, 0, 100 - box.height)
  const h = nearest([x, x + box.width / 2, x + box.width], lines.x)
  const v = nearest([y, y + box.height / 2, y + box.height], lines.y)
  const moved = { ...box, x: clamp(x + (h?.by ?? 0), 0, 100 - box.width), y: clamp(y + (v?.by ?? 0), 0, 100 - box.height) }
  return { box: tidyBox(moved), guides: { x: h ? [h.line] : [], y: v ? [v.line] : [] } }
}

/** Drags one side or corner; the opposite one stays where it is. */
export function resizeBox(box: Box, handle: Handle, dx: number, dy: number, lines: Guides = { x: [], y: [] }): { box: Box; guides: Guides } {
  const guides: Guides = { x: [], y: [] }
  const drag = (edge: number, min: number, max: number, axis: 'x' | 'y'): number => {
    const snap = nearest([edge], lines[axis])
    if (snap && snap.line >= min && snap.line <= max) {
      guides[axis].push(snap.line)
      return snap.line
    }
    return clamp(edge, min, max)
  }
  let { x: left, y: top } = box
  let right = left + box.width
  let bottom = top + box.height
  if (handle.includes('w')) left = drag(left + dx, 0, right - SMALLEST, 'x')
  if (handle.includes('e')) right = drag(right + dx, left + SMALLEST, 100, 'x')
  if (handle.includes('n')) top = drag(top + dy, 0, bottom - SMALLEST, 'y')
  if (handle.includes('s')) bottom = drag(bottom + dy, top + SMALLEST, 100, 'y')
  return { box: tidyBox({ x: left, y: top, width: right - left, height: bottom - top }), guides }
}

export const change = (elements: DesignElement[], id: string, edit: (element: DesignElement) => DesignElement): DesignElement[] =>
  elements.map((e) => (e.id === id ? edit(e) : e))

/** Moves an element one step to the front (1) or the back (-1). */
export function restack(elements: DesignElement[], id: string, step: 1 | -1): DesignElement[] {
  const at = elements.findIndex((e) => e.id === id)
  const [one, other] = [elements[at], elements[at + step]]
  if (!one || !other) return elements
  return elements.map((e) => (e === one ? other : e === other ? one : e))
}

const freeId = (elements: DesignElement[]): string => {
  let n = elements.length + 1
  while (elements.some((e) => e.id === `element-${n}`)) n++
  return `element-${n}`
}

/** A name no other element has: "Text", "Text 2". Fields are matched by name, so two must not share one. */
export function freeName(elements: DesignElement[], wanted: string, except?: string): string {
  const taken = new Set(elements.filter((e) => e.id !== except).map((e) => e.name.toLowerCase()))
  let name = wanted
  for (let n = 2; taken.has(name.toLowerCase()); n++) name = `${wanted} ${n}`
  return name
}

/** The words as the lyric style already shows them: where designing a plain slide starts. */
export const plainDesign = (style: ResolvedStyle): DesignElement[] => [{
  id: 'words', kind: 'text', name: 'Words', words: true, text: '', box: { x: SAFE_MARGIN, y: SAFE_MARGIN, width: 100 - 2 * SAFE_MARGIN, height: 100 - 2 * SAFE_MARGIN },
  style: { ...style, position: style.position.mode === 'custom' ? { mode: 'middle' } : style.position },
}]

export type NewElement = 'text' | 'picture' | 'box' | 'ellipse'

/** Adds an element in the middle, in front of the others. The first text field shows the slide's words. */
export function addElement(elements: DesignElement[], kind: NewElement): { elements: DesignElement[]; id: string } {
  const id = freeId(elements)
  let made: DesignElement
  if (kind === 'text') {
    const words = !elements.some((e) => e.kind === 'text' && e.words)
    made = {
      id, kind, name: freeName(elements, words ? 'Words' : 'Text'), box: { x: 15, y: 40, width: 70, height: 20 }, text: '',
      ...(words && { words: true as const }), style: { ...BUILT_IN_STYLE, size: words ? BUILT_IN_STYLE.size : 3 },
    }
  } else if (kind === 'picture') {
    made = { id, kind, name: freeName(elements, 'Picture'), box: { x: 30, y: 25, width: 40, height: 50 }, file: null, fit: 'fill' }
  } else {
    made = { id, kind: 'shape', shape: kind, name: freeName(elements, kind === 'box' ? 'Box' : 'Circle'), box: { x: 37.5, y: 28, width: 25, height: 44 }, color: '#F5B841' }
  }
  return { elements: [...elements, made], id }
}

/** A copy a little lower and to the right. A copy of the words field is a field of its own: only one shows the words. */
export function copyElement(elements: DesignElement[], id: string): { elements: DesignElement[]; id: string } {
  const source = elements.find((e) => e.id === id)
  if (!source) return { elements, id }
  const placed = { id: freeId(elements), name: freeName(elements, source.name), box: moveBox(source.box, 3, 3).box }
  if (source.kind !== 'text') return { elements: [...elements, { ...source, ...placed }], id: placed.id }
  const { words: _words, ...rest } = source
  return { elements: [...elements, { ...rest, ...placed } satisfies TextElement], id: placed.id }
}

export interface History<T> {
  past: T[]
  present: T
  future: T[]
  /** What the last change was to; more of the same (a slider, typing) is one step to undo. */
  tag: string | null
}

export const historyOf = <T>(present: T): History<T> => ({ past: [], present, future: [], tag: null })

export const record = <T>({ past, present, tag: last }: History<T>, next: T, tag: string | null = null): History<T> => ({
  past: tag !== null && tag === last ? past : [...past.slice(-99), present], present: next, future: [], tag,
})

export function undo<T>(history: History<T>): History<T> {
  const present = history.past.at(-1)
  return present === undefined ? history : { past: history.past.slice(0, -1), present, future: [history.present, ...history.future], tag: null }
}

export function redo<T>(history: History<T>): History<T> {
  const [present, ...future] = history.future
  return present === undefined ? history : { past: [...history.past, history.present], present, future, tag: null }
}
