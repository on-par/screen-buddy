// A finished PDF deck on its way into the service (issue 15). The control window draws each page; main checks the
// pictures, keeps them in the app's data folder, and adds them all at once. Until then nothing in the service changes.
import { createHash, randomUUID } from 'node:crypto'
import { existsSync } from 'node:fs'
import { mkdir, readdir, rename, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { DECK_MESSAGE, isPageNumber, MAX_DECK_PAGES, MAX_PAGE_BYTES } from '../../shared/deck'
import { fileRef } from '../../shared/media'
import type { ActionResult } from '../../shared/model'
import { warn } from '../../shared/warn'
import type { Show } from '../outputs'

const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
const isPicture = (value: unknown): value is Uint8Array =>
  value instanceof Uint8Array && value.byteLength <= MAX_PAGE_BYTES && PNG.equals(value.subarray(0, PNG.length))

const fail = (error: string): ActionResult => ({ ok: false, error })

export interface DeckImport {
  /** Forgets any deck that was not finished, and starts an empty one. */
  start(): Promise<void>
  /** Keeps one page's picture. Pages play in the order they are sent. */
  page(number: unknown, picture: unknown): Promise<ActionResult>
  /** Adds the pages kept since `start` as one item: after `after`, or at the end of the service when it is null. */
  add(title: unknown, after: unknown): Promise<ActionResult>
}

export function deckImport(folder: string, show: Pick<Show, 'act' | 'state'>): DeckImport {
  // A new object for each deck, so a page that finishes late never joins the next one.
  let deck = { documentId: -1, pages: [] as { page: number; temporary: string; path: string }[] }
  // Pages of a deck that was being added when the app last stopped: no service uses them.
  const swept = (async () => {
    if (!existsSync(folder)) return
    for (const name of await readdir(folder)) if (name.endsWith('.tmp')) await rm(join(folder, name), { force: true })
  })().catch((error: unknown) => warn('deck-cleanup', error))
  const start = async () => {
    await swept
    const { pages } = deck
    deck = { documentId: show.state().documentId, pages: [] }
    for (const { temporary } of pages) {
      await rm(temporary, { force: true }).catch((error: unknown) => warn('deck-cleanup', error))
    }
  }
  return {
    start,
    async page(number, picture) {
      if (!isPageNumber(number) || !isPicture(picture) || deck.pages.length >= MAX_DECK_PAGES) return fail(DECK_MESSAGE.cantSave)
      const mine = deck
      const temporary = join(folder, randomUUID() + '.tmp')
      const path = join(folder, createHash('sha256').update(picture).digest('hex') + '.png')
      try {
        await mkdir(folder, { recursive: true })
        await writeFile(temporary, picture, { mode: 0o600 })
      } catch (error) {
        warn('deck-page', error)
        await rm(temporary, { force: true }).catch((e: unknown) => warn('deck-cleanup', e))
        return fail(DECK_MESSAGE.cantSave)
      }
      if (mine !== deck) {
        await rm(temporary, { force: true }).catch((error: unknown) => warn('deck-cleanup', error))
        return fail('Import cancelled.')
      }
      mine.pages.push({ page: number, temporary, path })
      return { ok: true }
    },
    async add(title, after) {
      const mine = deck
      try {
        for (const { temporary, path } of mine.pages) await rename(temporary, path)
      } catch (error) {
        warn('deck-add', error)
        await start()
        return fail(DECK_MESSAGE.cantSave)
      }
      if (mine !== deck) return fail('Import cancelled.')
      deck = { documentId: -1, pages: [] }
      if (mine.documentId !== show.state().documentId) return fail('Import cancelled because another service opened.')
      return show.act({ type: 'add_deck', title, after, pages: mine.pages.map(({ page, path }) => ({ page, file: fileRef(path) })) })
    },
  }
}
