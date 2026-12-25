import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { findPassage } from './bible'
import { apply, initialState, type ShowState } from './show'
import { emptyService } from './songs'
import { buildView } from './view'

const world = {
  displays: [
    { id: '1', label: 'Laptop', bounds: { x: 0, y: 0, width: 1512, height: 982 } },
    { id: '2', label: 'Projector', bounds: { x: 1512, y: 0, width: 1920, height: 1080 } },
  ],
  operatorId: '1',
}

function act(state: ShowState, action: unknown): ShowState {
  const result = apply(state, action, 1000)
  if (!result.ok) throw new Error(result.error)
  return result.state
}

/** On air, with Welcome on screen and Benediction after it. */
function onAir(): ShowState {
  let state = initialState(emptyService(), world, 0)
  state = act(state, { type: 'add_text_item', title: 'Welcome', text: 'Hello' })
  state = act(state, { type: 'add_text_item', title: 'Benediction', text: 'Go in peace' })
  state = act(state, { type: 'add_screen', name: 'Main', target: { type: 'display', displayId: '2' } })
  state = act(state, { type: 'go_live' })
  return act(state, { type: 'go_to_cue', itemId: 'text-1', cueIndex: 0 })
}
const onScreen = (state: ShowState) => buildView(state).screens.map((s) => s.label)

describe('adding scripture to a service', () => {
  it('adds the passage after the selected item while the screens keep showing the live cue; Undo removes it', () => {
    const before = onAir()
    const added = act(before, { type: 'add_scripture', reference: 'john 3:16-18' })
    const view = buildView(added)
    expect(view.items.map((i) => i.title)).toEqual(['Welcome', 'John 3:16–18 (BSB)', 'Benediction'])
    expect(view.selectedItemId).toBe(view.items[1]?.id)
    expect(onScreen(added)).toEqual(['Hello'])
    expect(view.live).toEqual(buildView(before).live)
    expect(view.notice).toMatchObject({ text: expect.stringMatching(/^Added John 3:16–18 \(BSB\) · \d slides$/) as unknown, undo: true })

    const cues = view.items[1]?.cues.map((c) => c.lines) ?? []
    expect(cues[0]?.join(' ')).toContain('For God so loved the world')
    for (const lines of cues) expect(lines.at(-1)).toMatch(/^John 3:1[678](–1[78])? \(BSB\)$/)

    // Next takes the passage to the screens like any other item.
    expect(onScreen(act(added, { type: 'next' }))).toEqual([cues[0]?.join('\n')])
    expect(act(added, { type: 'undo' }).service.items).toEqual(before.service.items)
  })

  it('adds after a chosen item, and leaves notes waiting for review where they are', () => {
    const reviewing = act(onAir(), { type: 'import_notes', name: 'Sermon', text: 'Grace' })
    const added = act(reviewing, { type: 'add_scripture', reference: 'Psalm 23', after: 'text-2' })
    expect(buildView(added).items.map((i) => i.title)).toEqual(['Welcome', 'Benediction', 'Psalm 23 (BSB)'])
    expect(buildView(added).review).toEqual(buildView(reviewing).review)
  })

  it('a wrong reference says why and changes nothing', () => {
    const state = onAir()
    expect(apply(state, { type: 'add_scripture', reference: 'John 3:99' }, 1000)).toEqual({ ok: false, error: 'John 3 has 36 verses.' })
    expect(apply(state, { type: 'add_scripture' }, 1000)).toEqual({ ok: false, error: 'Unknown action.' })
    expect(apply(state, { type: 'add_scripture', reference: 'John 3:16', after: 3 }, 1000)).toEqual({ ok: false, error: 'Unknown action.' })
  })
})

describe('the bundled Bible', () => {
  it('finds books by their common abbreviations', () => {
    const books = { Ezk: 'Ezekiel', Zec: 'Zechariah', Php: 'Philippians', Phm: 'Philemon', Philem: 'Philemon', '1 Thes': '1 Thessalonians', '2 Thes': '2 Thessalonians', '1 Pt': '1 Peter', '2 Pt': '2 Peter' }
    for (const [short, book] of Object.entries(books)) expect(findPassage(`${short} 1:3`)).toMatchObject({ title: `${book} 1:3 (BSB)` })
  })

  it('has all 66 books, first verse to last', () => {
    for (const reference of ['Genesis 50:26', 'Psalm 119:176', 'Song of Solomon 8:14', 'Malachi 4:6', 'Matthew 1:1', '3 John 1:14', 'Revelation 22:21']) {
      expect(findPassage(reference)).toMatchObject({ title: `${reference} (BSB)` })
    }
  })

  it('shows every chapter with no word dropped, repeated or out of order', () => {
    const chapters = new Map<string, string[]>()
    for (const line of readFileSync('resources/bible/bsb.txt', 'utf8').split('\r\n')) {
      const [, chapter, words = ''] = /^(.+ \d+):\d+\t(.*)$/.exec(line) ?? []
      if (chapter) chapters.set(chapter, [...(chapters.get(chapter) ?? []), words.trim()])
    }
    expect(chapters.size).toBe(1189)
    for (const [chapter, verses] of chapters) {
      // "Jude 1" and "Genesis 1" are whole chapters.
      const found = findPassage(chapter)
      if (typeof found === 'string') throw new Error(`${chapter}: ${found}`)
      const shown = found.slides.flatMap((s) => s.lines.slice(0, -1)).join('')
      expect(found.slides.flatMap((s) => s.lines).filter((line) => /^[”’)\]]|^000/.test(line)), chapter).toEqual([])
      expect(shown.replace(/\s/g, ''), chapter).toBe(verses.join('').replace(/\s/g, ''))
    }
  })
})
