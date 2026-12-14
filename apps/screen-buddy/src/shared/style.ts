/** Lyric style (addendum A1, shape per Q-V): fields, inheritance, the schema edge and drawing numbers. */

export type Align = 'left' | 'center' | 'right'
export type Position = { mode: 'top' | 'middle' | 'lower' } | { mode: 'custom'; offset: number /* % of output height, centre of the block */ }
export type Shadow = 'off' | 'soft' | 'strong'
export type OutlineWidth = 'off' | 'thin' | 'medium' | 'thick'

/** One level of style (item, service or app). Every field is optional: a missing field inherits. */
export interface LyricStyle {
  font?: { family: string; bold: boolean }
  /** % of output width, 2.5..9. */
  size?: number
  /** '#RRGGBB' or '#RRGGBBAA'. */
  color?: string
  align?: Align
  position?: Position
  /** Line height multiplier, 1.0..1.8. */
  lineSpacing?: number
  shadow?: Shadow
  outline?: { width: OutlineWidth; color: string }
  /** Display only: the stored text keeps its case. */
  caps?: boolean
}

export type StyleField = keyof LyricStyle
export const STYLE_FIELDS: StyleField[] = ['font', 'size', 'color', 'align', 'position', 'lineSpacing', 'shadow', 'outline', 'caps']
export type ResolvedStyle = Required<LyricStyle>

/** Built-in: Inter bold, 4.6, #FFFFFF, center, middle, 1.28, soft, outline off #0A0B12, caps false. */
export const BUILT_IN_STYLE: ResolvedStyle = {
  font: { family: 'Inter', bold: true },
  size: 4.6,
  color: '#FFFFFF',
  align: 'center',
  position: { mode: 'middle' },
  lineSpacing: 1.28,
  shadow: 'soft',
  outline: { width: 'off', color: '#0A0B12' },
  caps: false,
}

/** Nearest level first: resolveStyle(item.style, service.style, appStyle). Per field. */
export function resolveStyle(...levels: (LyricStyle | undefined)[]): ResolvedStyle {
  const first = <T>(get: (level: LyricStyle) => T | undefined): T | undefined => {
    for (const level of levels) {
      const value = level === undefined ? undefined : get(level)
      if (value !== undefined) return value
    }
    return undefined
  }
  return {
    font: first((l) => l.font) ?? BUILT_IN_STYLE.font,
    size: first((l) => l.size) ?? BUILT_IN_STYLE.size,
    color: first((l) => l.color) ?? BUILT_IN_STYLE.color,
    align: first((l) => l.align) ?? BUILT_IN_STYLE.align,
    position: first((l) => l.position) ?? BUILT_IN_STYLE.position,
    lineSpacing: first((l) => l.lineSpacing) ?? BUILT_IN_STYLE.lineSpacing,
    shadow: first((l) => l.shadow) ?? BUILT_IN_STYLE.shadow,
    outline: first((l) => l.outline) ?? BUILT_IN_STYLE.outline,
    caps: first((l) => l.caps) ?? BUILT_IN_STYLE.caps,
  }
}

const COLOR = /^#[0-9a-fA-F]{6}([0-9a-fA-F]{2})?$/
const ALIGNS: readonly Align[] = ['left', 'center', 'right']
const MODES = ['top', 'middle', 'lower'] as const
const SHADOWS: readonly Shadow[] = ['off', 'soft', 'strong']
const OUTLINES: readonly OutlineWidth[] = ['off', 'thin', 'medium', 'thick']

const oneOf = <T extends string>(options: readonly T[], value: unknown): value is T =>
  options.some((option) => option === value)

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)
const inRange = (value: unknown, min: number, max: number): value is number =>
  typeof value === 'number' && value >= min && value <= max
const isColor = (value: unknown): value is string => typeof value === 'string' && COLOR.test(value)

/**
 * The schema edge: validates untrusted input (IPC/API). Returns the cleaned style (known keys only) or an
 * error sentence naming the field. An empty object is valid.
 */
export function parseStyle(input: unknown): LyricStyle | string {
  if (!isObject(input)) return 'style must be an object.'
  const out: LyricStyle = {}
  const { font, size, color, align, position, lineSpacing, shadow, outline, caps } = input
  if (font !== undefined) {
    if (!isObject(font)) return 'font must be an object with family and bold.'
    const { family, bold } = font
    if (typeof family !== 'string' || family.trim() === '' || family.length > 200) {
      return 'font.family must be a name of 1 to 200 characters.'
    }
    if (typeof bold !== 'boolean') return 'font.bold must be true or false.'
    out.font = { family, bold }
  }
  if (size !== undefined) {
    if (!inRange(size, 2.5, 9)) return 'size must be a number from 2.5 to 9.'
    out.size = size
  }
  if (color !== undefined) {
    if (!isColor(color)) return 'color must be #RRGGBB or #RRGGBBAA.'
    out.color = color
  }
  if (align !== undefined) {
    if (!oneOf(ALIGNS, align)) return 'align must be left, center or right.'
    out.align = align
  }
  if (position !== undefined) {
    const { mode, offset } = isObject(position) ? position : {}
    if (mode === 'custom') {
      if (!inRange(offset, 10, 90)) return 'position.offset must be a number from 10 to 90.'
      out.position = { mode, offset }
    } else if (oneOf(MODES, mode)) {
      out.position = { mode }
    } else {
      return 'position.mode must be top, middle, lower or custom.'
    }
  }
  if (lineSpacing !== undefined) {
    if (!inRange(lineSpacing, 1, 1.8)) return 'lineSpacing must be a number from 1.0 to 1.8.'
    out.lineSpacing = lineSpacing
  }
  if (shadow !== undefined) {
    if (!oneOf(SHADOWS, shadow)) return 'shadow must be off, soft or strong.'
    out.shadow = shadow
  }
  if (outline !== undefined) {
    if (!isObject(outline)) return 'outline must be an object with width and color.'
    const { width, color: stroke } = outline
    if (!oneOf(OUTLINES, width)) return 'outline.width must be off, thin, medium or thick.'
    if (!isColor(stroke)) return 'outline.color must be #RRGGBB or #RRGGBBAA.'
    out.outline = { width, color: stroke }
  }
  if (caps !== undefined) {
    if (typeof caps !== 'boolean') return 'caps must be true or false.'
    out.caps = caps
  }
  return out
}

