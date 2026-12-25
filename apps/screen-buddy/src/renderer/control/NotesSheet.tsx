// Notes import (spec 9): the Import notes box and the review sheet. A thin adapter: parsing and every draft edit are the
// pure functions in shared/notes; main reads files. Nothing reaches the service until Add (`add_notes`).
import { useCallback, useEffect, useRef, useState } from 'react'
import { DECK_MESSAGE, isPdf, MAX_DECK_BYTES, type DeckRead } from '../../shared/deck'
import type { LinesPerSlide } from '../../shared/lyrics'
import type { Action } from '../../shared/model'
import {
  addInput, checkNotesFile, DEFAULT_NOTES_OPTIONS, deleteSlide, editSlide, looksLikeSong, mergeNext, moveSlide, noticesOf,
  NOTES_MESSAGE, notesText, parseNotes, splitSlide, summaryOf, toggle,
  type DraftSlide, type NotesDoc, type NotesDraft, type NotesOptions, type SlideAt,
} from '../../shared/notes'
import type { ControlView } from '../../shared/view'
import { warn } from '../../shared/warn'
import { act, Popover } from './parts'
import { SpellTextarea } from './spelling/SpellField'
import './notes.css'
import './deck.css'

type Read = { ok: true; doc: NotesDoc } | { ok: false; error: string }

/** The notes as the `import_notes` action: text formats as text, .docx as its paragraphs. */
const importAction = (doc: NotesDoc): Action =>
  doc.source.format === 'docx'
    ? { type: 'import_notes', name: doc.name, paragraphs: doc.source.paragraphs, skipped: doc.skipped }
    : { type: 'import_notes', name: doc.name, text: doc.source.text, format: doc.source.format, skipped: doc.skipped }

/** Spec 9.6: an unsupported or too-big file is a toast; other refusals show in the box. */
const isToast = (error: string) => error === NOTES_MESSAGE.unsupported || error === NOTES_MESSAGE.tooBig

/** A PDF waiting for the operator to say what it is: finished slides, or notes. */
interface PdfSource {
  name: string
  notes: () => Promise<Read>
  deck: () => Promise<DeckRead>
}

/** Reading a file (spec 9.6 Reading): the name while it reads, a cancel that drops a late answer, and the refusal if any. */
export function useNotesReader(toast: (text: string) => void, onDeck: (name: string, bytes: Uint8Array) => void) {
  const [pdf, setPdf] = useState<PdfSource | null>(null)
  const [reading, setReading] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const token = useRef(0)
  const finish = useCallback(
    async (name: string, read: () => Promise<Read>) => {
      const mine = ++token.current
      setError(null)
      setReading(name)
      const result = await read().catch((e: unknown): Read => {
        warn('notes-read', e)
        return { ok: false, error: NOTES_MESSAGE.cantOpen }
      })
      if (mine !== token.current) return false
      setReading(null)
      if (!result.ok) {
        if (isToast(result.error)) toast(result.error)
        else setError(result.error)
        return false
      }
      const done = await act(importAction(result.doc))
      if (done && !done.ok) toast(done.error)
      if (done?.ok) setPdf(null)
      return Boolean(done?.ok)
    },
    [toast],
  )
  return {
    reading,
    error,
    pdf,
    /** The waiting PDF as notes: its text goes to the review sheet. */
    asNotes: () => (pdf ? finish(pdf.name, pdf.notes) : Promise.resolve(false)),
    /** The waiting PDF as finished slides: its pages go to the page review. */
    asDeck: async () => {
      if (!pdf) return false
      const mine = ++token.current
      setError(null)
      setReading(pdf.name)
      const result = await pdf.deck().catch((e: unknown): DeckRead => {
        warn('deck-read', e)
        return { ok: false, error: DECK_MESSAGE.cantOpen }
      })
      if (mine !== token.current) return false
      setReading(null)
      if (!result.ok) {
        setError(result.error)
        return false
      }
      setPdf(null)
      onDeck(pdf.name, result.bytes)
      return true
    },
    cancel: () => {
      token.current++
      setReading(null)
      setError(null)
      setPdf(null)
    },
    pick: async () => {
      const name = await window.notes.pick().catch((e: unknown) => {
        warn('notes-pick', e)
        return null
      })
      if (!name) return false
      if (!isPdf(name)) return finish(name, () => window.notes.readPicked())
      setError(null)
      setPdf({ name, notes: () => window.notes.readPicked(), deck: () => window.deck.readPicked() })
      return false
    },
    drop: (file: File) => {
      const bytes = async () => new Uint8Array(await file.arrayBuffer())
      if (isPdf(file.name)) {
        token.current++
        setReading(null)
        setError(null)
        setPdf({
          name: file.name,
          notes: async () => checkNotesFile(file.name, file.size) === NOTES_MESSAGE.tooBig
            ? { ok: false, error: NOTES_MESSAGE.tooBig } : window.notes.read(file.name, await bytes()),
          deck: async () => file.size > MAX_DECK_BYTES ? { ok: false, error: DECK_MESSAGE.tooBig } : { ok: true, bytes: await bytes() },
        })
        return Promise.resolve(false)
      }
      const checked = checkNotesFile(file.name, file.size)
      if (checked === NOTES_MESSAGE.unsupported || checked === NOTES_MESSAGE.tooBig) {
        toast(checked)
        return Promise.resolve(false)
      }
      setPdf(null)
      return finish(file.name, async () => window.notes.read(file.name, await bytes()))
    },
  }
}

