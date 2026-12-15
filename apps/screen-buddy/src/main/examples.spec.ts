// The `schema` verify stage (spec 1.1): every example `.screenbuddy` file in examples/ opens with this app's checks and
// saves back byte for byte, so a change to the file format shows up here before it reaches anyone's services.
import { readdirSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { EXTENSION, fileText, parseFile } from './service-file'

const folder = resolve(import.meta.dirname, '../../examples')
const examples = readdirSync(folder).filter((name) => name.endsWith('.' + EXTENSION))

describe('example service files', () => {
  it('there is at least one', () => {
    expect(examples.length).toBeGreaterThan(0)
  })

  it.each(examples)('%s opens and saves back unchanged', (name) => {
    const path = join(folder, name)
    const text = readFileSync(path, 'utf8')
    const opened = parseFile(text, path)
    if ('code' in opened) throw new Error(`${name}: ${opened.code}`)
    expect(fileText(opened.service, path, opened.extra)).toBe(text)
  })
})
