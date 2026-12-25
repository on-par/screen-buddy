/** Width of `text` drawn at `size` px. The renderer passes a canvas measure; tests pass a simple one. */
export type Measure = (text: string, size: number) => number

export interface FittedText {
  size: number
  lineHeight: number
  lines: string[]
  /** Still too big at the floor size: the text is clipped (the "Text too long" badge comes later). */
  clipped: boolean
}

/** Breaks one line into lines no wider than `width`, at spaces. A single word wider than `width` stays whole. */
export function wrap(line: string, size: number, width: number, measure: Measure): string[] {
  const out: string[] = []
  let current = ''
  for (const word of line.split(' ')) {
    const candidate = current ? `${current} ${word}` : word
    if (current && measure(candidate, size) > width) {
      out.push(current)
      current = word
    } else {
      current = candidate
    }
  }
  return [...out, current]
}

const STEPS = 20

/**
 * Fits slide text into the safe area (spec 5): starts at the theme size and shrinks, wrapping at spaces,
 * down to a floor of 60% of the theme size (`smallest`, for text that may go smaller). Below the floor it stays at the floor and is clipped.
 */
export function fitText(
  lines: string[],
  box: { width: number; height: number },
  themeSize: number,
  measure: Measure,
  lineHeight = 1.28,
  smallest = 0.6,
): FittedText {
  const floor = themeSize * smallest
  for (let step = 0; step <= STEPS; step++) {
    const size = themeSize - ((themeSize - floor) * step) / STEPS
    const wrapped = lines.flatMap((line) => wrap(line, size, box.width, measure))
    const fits =
      wrapped.length * size * lineHeight <= box.height && wrapped.every((l) => measure(l, size) <= box.width)
    if (fits) return { size, lineHeight, lines: wrapped, clipped: false }
  }
  return { size: floor, lineHeight, lines: lines.flatMap((line) => wrap(line, floor, box.width, measure)), clipped: true }
}

/** Spec 5 and 6.2: text keeps a 5% inset on every side and starts at 4.6% of the output width. */
export function slideTextBox(width: number, height: number, band = { top: 0.05, height: 0.9 }): { x: number; y: number; width: number; height: number; size: number } {
  return { x: width * 0.05, y: height * band.top, width: width * 0.9, height: height * band.height, size: width * 0.046 }
}