export type NotesReader = ReturnType<typeof useNotesReader>

/** What a PDF is (issue 15): its pages kept as designed, or its words taken out to edit. */
function PdfChoice({ name, slides, notes, other }: { name: string; slides: () => void; notes: () => void; other: () => void }) {
  return (
    <div className="pdf-choice" role="group" aria-label="How to bring in this PDF">
      <p>How should <strong>{name}</strong> come in?</p>
      <button type="button" className="choice" autoFocus onClick={slides}>
        <strong>As finished slides</strong>
        <span className="mute">Every page becomes a slide that looks exactly as designed. The words can't be edited here.</span>
      </button>
      <button type="button" className="choice" onClick={notes}>
        <strong>As notes</strong>
        <span className="mute">Takes out the words so you can turn them into slides in your own style. The PDF's design is not kept.</span>
      </button>
      <button type="button" className="btn" onClick={other}>Use something else</button>
    </div>
  )
}

/** The Import box (spec 9.6 Idle and Reading): a drop zone, Choose file, a Paste notes tab, and the choice a PDF needs. */
export function ImportBox({ reader, onClose }: { reader: NotesReader; onClose: () => void }) {
  const [tab, setTab] = useState<'file' | 'paste'>('file')
  const [text, setText] = useState('')
  useEffect(() => {
    const escape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      event.stopImmediatePropagation()
      reader.cancel()
      onClose()
    }
    window.addEventListener('keydown', escape, true)
    return () => window.removeEventListener('keydown', escape, true)
  }, [reader, onClose])
  const paste = async () => {
    const result = await act({ type: 'import_notes', name: 'Pasted notes', text, format: 'paste' })
    if (result?.ok) onClose()
  }
  return (
    <div className="notes-scrim">
      <div role="dialog" aria-label="Import notes or slides" className="import-box panel">
        <header>
          <h2>Import notes or slides</h2>
          {!reader.pdf && <div className="sp-tabs" role="tablist">
            <button type="button" role="tab" aria-selected={tab === 'file'} onClick={() => setTab('file')}>File</button>
            <button type="button" role="tab" aria-selected={tab === 'paste'} onClick={() => setTab('paste')}>Paste notes</button>
          </div>}
        </header>
        {reader.reading ? (
          <div className="drop-zone" role="status">
            Reading {reader.reading}…
            <div className="skeletons">{[0, 1, 2].map((n) => <span key={n} className="skeleton" />)}</div>
          </div>
        ) : reader.pdf ? (
          <PdfChoice name={reader.pdf.name} slides={() => void reader.asDeck().then((ok) => ok && onClose())} notes={() => void reader.asNotes().then((ok) => ok && onClose())} other={reader.cancel} />
        ) : tab === 'file' ? (
          <div className="drop-zone">
            <span>Drop a file here, or paste your notes</span>
            <span className="mute">Notes as .docx, .pdf, .md or .txt, or a finished slide deck as .pdf</span>
            <button type="button" className="btn primary" onClick={() => void reader.pick().then((ok) => ok && onClose())}>
              Choose file…
            </button>
          </div>
        ) : (
          <SpellTextarea aria-label="Notes" placeholder="Paste your notes here" value={text} onChange={(e) => setText(e.target.value)} autoFocus />
        )}
        {reader.error && <p role="alert" className="warn-text">{reader.error}</p>}
        <div className="buttons">
          <button type="button" className="btn" onClick={() => {
            reader.cancel()
            onClose()
          }}>Cancel</button>
          {tab === 'paste' && !reader.reading && !reader.pdf && (
            <button type="button" className="btn primary" disabled={!text.trim()} onClick={() => void paste()}>Review notes</button>
          )}
        </div>
      </div>
    </div>
  )
}

const LEVEL_TAG = { 1: 'H1', 2: 'H2', 3: 'H3' } as const

