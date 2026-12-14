import { describe, expect, it } from 'vitest'
import {
  BUILT_IN_STYLE,
  BUNDLED_FONTS,
  STYLE_FIELDS,
  cssFont,
  displayLines,
  fontLoadKey,
  mergeStyle,
  outlinePx,
  ownFields,
  parseStyle,
  placeBlock,
  resolveStyle,
  shadowOf,
  withoutFields,
  type LyricStyle,
  type Position,
} from './style'
import { slideTextBox } from './text-fit'

describe('style precedence', () => {
  it('uses the built-in style when no level sets anything', () => {
    expect(resolveStyle(undefined, {}, undefined)).toEqual({
      font: { family: 'Inter', bold: true },
      size: 4.6,
      color: '#FFFFFF',
      align: 'center',
      position: { mode: 'middle' },
      lineSpacing: 1.28,
      shadow: 'soft',
      outline: { width: 'off', color: '#0A0B12' },
      caps: false,
    })
    expect(resolveStyle()).toEqual(BUILT_IN_STYLE)
  })

  it('a song that only sets size takes its color from the service (A1 AC 3)', () => {
    const resolved = resolveStyle({ size: 6 }, { color: '#FFE27A', size: 3 }, { color: '#9FF3DF', align: 'left' })
    expect(resolved.size).toBe(6)
    expect(resolved.color).toBe('#FFE27A')
    expect(resolved.align).toBe('left')
    expect(resolved.shadow).toBe('soft')
  })

  it('resolves every field from the nearest level that sets it: song, service, all songs, built-in (A1 AC 3)', () => {
    const song: LyricStyle = { font: { family: 'Geist Mono', bold: false }, caps: true }
    const service: LyricStyle = { size: 5, lineSpacing: 1.5, outline: { width: 'thin', color: '#FFFFFF' }, caps: false }
    const app: LyricStyle = { position: { mode: 'lower' }, shadow: 'strong', align: 'right', size: 8 }
    expect(resolveStyle(song, service, app)).toEqual({
      font: { family: 'Geist Mono', bold: false },
      size: 5,
      color: '#FFFFFF',
      align: 'right',
      position: { mode: 'lower' },
      lineSpacing: 1.5,
      shadow: 'strong',
      outline: { width: 'thin', color: '#FFFFFF' },
      caps: true,
    })
  })

  it('a false caps on the song still wins over true further up (A1 AC 13)', () => {
    expect(resolveStyle({ caps: false }, { caps: true }).caps).toBe(false)
  })
})

