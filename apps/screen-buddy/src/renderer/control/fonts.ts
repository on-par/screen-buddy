// The fonts on this Mac: listing them, and telling whether a slide's font is here.
import { BUNDLED_FONTS } from '../../shared/style'

// Local Font Access API (Q-U): typed here, narrowly, because the DOM lib does not ship it yet.
interface LocalFontData {
  family: string
}
type LocalFontsWindow = Window & { queryLocalFonts: () => Promise<LocalFontData[]> }
const hasLocalFonts = (w: Window): w is LocalFontsWindow => 'queryLocalFonts' in w && typeof w.queryLocalFonts === 'function'

/** This Mac's font families besides the bundled ones, in alphabetical order. Null when they can't be listed. */
export async function localFonts(): Promise<string[] | null> {
  if (!hasLocalFonts(window)) {
    console.warn('[screen-buddy] list-fonts failed code=unavailable')
    return null
  }
  try {
    const fonts = await window.queryLocalFonts()
    return [...new Set(fonts.map((f) => f.family))].filter((f) => !BUNDLED_FONTS.includes(f)).toSorted((a, b) => a.localeCompare(b))
  } catch (error) {
    console.warn(`[screen-buddy] list-fonts failed code=${error instanceof Error ? error.name : 'unavailable'}`)
    return null
  }
}

/** Is the font on this computer? A missing one measures exactly like whatever stands in for it. */
export function hasFont(family: string, ctx: CanvasRenderingContext2D): boolean {
  if (BUNDLED_FONTS.includes(family)) return true
  const width = (font: string) => {
    ctx.font = `40px ${font}`
    return ctx.measureText('mmmmWWiill@Qg').width
  }
  const name = `"${family.replace(/["'\\]/g, '')}"`
  return ['monospace', 'serif'].some((fallback) => width(`${name}, ${fallback}`) !== width(fallback))
}