function Chips({ slide }: { slide: DraftSlide }) {
  return (
    <span className="chips">
      {slide.kind === 'title' && <span className="chip">Title slide</span>}
      {slide.reference && <span className="chip">{slide.reference}</span>}
      {slide.noVerse && <span className="chip warn">No verse text</span>}
      {slide.mentions?.map((m) => <span key={m} className="chip mention">{m}</span>)}
    </span>
  )
}

/** One editable slide card with its menu: Split here, Merge with next, Move, Delete (spec 9.5). */
function Card({ slide, at, last, change }: { slide: DraftSlide; at: SlideAt; last: boolean; change: (fn: (d: NotesDraft) => NotesDraft) => void }) {
  const [editing, setEditing] = useState(false)
  const [text, setText] = useState('')
  const [menu, setMenu] = useState(false)
  const label = slide.lines.join(' / ')
  const run = (fn: (d: NotesDraft) => NotesDraft) => {
    setMenu(false)
    change(fn)
  }
  const save = () => {
    setEditing(false)
    change((d) => editSlide(d, at, text.split('\n')))
  }
  return (
    <div className={`notes-card${slide.noVerse ? ' no-verse' : ''}`}>
      {editing ? (
        <SpellTextarea aria-label="Slide text" autoFocus value={text} onChange={(e) => setText(e.target.value)} onBlur={save}
          onKeyDown={(e) => {
            if (e.key === 'Escape') {
              e.stopPropagation()
              setEditing(false)
            }
            if (e.key === 'Enter' && e.metaKey) save()
          }} />
      ) : (
        <button type="button" className="card-text" aria-label={`Draft slide ${label}`} onClick={() => {
          setText(slide.lines.join('\n'))
          setEditing(true)
        }}>
          {slide.lines.map((line, n) => <span key={n}>{line}</span>)}
        </button>
      )}
      <Chips slide={slide} />
      <span className="anchor">
        <button type="button" className="card-menu" aria-label={`Slide actions for ${label}`} onClick={() => setMenu(true)}>⋯</button>
        {menu && (
          <Popover label="Slide actions" onClose={() => setMenu(false)}>
            <button type="button" className="row" disabled={slide.lines.length < 2} onClick={() => run((d) => splitSlide(d, at))}>Split here</button>
            <button type="button" className="row" disabled={last} onClick={() => run((d) => mergeNext(d, at))}>Merge with next</button>
            <button type="button" className="row" onClick={() => run((d) => moveSlide(d, at, -1))}>Move earlier</button>
            <button type="button" className="row" onClick={() => run((d) => moveSlide(d, at, 1))}>Move later</button>
            <button type="button" className="row" onClick={() => run((d) => deleteSlide(d, at))}>Delete</button>
          </Popover>
        )}
      </span>
    </div>
  )
}

function Check({ label, checked, onChange }: { label: string; checked: boolean; onChange: () => void }) {
  return (
    <label className="check">
      <input type="checkbox" checked={checked} onChange={onChange} />
      {label}
    </label>
  )
}