describe('parsing a style at the schema edge', () => {
  const full: LyricStyle = {
    font: { family: 'Bricolage Grotesque', bold: false },
    size: 5.5,
    color: '#ffe27aCC',
    align: 'right',
    position: { mode: 'custom', offset: 70 },
    lineSpacing: 1.4,
    shadow: 'off',
    outline: { width: 'thick', color: '#0A0B12' },
    caps: true,
  }

  it('accepts an empty object', () => {
    expect(parseStyle({})).toEqual({})
  })

  it('accepts every valid field and returns it unchanged', () => {
    expect(parseStyle(full)).toEqual(full)
  })

  it.each<[string, LyricStyle]>([
    ['font', { font: { family: 'Inter', bold: true } }],
    ['size', { size: 4.6 }],
    ['color', { color: '#FFFFFF' }],
    ['align left', { align: 'left' }],
    ['align center', { align: 'center' }],
    ['position top', { position: { mode: 'top' } }],
    ['position middle', { position: { mode: 'middle' } }],
    ['position lower', { position: { mode: 'lower' } }],
    ['lineSpacing', { lineSpacing: 1.28 }],
    ['shadow soft', { shadow: 'soft' }],
    ['shadow strong', { shadow: 'strong' }],
    ['outline off', { outline: { width: 'off', color: '#000000' } }],
    ['outline thin', { outline: { width: 'thin', color: '#000000' } }],
    ['outline medium', { outline: { width: 'medium', color: '#000000' } }],
    ['caps false', { caps: false }],
  ])('accepts %s on its own', (_name, style) => {
    expect(parseStyle(style)).toEqual(style)
  })

  it.each<[string, LyricStyle]>([
    ['size 2.5', { size: 2.5 }],
    ['size 9', { size: 9 }],
    ['lineSpacing 1.0', { lineSpacing: 1 }],
    ['lineSpacing 1.8', { lineSpacing: 1.8 }],
    ['offset 10', { position: { mode: 'custom', offset: 10 } }],
    ['offset 90', { position: { mode: 'custom', offset: 90 } }],
    ['family of 200 characters', { font: { family: 'x'.repeat(200), bold: true } }],
  ])('accepts the boundary %s', (_name, style) => {
    expect(parseStyle(style)).toEqual(style)
  })

  it('drops unknown keys, at the top and inside nested fields', () => {
    expect(
      parseStyle({
        size: 5,
        sparkle: true,
        font: { family: 'Inter', bold: true, italic: true },
        position: { mode: 'top', offset: 40 },
        outline: { width: 'thin', color: '#FFFFFF', dash: 2 },
      }),
    ).toEqual({ size: 5, font: { family: 'Inter', bold: true }, position: { mode: 'top' }, outline: { width: 'thin', color: '#FFFFFF' } })
  })

  it.each<[string, unknown, string]>([
    ['null', null, 'style must be an object.'],
    ['a string', 'bold', 'style must be an object.'],
    ['an array', [], 'style must be an object.'],
    ['font not an object', { font: 'Inter' }, 'font must be an object with family and bold.'],
    ['font null', { font: null }, 'font must be an object with family and bold.'],
    ['empty family', { font: { family: '', bold: true } }, 'font.family must be a name of 1 to 200 characters.'],
    ['blank family', { font: { family: '   ', bold: true } }, 'font.family must be a name of 1 to 200 characters.'],
    ['family of 201 characters', { font: { family: 'x'.repeat(201), bold: true } }, 'font.family must be a name of 1 to 200 characters.'],
    ['family not a string', { font: { family: 7, bold: true } }, 'font.family must be a name of 1 to 200 characters.'],
    ['bold not a boolean', { font: { family: 'Inter', bold: 'yes' } }, 'font.bold must be true or false.'],
    ['bold missing', { font: { family: 'Inter' } }, 'font.bold must be true or false.'],
    ['size 2.49', { size: 2.49 }, 'size must be a number from 2.5 to 9.'],
    ['size 9.01', { size: 9.01 }, 'size must be a number from 2.5 to 9.'],
    ['size NaN', { size: Number.NaN }, 'size must be a number from 2.5 to 9.'],
    ['size as text', { size: '5' }, 'size must be a number from 2.5 to 9.'],
    ['color without #', { color: 'FFFFFF' }, 'color must be #RRGGBB or #RRGGBBAA.'],
    ['color of 3 digits', { color: '#FFF' }, 'color must be #RRGGBB or #RRGGBBAA.'],
    ['color of 7 digits', { color: '#FFFFFFF' }, 'color must be #RRGGBB or #RRGGBBAA.'],
    ['color with trailing text', { color: '#FFFFFF red' }, 'color must be #RRGGBB or #RRGGBBAA.'],
    ['color with leading text', { color: 'x#FFFFFF' }, 'color must be #RRGGBB or #RRGGBBAA.'],
    ['color not hex', { color: '#GGGGGG' }, 'color must be #RRGGBB or #RRGGBBAA.'],
    ['color a number', { color: 0xffffff }, 'color must be #RRGGBB or #RRGGBBAA.'],
    ['align justify', { align: 'justify' }, 'align must be left, center or right.'],
    ['align a number', { align: 1 }, 'align must be left, center or right.'],
    ['position a string', { position: 'top' }, 'position.mode must be top, middle, lower or custom.'],
    ['position mode bottom', { position: { mode: 'bottom' } }, 'position.mode must be top, middle, lower or custom.'],
    ['position mode a number', { position: { mode: 1 } }, 'position.mode must be top, middle, lower or custom.'],
    ['offset 9.9', { position: { mode: 'custom', offset: 9.9 } }, 'position.offset must be a number from 10 to 90.'],
    ['offset 90.1', { position: { mode: 'custom', offset: 90.1 } }, 'position.offset must be a number from 10 to 90.'],
    ['offset missing', { position: { mode: 'custom' } }, 'position.offset must be a number from 10 to 90.'],
    ['lineSpacing 0.99', { lineSpacing: 0.99 }, 'lineSpacing must be a number from 1.0 to 1.8.'],
    ['lineSpacing 1.81', { lineSpacing: 1.81 }, 'lineSpacing must be a number from 1.0 to 1.8.'],
    ['lineSpacing as text', { lineSpacing: '1.2' }, 'lineSpacing must be a number from 1.0 to 1.8.'],
    ['shadow hard', { shadow: 'hard' }, 'shadow must be off, soft or strong.'],
    ['shadow a boolean', { shadow: true }, 'shadow must be off, soft or strong.'],
    ['outline a string', { outline: 'thin' }, 'outline must be an object with width and color.'],
    ['outline width huge', { outline: { width: 'huge', color: '#000000' } }, 'outline.width must be off, thin, medium or thick.'],
    ['outline width a number', { outline: { width: 3, color: '#000000' } }, 'outline.width must be off, thin, medium or thick.'],
    ['outline color bad', { outline: { width: 'thin', color: 'black' } }, 'outline.color must be #RRGGBB or #RRGGBBAA.'],
    ['caps as text', { caps: 'true' }, 'caps must be true or false.'],
  ])('rejects %s and names the field', (_name, input, message) => {
    expect(parseStyle(input)).toBe(message)
  })
})

