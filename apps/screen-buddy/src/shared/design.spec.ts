import { describe, expect, it } from 'vitest'
import {
  blank, boxIn, designArea, designFiles, drawnText, filled, fitField, follows, placePicture, sampleOf, sameLook, STARTER_THEMES, textOf, themedLook, tooLong, wordsField,
  type DesignElement, type PictureElement, type SlideDesign, type TextElement, type Theme,
} from './design'
import type { FileRef } from './media'
import { BUILT_IN_STYLE } from './style'

const measure = (text: string, size: number) => text.length * size * 0.5
const photo: FileRef = { type: 'file', path: '/m/photo.png', kind: 'image', name: 'photo.png' }
const text = (name: string, rest: Partial<TextElement> = {}): TextElement =>
  ({ id: name, kind: 'text', name, text: '', box: { x: 10, y: 10, width: 80, height: 20 }, style: BUILT_IN_STYLE, ...rest })
const picture = (rest: Partial<PictureElement> = {}): PictureElement =>
  ({ id: 'p', kind: 'picture', name: 'Picture', file: null, fit: 'fill', box: { x: 0, y: 0, width: 50, height: 100 }, ...rest })
const line: DesignElement = { id: 'l', kind: 'shape', name: 'Line', shape: 'box', box: { x: 0, y: 0, width: 10, height: 1 }, color: '#F5B841' }

describe('placement', () => {
  it('puts the design in the same place on two screen shapes: whole, in the middle', () => {
    expect(designArea(1920, 1080)).toEqual({ x: 0, y: 0, width: 1920, height: 1080 })
    expect(designArea(1024, 768)).toEqual({ x: 0, y: 96, width: 1024, height: 576 })
    expect(designArea(2560, 1080)).toEqual({ x: 320, y: 0, width: 1920, height: 1080 })
    const box = { x: 25, y: 50, width: 50, height: 25 }
    expect(boxIn(designArea(1920, 1080), box)).toEqual({ x: 480, y: 540, width: 960, height: 270 })
    expect(boxIn(designArea(1024, 768), box)).toEqual({ x: 256, y: 384, width: 512, height: 144 })
  })

  it('crops the same part of a picture at both sizes, and shows all of it on Fit', () => {
    const size = { width: 400, height: 400 }
    const big = placePicture(size, { x: 0, y: 0, width: 800, height: 400 }, 'fill')
    const small = placePicture(size, { x: 10, y: 20, width: 200, height: 100 }, 'fill')
    expect(big.from).toEqual({ x: 0, y: 100, width: 400, height: 200 })
    expect(small.from).toEqual(big.from)
    expect(small.to).toEqual({ x: 10, y: 20, width: 200, height: 100 })
    expect(placePicture(size, { x: 10, y: 20, width: 200, height: 100 }, 'fit')).toEqual({
      from: { x: 0, y: 0, width: 400, height: 400 }, to: { x: 60, y: 20, width: 100, height: 100 },
    })
  })

  it('breaks lines at the same words at both sizes, and shrinks before it cuts', () => {
    const element = text('Title', { words: true })
    const words = ['a sentence that is a good deal longer than its box is wide on any screen, and then goes on for another line so that it has to shrink']
    const at = (width: number, height: number) => {
      const area = designArea(width, height)
      return fitField(element, words, boxIn(area, element.box), area.width, measure)
    }
    expect(at(1024, 768).lines).toEqual(at(1920, 1080).lines)
    expect(at(1920, 1080)).toMatchObject({ clipped: false })
    expect(at(1920, 1080).size).toBeLessThan(1920 * 0.046)
  })
})

describe('text', () => {
  it('shows the slide’s words in one field and leaves empty fields out', () => {
    const elements = [text('Title', { words: true }), text('Speaker', { text: 'Ana\nLee' }), text('Date', { text: ' \n' }), line]
    expect(drawnText(elements, ['Hope'])).toEqual(['Hope', 'Ana', 'Lee'])
    expect(textOf(text('Date', { text: ' ' }), ['Hope'])).toEqual([])
    expect(drawnText([text('Loud', { text: 'hey', style: { ...BUILT_IN_STYLE, caps: true } })], [])).toEqual(['HEY'])
    expect(wordsField(elements)?.name).toBe('Title')
    expect(wordsField([line])).toBeUndefined()
  })

  it('names the fields whose words are cut off', () => {
    const long = 'word '.repeat(200).trim()
    const elements = [text('Title', { words: true }), text('Speaker', { text: long }), text('Empty'), line]
    expect(tooLong(elements, ['Hope'], () => measure).map((e) => e.name)).toEqual(['Speaker'])
    expect(tooLong(elements, [long], () => measure).map((e) => e.name)).toEqual(['Title', 'Speaker'])
  })
})

