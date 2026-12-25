import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { DECK_MESSAGE, MAX_DECK_PAGES } from '../../shared/deck'
import type { Action, DisplayInfo, Snapshot } from '../../shared/model'
import { FakeDisplays } from '../fake-displays'
import { runShow } from '../outputs'
import { openPresentation, savePresentation } from '../presentation'
import { fileText, parseFile } from '../service-file'
import { emptyService } from '../songs'
import { deckImport } from './deck-import'
import { pageMayAct } from './media-show'

const laptop: DisplayInfo = { id: '1', label: 'Built-in', bounds: { x: 0, y: 0, width: 1512, height: 982 } }
const projector: DisplayInfo = { id: '2', label: 'Projector', bounds: { x: 1512, y: 0, width: 1920, height: 1080 } }
const png = (text: string) => new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, ...new TextEncoder().encode(text)])

afterEach(() => { vi.restoreAllMocks() })

/** A live service with a welcome and a benediction, the first selected. */
function setUp() {
  const shown: Snapshot[] = []
  const windows = { open: () => ({ show: (s: Snapshot) => shown.push(s), close: () => undefined }) }
  const control = { getBounds: () => ({ x: 10, y: 10, width: 1440, height: 900 }), setBounds: () => undefined }
  const show = runShow(new FakeDisplays([laptop, projector]), windows, control, emptyService(), () => 1000)
  const ok = (...actions: Action[]) => {
    for (const action of actions) expect(show.act(action)).toEqual({ ok: true })
  }
  ok(
    { type: 'add_text_item', title: 'Welcome', text: 'Hello' },
    { type: 'add_text_item', title: 'Benediction', text: 'Go in peace' },
    { type: 'select_item', itemId: 'text-1' },
    { type: 'add_screen', name: 'Main', target: { type: 'display', displayId: '2' } },
    { type: 'go_live' },
    { type: 'next' },
  )
  const root = mkdtempSync(join(tmpdir(), 'screen-buddy-deck-'))
  const folder = join(root, 'deck-pages')
  const titles = () => show.view().items.map((i) => i.title)
  const picture = () => shown.at(-1)?.layers.map((l) => (l.kind === 'media' ? l.media.name : l.kind === 'slide' ? l.lines.join('\n') : l.kind))
  const files = () => (existsSync(folder) ? readdirSync(folder) : [])
  return { show, ok, root, folder, files, titles, picture, shown, deck: deckImport(folder, show) }
}