describe('editing a level', () => {
  it('merges an edit into a level, the edit winning per field', () => {
    expect(mergeStyle({ size: 5, color: '#FFFFFF' }, { color: '#FFE27A', caps: true })).toEqual({
      size: 5,
      color: '#FFE27A',
      caps: true,
    })
    expect(mergeStyle(undefined, { align: 'left' })).toEqual({ align: 'left' })
  })

  it('per-control reset removes only that field (A1 AC 5)', () => {
    expect(withoutFields({ size: 5, color: '#FFE27A', caps: true }, ['color'])).toEqual({ size: 5, caps: true })
  })

  it('removing the last fields leaves no own style, so the OWN STYLE badge goes (A1 AC 5)', () => {
    expect(withoutFields({ size: 5, color: '#FFE27A' }, ['size', 'color'])).toBeUndefined()
    expect(withoutFields({ size: 5 }, STYLE_FIELDS)).toBeUndefined()
    expect(withoutFields(undefined, ['size'])).toBeUndefined()
  })

  it('does not change the level it was given', () => {
    const level: LyricStyle = { size: 5, color: '#FFE27A' }
    withoutFields(level, ['size'])
    expect(level).toEqual({ size: 5, color: '#FFE27A' })
  })

  it('lists the fields a level sets, in panel order (A1 AC 2)', () => {
    expect(ownFields({ caps: false, color: '#FFFFFF', font: { family: 'Inter', bold: true } })).toEqual(['font', 'color', 'caps'])
    expect(ownFields({})).toEqual([])
    expect(ownFields(undefined)).toEqual([])
    expect(ownFields(BUILT_IN_STYLE)).toEqual([
      'font',
      'size',
      'color',
      'align',
      'position',
      'lineSpacing',
      'shadow',
      'outline',
      'caps',
    ])
  })
})

describe('ALL CAPS', () => {
  it('shows every line in capitals when on (A1 AC 13)', () => {
    expect(displayLines(['Amazing grace', 'how sweet the sound'], true)).toEqual(['AMAZING GRACE', 'HOW SWEET THE SOUND'])
  })

  it('keeps the typed case when off (A1 AC 13)', () => {
    expect(displayLines(['Amazing grace'], false)).toEqual(['Amazing grace'])
  })
})

/** The block top for a centred block of `blockHeight` in a `width`x`height` output. */
const at = (mode: Position, width: number, height: number, blockHeight: number): number =>
  placeBlock({ align: 'center', position: mode }, slideTextBox(width, height), blockHeight, height).top

describe('placing the text block', () => {
  it.each<[string, Position, number]>([
    ['top', { mode: 'top' }, 54],
    ['middle', { mode: 'middle' }, 440],
    ['lower', { mode: 'lower' }, 826],
    ['custom 30', { mode: 'custom', offset: 30 }, 224],
    ['custom 10 clamped to the top inset', { mode: 'custom', offset: 10 }, 54],
    ['custom 90 clamped to the bottom inset', { mode: 'custom', offset: 90 }, 826],
  ])('at 1920x1080, %s places a 200 px block (A1 AC 6)', (_name, mode, top) => {
    expect(at(mode, 1920, 1080, 200)).toBe(top)
  })

  it.each<[string, Position, number]>([
    ['top', { mode: 'top' }, 36],
    ['middle', { mode: 'middle' }, 310],
    ['lower', { mode: 'lower' }, 584],
    ['custom 25', { mode: 'custom', offset: 25 }, 130],
    ['custom 10 clamped to the top inset', { mode: 'custom', offset: 10 }, 36],
    ['custom 90 clamped to the bottom inset', { mode: 'custom', offset: 90 }, 584],
  ])('at 1280x720, %s places a 100 px block (A1 AC 6)', (_name, mode, top) => {
    expect(at(mode, 1280, 720, 100)).toBe(top)
  })

  it('keeps every mode inside the 5% inset at 1920x1080 and 1280x720 (A1 AC 6)', () => {
    const modes: Position[] = [
      { mode: 'top' },
      { mode: 'middle' },
      { mode: 'lower' },
      ...[10, 30, 50, 70, 90].map((offset): Position => ({ mode: 'custom', offset })),
    ]
    for (const [width, height] of [
      [1920, 1080],
      [1280, 720],
    ] as const) {
      const box = slideTextBox(width, height)
      for (const mode of modes) {
        for (const blockHeight of [50, 300, box.height]) {
          const top = at(mode, width, height, blockHeight)
          expect(top).toBeGreaterThanOrEqual(box.y)
          expect(top + blockHeight).toBeLessThanOrEqual(box.y + box.height)
        }
      }
    }
  })

  it.each<[string, Position]>([
    ['top', { mode: 'top' }],
    ['middle', { mode: 'middle' }],
    ['lower', { mode: 'lower' }],
    ['custom 90', { mode: 'custom', offset: 90 }],
  ])('starts a block taller than the box at the top inset (%s)', (_name, mode) => {
    expect(at(mode, 1920, 1080, 1000)).toBe(54)
  })

  it.each<['left' | 'center' | 'right', number]>([
    ['left', 96],
    ['center', 960],
    ['right', 1824],
  ])('anchors %s aligned lines at x %d at 1920x1080, keeping the safe width', (align, x) => {
    expect(placeBlock({ align, position: { mode: 'middle' } }, slideTextBox(1920, 1080), 100, 1080)).toEqual({
      top: 490,
      x,
      textAlign: align,
    })
  })

  it('anchors at 1280x720 too', () => {
    const box = slideTextBox(1280, 720)
    expect(placeBlock({ align: 'left', position: { mode: 'top' } }, box, 100, 720).x).toBe(64)
    expect(placeBlock({ align: 'center', position: { mode: 'top' } }, box, 100, 720).x).toBe(640)
    expect(placeBlock({ align: 'right', position: { mode: 'top' } }, box, 100, 720).x).toBe(1216)
  })
})

