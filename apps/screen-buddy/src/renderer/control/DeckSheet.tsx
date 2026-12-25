// Review slides (issue 15): a finished PDF's pages, each drawn as it will look on screen. Leave pages out or reorder them;
// Add draws the kept pages full size and hands them to main, which adds them in one step. A thin adapter over shared/deck.
import { useCallback, useEffect, useRef, useState } from 'react'
import { DECK_MESSAGE, deckPages, deckTitle, keptPages, movePage, PAGE_FRAME, pageRead, togglePage, type DeckPage } from '../../shared/deck'
import type { ActionResult } from '../../shared/model'
import type { ControlView } from '../../shared/view'
import { warn } from '../../shared/warn'
import type { Deck } from './deck-pdf'
import { SpellInput } from './spelling/SpellField'
import './deck.css'

const THUMB = { width: 480, height: 270 }

function Page({ page, place, last, busy, picture, change }: {
  page: DeckPage
  place: number
  last: boolean
  busy: boolean
  picture: HTMLCanvasElement | undefined
  change: (fn: (pages: DeckPage[]) => DeckPage[]) => void
}) {
  const label = `Page ${page.page}`
  const hold = useCallback((el: HTMLElement | null) => {
    if (el && picture) el.replaceChildren(picture)
  }, [picture])
  return (
    <li className={`deck-page${page.kept ? '' : ' left-out'}`} aria-label={label}>
      <div className="deck-picture">
        {picture ? <span ref={hold} role="img" aria-label={`${label} preview`} /> : <span className="mute">{page.state === 'unreadable' ? "Can't be read" : 'Reading…'}</span>}
      </div>
      <div className="deck-page-foot">
        <label className="check">
          <input type="checkbox" checked={page.kept} disabled={busy || page.state === 'unreadable'} onChange={() => change((p) => togglePage(p, page.page))} />
          {label}
        </label>
        <button type="button" aria-label={`Move ${label} earlier`} disabled={busy || place === 0} onClick={() => change((p) => movePage(p, page.page, -1))}>←</button>
        <button type="button" aria-label={`Move ${label} later`} disabled={busy || last} onClick={() => change((p) => movePage(p, page.page, 1))}>→</button>
      </div>
    </li>
  )
}

