// What would look wrong on a designed slide, found while it is prepared: words cut off, a picture or font not there.
import { useEffect, useState } from 'react'
import { designFiles, textOf, tooLong, type DesignElement } from '../../shared/design'
import { mediaUrl } from '../../shared/media'
import { fontLoadKey } from '../../shared/style'
import { warn } from '../../shared/warn'
import { measureWith } from '../compositor'
import { hasFont } from './fonts'

const ctx = document.createElement('canvas').getContext('2d')
const NONE: string[] = []

const isThere = (path: string): Promise<boolean> => new Promise((done) => {
  const image = new Image()
  image.crossOrigin = 'anonymous'
  image.addEventListener('load', () => done(true))
  image.addEventListener('error', () => done(false))
  image.src = mediaUrl(path)
})

async function find(elements: DesignElement[], lines: string[]): Promise<string[]> {
  const shown = elements.filter((e) => e.kind === 'text' && textOf(e, lines).length > 0)
  const fonts = [...new Set(shown.flatMap((e) => (e.kind === 'text' ? [e.style.font] : [])))]
  await Promise.all(fonts.map((font) => document.fonts.load(fontLoadKey(font)).catch((error: unknown) => warn('font-load', error))))
  const files = [...new Map(designFiles(elements).map((file) => [file.path, file])).values()]
  const there = await Promise.all(files.map((file) => isThere(file.path)))
  const missing = files.filter((_file, i) => !there[i]).map((file) => `${file.name} is missing, so its place stays empty.`)
  if (!ctx) {
    console.warn('[screen-buddy] design-measure failed code=NO_2D_CONTEXT')
    return missing
  }
  return [
    ...tooLong(elements, lines, (style) => measureWith(ctx, style.font)).map((e) => `${e.name} is too long for its box, so some words are cut off.`),
    ...missing,
    ...[...new Set(fonts.map((font) => font.family))].filter((family) => !hasFont(family, ctx)).map((family) => `The font ${family} is not on this Mac, so Inter shows instead.`),
  ]
}

/** The problems of a design with these words, one sentence each. Empty while a slide has no design. */
export function useDesignProblems(elements: DesignElement[] | undefined, lines: string[]): string[] {
  const key = elements ? JSON.stringify([elements, lines]) : ''
  // Every new view brings new but equal elements: only a real change measures again.
  const [input, setInput] = useState({ key, elements, lines })
  if (input.key !== key) setInput({ key, elements, lines })
  const [found, setFound] = useState(NONE)
  useEffect(() => {
    let current = true
    void find(input.elements ?? [], input.lines).then((problems) => {
      if (current) setFound((before) => (problems.length || before.length ? problems : before))
    })
    return () => {
      current = false
    }
  }, [input])
  return key ? found : NONE
}