describe('shadow and outline', () => {
  it('soft is today’s look: black 35%, blur 25% of size, no offset', () => {
    expect(shadowOf('soft', 100)).toEqual({ color: 'rgba(0, 0, 0, 0.35)', blur: 25, offsetY: 0 })
  })

  it('strong is black 70%, blur 35% of size, 8% of size down', () => {
    const shadow = shadowOf('strong', 100)
    expect(shadow?.color).toBe('rgba(0, 0, 0, 0.7)')
    expect(shadow?.blur).toBeCloseTo(35, 9)
    expect(shadow?.offsetY).toBeCloseTo(8, 9)
  })

  it('off draws no shadow', () => {
    expect(shadowOf('off', 100)).toBeNull()
  })

  it.each<['off' | 'thin' | 'medium' | 'thick', number]>([
    ['off', 0],
    ['thin', 3],
    ['medium', 6],
    ['thick', 10],
  ])('an outline %s is %d px on 100 px text', (width, px) => {
    expect(outlinePx(width, 100)).toBeCloseTo(px, 9)
  })

  it('outline scales with the font size', () => {
    expect(outlinePx('thick', 50)).toBeCloseTo(5, 9)
  })
})

describe('fonts', () => {
  it('bundles Inter, Bricolage Grotesque and Geist Mono', () => {
    expect(BUNDLED_FONTS).toEqual(['Inter', 'Bricolage Grotesque', 'Geist Mono'])
  })

  it('maps bundled fonts to their variable families, bold at 700', () => {
    expect(cssFont({ family: 'Inter', bold: true }, 48)).toBe('700 48px "Inter Variable", "Inter Variable", sans-serif')
    expect(cssFont({ family: 'Bricolage Grotesque', bold: false }, 30.5)).toBe(
      '400 30.5px "Bricolage Grotesque Variable", "Inter Variable", sans-serif',
    )
    expect(cssFont({ family: 'Geist Mono', bold: true }, 20)).toBe('700 20px "Geist Mono Variable", "Inter Variable", sans-serif')
  })

  it('quotes a Mac font as is, falling back to Inter (A1 AC 8)', () => {
    expect(cssFont({ family: 'Avenir Next', bold: false }, 60)).toBe('400 60px "Avenir Next", "Inter Variable", sans-serif')
  })

  it('strips quotes and backslashes so a family cannot break out of its quotes', () => {
    expect(cssFont({ family: `Bad"Font'\\`, bold: true }, 10)).toBe('700 10px "BadFont", "Inter Variable", sans-serif')
    expect(cssFont({ family: ` "Odd" `, bold: true }, 10)).toBe('700 10px "Odd", "Inter Variable", sans-serif')
  })

  it('uses Inter when nothing is left of the family', () => {
    expect(cssFont({ family: `""`, bold: false }, 10)).toBe('400 10px "Inter Variable", "Inter Variable", sans-serif')
  })

  it('gives the key the output loads before its first draw (Q-U)', () => {
    expect(fontLoadKey({ family: 'Inter', bold: true })).toBe('bold 48px "Inter Variable"')
    expect(fontLoadKey({ family: 'Avenir Next', bold: false })).toBe('normal 48px "Avenir Next"')
    expect(fontLoadKey({ family: `A"B`, bold: false })).toBe('normal 48px "AB"')
  })
})