/** The review sheet (spec 9.5): outline, slides and options. Cancel discards the draft; Add sends `add_notes`. */
export function ReviewSheet({ view, doc, onSong, onAdded }: { view: ControlView; doc: NotesDoc; onSong: (title: string, lyrics: string) => void; onAdded: () => void }) {
  const [options, setOptions] = useState<NotesOptions>(DEFAULT_NOTES_OPTIONS)
  const [draft, setDraft] = useState(() => parseNotes(doc, DEFAULT_NOTES_OPTIONS))
  const [asking, setAsking] = useState<NotesOptions | null>(null)
  const [after, setAfter] = useState(view.selectedItemId ?? '')
  const [error, setError] = useState<string | null>(null)
  const close = useCallback(() => void act({ type: 'close_notes' }), [])
  useEffect(() => {
    const escape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || document.querySelector('.notes-sheet .popover, [aria-label="Re-parse"]')) return
      event.stopImmediatePropagation()
      close()
    }
    window.addEventListener('keydown', escape, true)
    return () => window.removeEventListener('keydown', escape, true)
  }, [close])
  const reparse = (next: NotesOptions) => {
    setOptions(next)
    setDraft(parseNotes(doc, next))
    setAsking(null)
  }
  const option = (change: Partial<NotesOptions>) => {
    const next = { ...options, ...change }
    if (draft.edited) setAsking(next)
    else reparse(next)
  }
  const summary = summaryOf(draft)
  const notices = noticesOf(draft)
  const add = async () => {
    const result = await act({ type: 'add_notes', items: addInput(draft), after: after || null })
    if (result && !result.ok) setError(result.error)
    else if (result) onAdded()
  }
  const many = draft.items.length > 1
  return (
    <div className="notes-scrim">
      <div role="dialog" aria-label="Review notes" className="notes-sheet panel">
        <header className="notes-head">
          <h2>Review notes</h2>
          <span className="mute">{doc.name}</span>
        </header>
        {notices.length > 0 && <ul className="notice-strip" aria-label="Notices">{notices.map((n) => <li key={n}>{n}</li>)}</ul>}
        {looksLikeSong(doc) && (
          <div className="song-banner" role="status">
            This looks like a song.
            <button type="button" className="btn" onClick={() => {
              close()
              onSong(doc.name.replace(/\.[^.]+$/, ''), notesText(doc))
            }}>Import as a song instead</button>
          </div>
        )}
        {draft.items.length === 0 ? (
          <div className="notes-empty">
            <p role="alert">{NOTES_MESSAGE.nothing}</p>
            <pre aria-label="Original notes">{notesText(doc)}</pre>
          </div>
        ) : (
          <div className="notes-columns">
            <nav className="notes-outline" aria-label="Outline">
              <strong>{doc.name}</strong>
              {draft.items.map((item, i) => (
                <div key={i}>
                  {many ? <Check label={item.title} checked={item.checked} onChange={() => setDraft((d) => toggle(d, i))} /> : <span className="outline-title">{item.title}</span>}
                  <ul>
                    {item.sections.map((s, k) => (
                      <li key={k}>
                        <button type="button" onClick={() => document.getElementById(`notes-${i}-${k}`)?.scrollIntoView({ behavior: 'smooth' })}>
                          <span className="mono mute">{s.level ? LEVEL_TAG[s.level] : '·'}</span> {s.name}
                        </button>
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
            </nav>
            <div className="notes-slides" aria-label="Draft slides">
              {draft.items.map((item, i) => item.sections.map((section, k) => (
                <section key={`${i}-${k}`} id={`notes-${i}-${k}`} aria-label={`${section.name} draft section`} className={item.checked ? '' : 'left-out'}>
                  <div className="section-chip">
                    <Check label={section.name} checked={section.checked} onChange={() => setDraft((d) => toggle(d, i, k))} />
                    <span className="mono mute">{section.slides.length} {section.slides.length === 1 ? 'slide' : 'slides'}</span>
                  </div>
                  <div className="notes-cards">
                    {section.slides.map((slide, n) => (
                      <Card key={`${n}-${slide.lines.join('|')}`} slide={slide} at={{ item: i, section: k, slide: n }} last={n === section.slides.length - 1} change={setDraft} />
                    ))}
                  </div>
                </section>
              )))}
            </div>
            <aside className="notes-options" aria-label="Options">
              <Check label="Title slide for each heading" checked={options.titleSlides} onChange={() => option({ titleSlides: !options.titleSlides })} />
              <Check label="Keep speaker notes off the slides" checked={options.notesOff} onChange={() => option({ notesOff: !options.notesOff })} />
              <Check label="Treat ALL CAPS lines as headings" checked={options.caps} onChange={() => option({ caps: !options.caps })} />
              <div className="lines" role="group" aria-label="Lines per slide">
                Lines per slide
                {([1, 2, 3, 4] as LinesPerSlide[]).map((n) => (
                  <button key={n} type="button" aria-pressed={n === options.lines} onClick={() => option({ lines: n })}>{n}</button>
                ))}
              </div>
              <label className="add-after">
                Add after
                <select value={after} onChange={(e) => setAfter(e.target.value)}>
                  <option value="">End of {view.groups.find((g) => g.id === view.selectedGroupId)?.name ?? 'service'}</option>
                  {view.items.map((i) => <option key={i.id} value={i.id}>{i.title}{i.kind === 'slot' && ' (fills the empty slot)'}</option>)}
                </select>
              </label>
              <div className="summary panel">{summary.text}</div>
              {error && <p role="alert" className="warn-text">{error}</p>}
              <div className="buttons">
                <button type="button" className="btn" onClick={close}>Cancel</button>
                <button type="button" className="btn primary" disabled={!summary.slides} onClick={() => void add()}>
                  Add {summary.slides} {summary.slides === 1 ? 'slide' : 'slides'} to service
                </button>
              </div>
            </aside>
          </div>
        )}
        {draft.items.length === 0 && (
          <div className="buttons"><button type="button" className="btn" onClick={close}>Cancel</button></div>
        )}
        {asking && (
          <div role="alertdialog" aria-label="Re-parse" className="reparse panel">
            Re-parse and lose your edits?
            <div className="buttons">
              <button type="button" className="btn" onClick={() => setAsking(null)}>Cancel</button>
              <button type="button" className="btn destructive" onClick={() => reparse(asking)}>Re-parse</button>
            </div>
          </div>
        )}
      </div>
    </div>
  )
}
