// The look Screen Buddy shares with Sound Buddy and Booth Buddy: the shared colors arrive unedited, and every other
// stylesheet takes its colors from tokens.css.
import { createHash } from 'node:crypto'
import { readdirSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

const control = resolve(import.meta.dirname, '../renderer/control')
const stylesheets = readdirSync(control, { recursive: true, encoding: 'utf8' }).filter((name) => name.endsWith('.css'))
const read = (name: string) => readFileSync(join(control, name), 'utf8')

/** Hex and rgb() colors other than plain black and white, which only lighten or darken what is behind them. */
function ownColors(css: string): string[] {
  const found = css.match(/#[0-9a-f]{3,8}\b|rgba?\([^)]*\)/gi) ?? []
  return found.filter((color) => !/^#(?:0{3,4}|f{3,4}|(?:0{6}|f{6})(?:[0-9a-f]{2})?|0008)$|^rgba?\((?:0, ?0, ?0|255, ?255, ?255)\b/i.test(color))
}

describe('the shared look', () => {
  it('uses buddy-tokens.css exactly as generated in on-par/sound-buddy (change it there, then copy it here)', () => {
    const css = read('buddy-tokens.css')
    const rest = css.slice(css.indexOf('\n') + 1)
    expect(/sha256:([0-9a-f]{64})/.exec(css)?.[1]).toBe(createHash('sha256').update(rest).digest('hex'))
  })

  it('points only at shared colors that exist', () => {
    const names = new Set([...read('buddy-tokens.css').matchAll(/(--buddy-[\w-]+):/g)].map((match) => match[1]))
    const used = stylesheets.flatMap((name) => read(name).match(/--buddy-[\w-]+/g) ?? [])
    expect(used.filter((name) => !names.has(name))).toEqual([])
  })

  it.each(stylesheets.filter((name) => !name.endsWith('tokens.css')))(
    '%s has no colors of its own (add them to tokens.css)',
    (name) => expect(ownColors(read(name))).toEqual([]),
  )

  it('opens the control window on the shared background', () => {
    const background = /--buddy-neutral-950: (#\w+);/.exec(read('buddy-tokens.css'))?.[1]
    expect(readFileSync(resolve(import.meta.dirname, 'index.ts'), 'utf8')).toContain(`backgroundColor: '${background}'`)
  })
})
