import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { fileDisplays, readDisplaysFile } from './file-displays'

const projector = { id: '2', label: 'Projector', bounds: { x: 1512, y: 0, width: 1920, height: 1080 } }
const laptop = { id: '1', label: 'Built-in', bounds: { x: 0, y: 0, width: 1512, height: 982 } }

const file = (content: unknown): string => {
  const path = join(mkdtempSync(join(tmpdir(), 'sb-displays-')), 'displays.json')
  writeFileSync(path, typeof content === 'string' ? content : JSON.stringify(content))
  return path
}

describe('fake displays file (test seam)', () => {
  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('lists the displays and the operator display from the file', () => {
    const displays = fileDisplays(file({ displays: [laptop, projector], operatorId: '1' }))
    expect(displays.list()).toEqual([laptop, projector])
    expect(displays.displayAt({ x: 0, y: 0, width: 1, height: 1 })).toBe('1')
    displays.stop()
  })

  it('rewriting the file plugs and unplugs displays, like a real change', async () => {
    const path = file({ displays: [laptop], operatorId: '1' })
    const displays = fileDisplays(path, 10)
    const changed = new Promise<void>((resolve) => displays.onChange(resolve))
    await new Promise((resolve) => setTimeout(resolve, 60)) // let the watcher take its first look

    writeFileSync(path, JSON.stringify({ displays: [laptop, projector], operatorId: '1' }))
    await changed

    expect(displays.list()).toEqual([laptop, projector])
    displays.stop()
  })

  it('stops telling a listener once it unsubscribes, and stops reading once stopped', async () => {
    const path = file({ displays: [laptop], operatorId: '1' })
    const displays = fileDisplays(path, 10)
    const heard: string[] = []
    const off = displays.onChange(() => heard.push('first'))
    const changed = new Promise<void>((resolve) => displays.onChange(resolve))
    off()
    await new Promise((resolve) => setTimeout(resolve, 60))

    writeFileSync(path, JSON.stringify({ displays: [laptop, projector], operatorId: '1' }))
    await changed
    expect(heard).toEqual([])

    displays.stop()
    writeFileSync(path, JSON.stringify({ displays: [], operatorId: '1' }))
    await new Promise((resolve) => setTimeout(resolve, 100))
    expect(displays.list()).toEqual([laptop, projector])
  })

  it('reads a missing or malformed file as no displays, with one warn line naming the code', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined)

    expect(readDisplaysFile('/no/such/file.json')).toEqual({ displays: [], operatorId: '' })
    expect(readDisplaysFile(file({ displays: [{ id: 2 }], operatorId: '1' }))).toEqual({ displays: [], operatorId: '' })
    expect(readDisplaysFile(file({ displays: [{ ...laptop, bounds: { x: 0 } }], operatorId: '1' }))).toEqual({ displays: [], operatorId: '' })
    expect(readDisplaysFile(file({ displays: [laptop], operatorId: 1 }))).toEqual({ displays: [], operatorId: '' })
    expect(readDisplaysFile(file({ displays: [{ ...laptop, label: 3 }], operatorId: '1' }))).toEqual({ displays: [], operatorId: '' })
    expect(readDisplaysFile(file({ displays: [{ ...laptop, bounds: null }], operatorId: '1' }))).toEqual({ displays: [], operatorId: '' })
    expect(readDisplaysFile(file({ displays: [{ ...laptop, id: 1 }], operatorId: '1' }))).toEqual({ displays: [], operatorId: '' })
    expect(readDisplaysFile(file({ displays: [null], operatorId: '1' }))).toEqual({ displays: [], operatorId: '' })
    expect(readDisplaysFile(file({ displays: [{ id: '1', label: 'x' }], operatorId: '1' }))).toEqual({ displays: [], operatorId: '' })
    expect(readDisplaysFile(file('null'))).toEqual({ displays: [], operatorId: '' })
    expect(readDisplaysFile(file('{not json'))).toEqual({ displays: [], operatorId: '' })

    expect(warn.mock.calls.map((call) => String(call[0]))).toEqual([
      '[screen-buddy] fake-displays read failed code=ENOENT',
      ...Array.from({ length: 9 }, () => '[screen-buddy] fake-displays read failed code=BAD_SHAPE'),
      '[screen-buddy] fake-displays read failed code=SyntaxError',
    ])
  })
})