describe('adding a finished PDF deck (issue 15)', () => {
  it('adds the reviewed pages as one item of cues, without touching what is on screen', async () => {
    const { deck, show, titles, picture, ok } = setUp()
    await deck.start()
    for (const page of [3, 1]) expect(await deck.page(page, png(`page ${page}`))).toEqual({ ok: true })
    expect(titles()).toEqual(['Welcome', 'Benediction'])
    expect(await deck.add('Grace', 'text-1')).toEqual({ ok: true })

    expect(titles()).toEqual(['Welcome', 'Grace', 'Benediction'])
    expect(show.view().items[1]?.cues.map((c) => c.section)).toEqual(['Page 3', 'Page 1'])
    expect(show.view().notice).toMatchObject({ text: 'Added Grace · 2 slides', undo: true })
    expect(show.view().selectedItemId).toBe('media-3')
    expect(picture()).toEqual(['Hello'])

    // Next follows the reviewed order, then leaves the deck.
    ok({ type: 'next' })
    expect(picture()).toEqual(['Grace · page 3'])
    expect(show.view().layers.find((l) => l.kind === 'slide')).toMatchObject({ name: 'Grace', detail: 'Page 3' })
    ok({ type: 'next' })
    expect(picture()).toEqual(['Grace · page 1'])
    ok({ type: 'next' })
    expect(picture()).toEqual(['Go in peace'])
  })

  it('loads the next page while the cue before it is live', async () => {
    const { deck, shown, show } = setUp()
    await deck.start()
    await deck.page(1, png('one'))
    await deck.add('Grace', 'text-1')
    const layer = show.view().items[1]?.cues[0]?.thumb.layers[0]
    const path = layer?.kind === 'media' ? layer.media.path : ''
    expect(path).toMatch(/\.png$/)
    expect(shown.at(-1)?.preload).toEqual([`sb-media://file/${encodeURIComponent(path)}`])
  })

  it('goes at the end of the service when asked, and Undo takes the whole deck away', async () => {
    const { deck, titles, ok, show } = setUp()
    await deck.start()
    await deck.page(1, png('one'))
    expect(await deck.add('  ', null)).toEqual({ ok: true })
    expect(titles()).toEqual(['Welcome', 'Benediction', 'Slides'])
    expect(show.view().notice?.text).toBe('Added Slides · 1 slide')
    ok({ type: 'undo' })
    expect(titles()).toEqual(['Welcome', 'Benediction'])
  })

  it('leaves nothing behind when the operator cancels', async () => {
    const { deck, files, titles } = setUp()
    await deck.start()
    await deck.page(1, png('one'))
    expect(files()).toHaveLength(1)
    await deck.start()
    expect(files()).toEqual([])
    expect(await deck.add('Grace', null)).toEqual({ ok: false, error: 'Choose at least one page to add.' })
    expect(titles()).toEqual(['Welcome', 'Benediction'])
  })

  it('clears pages left by a deck that was being added when the app stopped, and keeps the pictures in use', async () => {
    const { deck, folder, show, files } = setUp()
    await deck.start()
    await deck.page(1, png('left behind'))
    writeFileSync(join(folder, 'used.png'), '')
    expect(files()).toHaveLength(2)
    await deckImport(folder, show).start()
    expect(files()).toEqual(['used.png'])
  })

  it('adds nothing when a page is gone by the time the deck is added, and says why in the log', async () => {
    const { deck, folder, files, titles } = setUp()
    const warned = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    await deck.start()
    for (const page of [1, 2]) await deck.page(page, png(`page ${page}`))
    for (const name of files()) rmSync(join(folder, name))
    expect(await deck.add('Grace', null)).toEqual({ ok: false, error: DECK_MESSAGE.cantSave })
    expect(warned.mock.calls).toEqual([['[screen-buddy] deck-add failed code=ENOENT']])
    expect(titles()).toEqual(['Welcome', 'Benediction'])
    // The next try starts clean.
    expect(await deck.page(1, png('again'))).toEqual({ ok: true })
    expect(await deck.add('Grace', null)).toEqual({ ok: true })
    expect(titles()).toEqual(['Welcome', 'Benediction', 'Grace'])
  })

  it('adds nothing when the operator cancels while the deck is being added, and never adds a deck twice', async () => {
    const { deck, titles } = setUp()
    await deck.start()
    await deck.page(1, png('one'))
    const adding = deck.add('Grace', null)
    await deck.start()
    expect(await adding).toEqual({ ok: false, error: 'Import cancelled.' })
    expect(titles()).toEqual(['Welcome', 'Benediction'])
    await deck.page(1, png('one'))
    await deck.add('Grace', null)
    expect(await deck.add('Grace', null)).toMatchObject({ ok: false })
    expect(titles()).toEqual(['Welcome', 'Benediction', 'Grace'])
  })

  it('takes no more pages than a deck can have', async () => {
    const { deck } = setUp()
    await deck.start()
    for (let page = 1; page <= MAX_DECK_PAGES; page++) expect(await deck.page(page, png('same'))).toEqual({ ok: true })
    expect(await deck.page(MAX_DECK_PAGES + 1, png('same'))).toEqual({ ok: false, error: DECK_MESSAGE.cantSave })
  })

  it('names its pages after the item, also once it is renamed', async () => {
    const { deck, ok, picture } = setUp()
    await deck.start()
    await deck.page(2, png('two'))
    await deck.add('Grace', 'text-1')
    ok({ type: 'rename_item', itemId: 'media-3', title: 'Mercy' }, { type: 'next' })
    expect(picture()).toEqual(['Mercy · page 2'])
  })

  it('names its pages after the item, also once a spelling fix corrects its title', async () => {
    const { deck, ok, picture } = setUp()
    await deck.start()
    await deck.page(2, png('two'))
    await deck.add('Grase', 'text-1')
    ok({ type: 'fix_spelling', fixes: [{ place: { at: 'title', itemId: 'media-3' }, start: 0, word: 'Grase', replacement: 'Grace' }] }, { type: 'next' })
    expect(picture()).toEqual(['Grace · page 2'])
  })

  it('a spelling fix cannot rename the next or current page on a Stage screen', async () => {
    const { deck, ok, show, shown } = setUp()
    await deck.start()
    await deck.page(2, png('two'))
    await deck.add('Grase', 'text-1')
    ok({ type: 'end_show' }, { type: 'set_screen_layout', screenId: 'screen-1', layout: 'stage' }, { type: 'go_live' })
    const fix = { type: 'fix_spelling', fixes: [{ place: { at: 'title', itemId: 'media-3' }, start: 0, word: 'Grase', replacement: 'Grace' }] }
    expect(show.act(fix)).toMatchObject({ ok: false })
    expect(shown.at(-1)?.stage?.next).toEqual(['Grase · page 2'])
    ok({ type: 'next' })
    expect(show.act(fix)).toMatchObject({ ok: false })
    expect(shown.at(-1)?.stage?.current).toEqual(['Grase · page 2'])
  })

  it('undoes and redoes a rename while a page is on screen, but not the deck itself', async () => {
    const { deck, ok, show, titles, picture } = setUp()
    await deck.start()
    await deck.page(2, png('two'))
    await deck.add('Grace', 'text-1')
    ok({ type: 'next' }, { type: 'rename_item', itemId: 'media-3', title: 'Mercy' }, { type: 'undo' })
    expect(titles()).toEqual(['Welcome', 'Grace', 'Benediction'])
    expect(picture()).toEqual(['Grace · page 2'])
    ok({ type: 'redo' }, { type: 'undo' })
    expect(show.act({ type: 'undo' })).toEqual({ ok: false, error: 'That item is on screen. Take another cue first.' })
  })

  it('drops a page that finishes after the deck was cancelled', async () => {
    const { deck, files } = setUp()
    await deck.start()
    const late = deck.page(1, png('one'))
    await deck.start()
    expect(await late).toEqual({ ok: false, error: 'Import cancelled.' })
    expect(files()).toEqual([])
  })

  it('refuses anything but a numbered PNG picture', async () => {
    const { deck, files } = setUp()
    await deck.start()
    const saved = { ok: false, error: "The pages couldn't be saved. Check free disk space, then try again. Nothing was added." }
    for (const [page, picture] of [[1, new Uint8Array([1, 2, 3])], [1, 'png'], [0, png('x')], [1.5, png('x')]]) {
      expect(await deck.page(page, picture)).toEqual(saved)
    }
    expect(files()).toEqual([])
  })

  it('says so and adds nothing when the pages cannot be saved', async () => {
    const { root, show, titles } = setUp()
    const warned = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    writeFileSync(join(root, 'taken'), '')
    const deck = deckImport(join(root, 'taken'), show)
    await deck.start()
    expect(await deck.page(1, png('one'))).toEqual({ ok: false, error: DECK_MESSAGE.cantSave })
    expect(warned.mock.calls).toContainEqual(['[screen-buddy] deck-page failed code=EEXIST'])
    expect(titles()).toEqual(['Welcome', 'Benediction'])
  })

  it('does not land in another service opened meanwhile', async () => {
    const { deck, show, ok, titles } = setUp()
    await deck.start()
    await deck.page(1, png('one'))
    ok({ type: 'end_show' }, { type: 'create_service', name: 'Youth', discard: true })
    expect(await deck.add('Grace', null)).toEqual({ ok: false, error: 'Import cancelled because another service opened.' })
    expect(show.view().documentId).toBe(1)
    expect(titles()).toEqual([])
    expect(show.view().items).toEqual([])
  })

  it('reopens from the service file, and travels in a portable package', async () => {
    const { deck, show, root } = setUp()
    await deck.start()
    for (const page of [1, 2]) await deck.page(page, png(`page ${page}`))
    await deck.add('Grace', null)
    const path = join(root, 'sunday.screenbuddy')
    const opened = parseFile(fileText(show.state().service, path), path)
    expect('service' in opened && opened.service.items).toEqual(show.state().service.items)

    await savePresentation(join(root, 'sunday.screenbuddypack'), show.state())
    const moved = (await openPresentation(join(root, 'sunday.screenbuddypack'), join(root, 'other-mac'))).items[2]
    const pictures = moved?.kind === 'media' ? moved.slides.map((s) => [s.page, readFileSync(s.content.media.path)]) : []
    expect(pictures).toEqual([[1, Buffer.from(png('page 1'))], [2, Buffer.from(png('page 2'))]])
  })

  it('does not open a file whose page number is not one', async () => {
    const { deck, show } = setUp()
    await deck.start()
    await deck.page(1, png('one'))
    await deck.add('Grace', null)
    const text = fileText(show.state().service, null)
    for (const page of ['0', '1.5', '"1"']) {
      expect(parseFile(text.replace('"page": 1', `"page": ${page}`), '/x/s.screenbuddy')).toMatchObject({ code: 'BAD_SERVICE' })
    }
  })

  it('lets no page name its own picture files', () => {
    const { show } = setUp()
    const file = { type: 'file', path: '/etc/secret.png', kind: 'image', name: 'secret.png' }
    const action = { type: 'add_deck', title: 'Grace', after: null, pages: [{ page: 1, file }] }
    expect(pageMayAct(action, show.state().service)).toBe(false)
    for (const bad of [{ title: 1 }, { after: 2 }, { pages: 'x' }, { pages: [{ page: 0, file }] }, { pages: [{ page: 1, file: { ...file, kind: 'video' } }] }, { pages: [null] }]) {
      expect(show.act({ ...action, ...bad })).toEqual({ ok: false, error: 'Unknown action.' })
    }
  })
})