export function DeckSheet({ view, name, bytes, onClose }: { view: ControlView; name: string; bytes: Uint8Array; onClose: () => void }) {
  const [deck, setDeck] = useState<Deck | null>(null)
  const [pages, setPages] = useState<DeckPage[]>([])
  const [pictures] = useState(() => new Map<number, HTMLCanvasElement>())
  const [title, setTitle] = useState(() => deckTitle(name))
  const [after, setAfter] = useState(view.selectedItemId ?? '')
  const [adding, setAdding] = useState<number | null>(null)
  const [error, setError] = useState<string | null>(null)
  const open = useRef(true)

  useEffect(() => {
    open.current = true
    let current = true
    const closed = () => !current
    let opened: Deck | null = null
    const read = async () => {
      const { openDeck } = await import('./deck-pdf')
      // pdf.js takes the bytes for its worker; give it a copy.
      const result = await openDeck(bytes.slice())
      if ('error' in result) {
        if (!closed()) setError(result.error)
        return
      }
      opened = result
      if (closed()) {
        result.close()
        return
      }
      setDeck(result)
      setPages(deckPages(result.pages))
      for (let page = 1; page <= result.pages; page++) {
        const look = async () => ({ damaged: await result.damaged(page), picture: await result.draw(page, THUMB) })
        const drawn = await look().catch((e: unknown) => {
          warn(`deck-page ${page}`, e)
          return null
        })
        if (closed()) return
        if (drawn) pictures.set(page, drawn.picture)
        setPages((p) => pageRead(p, page, !drawn ? 'unreadable' : drawn.damaged ? 'damaged' : 'ready'))
      }
    }
    read().catch((e: unknown) => {
      warn('deck-read', e)
      if (!closed()) setError(DECK_MESSAGE.cantOpen)
    })
    return () => {
      current = false
      open.current = false
      opened?.close()
    }
  }, [bytes, pictures])

  const close = useCallback(() => {
    open.current = false
    window.deck.start().catch((e: unknown) => warn('deck-cancel', e))
    onClose()
  }, [onClose])
  // The deck was reviewed for the service that was open: another one opening ends the review, as it does for notes.
  const [documentId] = useState(view.documentId)
  useEffect(() => {
    if (view.documentId !== documentId) close()
  }, [view.documentId, documentId, close])
  useEffect(() => {
    const escape = (event: KeyboardEvent) => {
      // A question over the review takes Esc for itself.
      if (event.key !== 'Escape' || document.querySelector('dialog[open]')) return
      event.stopImmediatePropagation()
      close()
    }
    window.addEventListener('keydown', escape, true)
    return () => window.removeEventListener('keydown', escape, true)
  }, [close])

  const kept = keptPages(pages)
  const read = pages.filter((p) => p.state !== 'reading').length
  const reading = deck !== null && read < pages.length
  const damaged = pages.filter((p) => p.state === 'damaged').map((p) => p.page)
  const unreadable = pages.filter((p) => p.state === 'unreadable').map((p) => p.page)

  /** Every page, full size, then one add. Null: the operator closed the sheet on the way. */
  const send = async (from: Deck): Promise<ActionResult | null> => {
    await window.deck.start()
    for (const [done, page] of kept.entries()) {
      setAdding(done)
      const picture = await from.png(page, PAGE_FRAME).catch((e: unknown) => {
        warn(`deck-page ${page}`, e)
        return null
      })
      if (!open.current) return null
      if (!picture) return { ok: false, error: DECK_MESSAGE.cantRead(page) }
      const saved = await window.deck.page(page, picture)
      if (!saved.ok) return saved
    }
    return open.current ? window.deck.add(title, after || null) : null
  }
  const add = async () => {
    if (!deck) return
    setError(null)
    setAdding(0)
    const result = await send(deck).catch((e: unknown): ActionResult => {
      warn('deck-add', e)
      return { ok: false, error: DECK_MESSAGE.cantSave }
    })
    if (!result || !open.current) return
    setAdding(null)
    if (result.ok) onClose()
    else setError(result.error)
  }
  const status = adding !== null
    ? `Adding slide ${adding + 1} of ${kept.length}…`
    : reading ? `Reading page ${read + 1} of ${pages.length}…` : `${kept.length} of ${pages.length} pages will be slides`
  return (
    <div className="notes-scrim">
      <div role="dialog" aria-label="Review slides" className="notes-sheet deck-sheet panel">
        <header className="notes-head">
          <h2>Review slides</h2>
          <span className="mute">{name}</span>
        </header>
        {!deck ? (
          <div className="notes-empty">{!error && <p role="status">Opening {name}…</p>}</div>
        ) : (
          <ol className="deck-pages" aria-label="Pages">
            {pages.map((page, i) => (
              <Page key={page.page} page={page} place={i} last={i === pages.length - 1} busy={adding !== null} picture={pictures.get(page.page)} change={setPages} />
            ))}
          </ol>
        )}
        {unreadable.length > 0 && <p className="warn-text">Left out because {unreadable.length === 1 ? 'it' : 'they'} can't be read: page {unreadable.join(', ')}.</p>}
        {damaged.length > 0 && <p className="warn-text">A picture can't be read, so check how {damaged.length === 1 ? 'it looks' : 'they look'}: page {damaged.join(', ')}.</p>}
        {error && <p role="alert" className="warn-text">{error}</p>}
        <footer className="deck-foot">
          {deck && <>
            <label className="add-after">
              Title
              <SpellInput value={title} disabled={adding !== null} onChange={(e) => setTitle(e.target.value)} />
            </label>
            <label className="add-after">
              Add after
              <select value={after} disabled={adding !== null} onChange={(e) => setAfter(e.target.value)}>
                <option value="">End of {view.groups.find((g) => g.id === view.selectedGroupId)?.name ?? 'service'}</option>
                {view.items.map((i) => <option key={i.id} value={i.id}>{i.title}{i.kind === 'slot' && ' (fills the empty slot)'}</option>)}
              </select>
            </label>
            <span role="status" className="mute">{status}</span>
          </>}
          <div className="buttons">
            <button type="button" className="btn" onClick={close}>Cancel</button>
            {deck && (
              <button type="button" className="btn primary" disabled={!kept.length || reading || adding !== null} onClick={() => void add()}>
                Add {kept.length} {kept.length === 1 ? 'slide' : 'slides'} to service
              </button>
            )}
          </div>
        </footer>
      </div>
    </div>
  )
}