describe('themes', () => {
  const look = [line, picture({ file: photo }), picture({ id: 'logo', name: 'Logo', fixed: true, file: photo }), text('Title', { words: true }), text('Speaker', { text: 'Ana' }), text('Church', { text: 'Grace', fixed: true })]
  const theme: Theme = { id: 'theme-9', name: 'Mine', elements: blank(look) }

  it('keeps the look and the fixed content, not what one slide filled in', () => {
    expect(theme.elements.map((e) => (e.kind === 'text' ? e.text : e.kind === 'picture' ? e.file?.name ?? null : ''))).toEqual(['', null, 'photo.png', '', '', 'Grace'])
    expect(designFiles(look)).toEqual([photo, photo])
    expect(designFiles(theme.elements)).toEqual([photo])
    expect(designFiles(undefined)).toEqual([])
  })

  it('carries what the fields said to the fields of the same name in another theme', () => {
    const other = [text('Speaker', { box: { x: 0, y: 0, width: 20, height: 20 } }), text('Date'), picture({ fit: 'fit' }), text('Church', { fixed: true, text: 'Hope' }), text('Title', { words: true })]
    const [speaker, date, photoBox, church, title] = filled(other, look)
    expect(speaker).toMatchObject({ text: 'Ana', box: { width: 20 } })
    expect(date).toMatchObject({ text: '' })
    expect(photoBox).toMatchObject({ file: photo, fit: 'fit' })
    expect(church).toMatchObject({ text: 'Hope' })
    expect(title).toMatchObject({ text: '', words: true })
    expect(filled(other)).toEqual(other)
  })

  it('knows a slide that still looks like its theme from one changed by hand', () => {
    const worn = (design: SlideDesign) => ({ design, background: theme.background })
    expect(sameLook(look, theme.elements)).toBe(true)
    expect(follows(worn({ themeId: 'theme-9', elements: look }), theme)).toBe(true)
    expect(follows(worn({ themeId: 'theme-1', elements: look }), theme)).toBe(false)
    expect(follows(worn({ themeId: 'theme-9', elements: look.slice(1) }), theme)).toBe(false)
    expect(follows({}, theme)).toBe(false)
    const own = { media: { type: 'color' as const, value: '#000000' }, dim: 0 }
    expect(follows({ design: { themeId: 'theme-9', elements: look }, background: own }, { ...theme, background: { ...own, dim: 0.5 } })).toBe(false)
    expect(follows({ design: { themeId: 'theme-9', elements: look }, background: own }, { id: 'theme-9', name: 'Bare', elements: theme.elements })).toBe(true)
  })

  it('takes the old theme’s background away with it, and leaves one the operator chose', () => {
    const dark = { media: { type: 'color' as const, value: '#000000' }, dim: 0 }
    const own = { media: { type: 'color' as const, value: '#112233' }, dim: 0 }
    const old: Theme = { ...theme, id: 'old', background: dark }
    expect(themedLook(theme, old, { background: dark })).toEqual({ design: { themeId: 'theme-9', elements: theme.elements }, background: null })
    expect(themedLook(theme, old, { background: own }).background).toEqual(own)
    expect(themedLook(old, undefined, { background: own }).background).toEqual(dark)
    expect(themedLook(null, old, { background: dark })).toEqual({ design: null, background: null })
  })

  it('shows field names and gray pictures in the list of themes', () => {
    const sample = sampleOf(theme.elements)
    expect(drawnText(sample, ['Title'])).toEqual(['Title', 'Speaker', 'Grace'])
    expect(sample.filter((e) => e.kind === 'picture')).toHaveLength(1)
    expect(sample[1]).toMatchObject({ kind: 'shape', shape: 'box', box: { width: 50 } })
  })

  it('starts with three themes that each show the slide’s words', () => {
    expect(STARTER_THEMES.map((t) => [t.name, wordsField(t.elements)?.name])).toEqual([['Sermon title', 'Title'], ['Scripture', 'Verse'], ['Announcement', 'Headline']])
  })
})