/** Merge an edit into a level (edit wins per field). */
export function mergeStyle(base: LyricStyle | undefined, edit: LyricStyle): LyricStyle {
  return { ...base, ...edit }
}

/** Removes fields from a level; undefined when nothing is left. */
export function withoutFields(style: LyricStyle | undefined, fields: StyleField[]): LyricStyle | undefined {
  const rest: LyricStyle = { ...style }
  for (const field of fields) delete rest[field]
  return ownFields(rest).length > 0 ? rest : undefined
}

/** Fields a level sets (for the OWN STYLE badge and the lilac dots), in STYLE_FIELDS order. */
export function ownFields(style: LyricStyle | undefined): StyleField[] {
  return STYLE_FIELDS.filter((field) => style?.[field] !== undefined)
}

/** Bundled fonts (Q-U): 'Inter', 'Bricolage Grotesque', 'Geist Mono'. */
export const BUNDLED_FONTS: string[] = ['Inter', 'Bricolage Grotesque', 'Geist Mono']

const FALLBACK_FAMILY = 'Inter Variable'

/** The CSS family to draw with, unquoted: bundled names map to their fontsource families, quotes and backslashes are stripped. */
function drawFamily(family: string): string {
  if (BUNDLED_FONTS.includes(family)) return `${family} Variable`
  const safe = family.replace(/["'\\]/g, '').trim()
  return safe === '' ? FALLBACK_FAMILY : safe
}

/** CSS font for canvas: weight, px size, the quoted family, then the 'Inter Variable', sans-serif fallback. */
export function cssFont(font: ResolvedStyle['font'], px: number): string {
  return `${font.bold ? 700 : 400} ${px}px "${drawFamily(font.family)}", "${FALLBACK_FAMILY}", sans-serif`
}

/** The string the output passes to document.fonts.load before drawing, e.g. 'bold 48px "Inter Variable"'. */
export function fontLoadKey(font: ResolvedStyle['font']): string {
  return `${font.bold ? 'bold' : 'normal'} 48px "${drawFamily(font.family)}"`
}

/** Display-only caps. */
export function displayLines(lines: string[], caps: boolean): string[] {
  return caps ? lines.map((line) => line.toUpperCase()) : lines
}

/**
 * Where the fitted block goes inside `box` (the 5% inset). top: block top on box top; middle: centred;
 * lower: block bottom on box bottom; custom: centre at offset% of outputHeight. Every mode is clamped so the
 * block stays inside the box; a block taller than the box starts at box.y.
 */
export function placeBlock(
  style: Pick<ResolvedStyle, 'align' | 'position'>,
  box: { x: number; y: number; width: number; height: number },
  blockHeight: number,
  outputHeight: number,
): { top: number; x: number; textAlign: Align } {
  const { position, align } = style
  const wanted =
    position.mode === 'custom'
      ? (position.offset / 100) * outputHeight - blockHeight / 2
      : position.mode === 'top'
        ? box.y
        : position.mode === 'middle'
          ? box.y + (box.height - blockHeight) / 2
          : box.y + box.height - blockHeight
  const top = Math.max(box.y, Math.min(wanted, box.y + box.height - blockHeight))
  const x = align === 'left' ? box.x : align === 'right' ? box.x + box.width : box.x + box.width / 2
  return { top, x, textAlign: align }
}

/** Shadow per A1: soft = black 35%, blur 25% of size, no offset; strong = black 70%, blur 35%, offsetY 8% of size; off = null. */
export function shadowOf(shadow: Shadow, size: number): { color: string; blur: number; offsetY: number } | null {
  if (shadow === 'soft') return { color: 'rgba(0, 0, 0, 0.35)', blur: size * 0.25, offsetY: 0 }
  if (shadow === 'strong') return { color: 'rgba(0, 0, 0, 0.7)', blur: size * 0.35, offsetY: size * 0.08 }
  return null
}

const OUTLINE_SHARE: Record<OutlineWidth, number> = { off: 0, thin: 0.03, medium: 0.06, thick: 0.1 }

/** Outline stroke width in px: thin 3%, medium 6%, thick 10% of the font size; off = 0. The renderer strokes at 2x behind the fill. */
export function outlinePx(width: OutlineWidth, size: number): number {
  return size * OUTLINE_SHARE[width]
}
