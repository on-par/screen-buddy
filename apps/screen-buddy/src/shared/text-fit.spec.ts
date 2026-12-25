import { describe, expect, it } from 'vitest'
import { fitText, slideTextBox, wrap, type Measure } from './text-fit'

/** Every character is half as wide as the font size. */
const measure: Measure = (text, size) => text.length * size * 0.5

describe('slide text fitting', () => {
  it('keeps the theme size when the text fits', () => {
    expect(fitText(['Was blind', 'but now I see'], { width: 1000, height: 1000 }, 100, measure)).toEqual({
      size: 100,
      lineHeight: 1.28,
      lines: ['Was blind', 'but now I see'],
      clipped: false,
    })
  })

  it('wraps a long line at spaces before shrinking', () => {
    const fitted = fitText(['aaaa bbbb cccc'], { width: 500, height: 1000 }, 100, measure)
    expect(fitted).toMatchObject({ size: 100, lines: ['aaaa bbbb', 'cccc'], clipped: false })
  })

  it('shrinks until the lines fit the height', () => {
    // Four lines at 100 px need 512 px; at 90 px they need 460.8.
    const fitted = fitText(['a', 'b', 'c', 'd'], { width: 1000, height: 470 }, 100, measure)
    expect(fitted).toMatchObject({ size: 90, clipped: false })
  })

  it('shrinks until a line fits the width', () => {
    const fitted = fitText(['abcdefghij'], { width: 400, height: 1000 }, 100, measure)
    expect(fitted).toMatchObject({ size: 80, lines: ['abcdefghij'], clipped: false })
  })

  it('stops at 60% of the theme size and clips below it', () => {
    const fitted = fitText(['a', 'b', 'c', 'd', 'e', 'f'], { width: 1000, height: 100 }, 100, measure)
    expect(fitted).toEqual({ size: 60, lineHeight: 1.28, lines: ['a', 'b', 'c', 'd', 'e', 'f'], clipped: true })
  })

  it('fits exactly at the floor', () => {
    const fitted = fitText(['a', 'b'], { width: 1000, height: 2 * 60 * 1.28 }, 100, measure)
    expect(fitted).toMatchObject({ size: 60, clipped: false })
  })

  it('keeps words together when they fill the width exactly', () => {
    expect(wrap('aaaa bbbb', 100, 450, measure)).toEqual(['aaaa bbbb'])
    expect(wrap('aaaa bbbb', 100, 449, measure)).toEqual(['aaaa', 'bbbb'])
  })

  it('clips a word that is too wide even at the floor, though the other lines fit', () => {
    const fitted = fitText(['tiny', 'enormousword'], { width: 300, height: 1000 }, 100, measure)
    expect(fitted).toEqual({ size: 60, lineHeight: 1.28, lines: ['tiny', 'enormousword'], clipped: true })
  })

  it('keeps a word wider than the box whole', () => {
    expect(wrap('tiny enormousword tiny', 10, 60, measure)).toEqual(['tiny', 'enormousword', 'tiny'])
  })

  it('uses a 5% safe area and a theme size of 4.6% of the output width', () => {
    expect(slideTextBox(1920, 1080)).toEqual({ x: 96, y: 54, width: 1728, height: 972, size: 88.32 })
    expect(slideTextBox(1000, 1000, { top: 0.6, height: 0.3 })).toMatchObject({ x: 50, y: 600, width: 900, height: 300 })
  })
})
