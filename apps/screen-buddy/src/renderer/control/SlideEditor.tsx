// The slide editor: every slide of a song or text item, one large, edited as a draft and saved together. Typing never
// reaches the audience; Save does. The service can keep running from its Back and Next while it is open.
import { memo, useEffect, useMemo, useRef, useState } from 'react'
import type { ActionResult, Snapshot } from '../../shared/model'
import { allSlides, changesIn, copyOfSlide, draftOf, isChanged, linesOf, neighbour, newSlide, replaceSlide, splitText, type DraftSection } from '../../shared/slide-draft'
import type { ControlView, ItemView } from '../../shared/view'
import { useDesignProblems } from './design-problems'
import { act } from './parts'
import { SpellTextarea } from './spelling/SpellField'
import { Preview } from './Preview'

export const failure = (result: ActionResult | null, unsent = 'Could not save the slide. Try again.'): string | null =>
  result?.ok ? null : (result?.error ?? unsent)

/** How many times a section comes up in the order: an edit shows in every one. */
export const repeats = (item: ItemView, sectionId: string | undefined): number => item.arrangement.filter((id) => id === sectionId).length

export function LibraryChoice({ checked, onChange }: { checked: boolean; onChange: (on: boolean) => void }) {
  return (
    <label className="library-choice">
      <input type="checkbox" checked={checked} onChange={(event) => onChange(event.target.checked)} />
      Also update the song library
    </label>
  )
}

/** The item's own look with other words. */
function DraftPreview({ look, text }: { look: Snapshot; text: string }) {
  const snapshot = useMemo<Snapshot>(() => ({
    ...look,
    layers: look.layers.map((layer) => (layer.kind === 'slide' ? { ...layer, lines: linesOf(text) } : layer)),
  }), [look, text])
  return <Preview snapshot={snapshot} label={text} />
}

const Tile = memo(function Tile({ look, text, number, selected, live, changed, slideKey, onSelect }: {
  look: Snapshot; text: string; number: number; selected: boolean; live: boolean; changed: boolean; slideKey: string; onSelect: (key: string) => void
}) {
  const ref = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    if (selected) ref.current?.scrollIntoView({ block: 'nearest' })
  }, [selected])
  return (
    <button ref={ref} type="button" className="editor-tile" aria-label={`Slide ${number}`} aria-current={selected ? 'true' : undefined} data-live={live} onClick={() => onSelect(slideKey)}>
      <span className="mono">{number}</span>
      <span className="thumb"><DraftPreview look={look} text={text} /></span>
      {live ? <span className="pill live">LIVE</span> : changed && <span className="changed" role="img" aria-label="Changed" />}
    </button>
  )
})

/** What is on screen, with Back and Next, so an edit never stops the service. */
export function LiveStrip({ view }: { view: ControlView }) {
  const [error, setError] = useState<string | null>(null)
  const live = view.live
  const item = view.items.find((i) => i.id === live?.itemId)
  const cue = live ? item?.cues[live.cueIndex] : undefined
  const step = (type: 'next' | 'prev') => void act({ type }).then((result) => setError(failure(result, 'Could not change the slide. Try again.')))
  return (
    <div className="live-strip" role="group" aria-label="On screen">
      <span className="dot" />
      <span className="now">{error ?? (item && cue ? `${item.title} · ${cue.number} ${cue.section}` : 'Nothing on screen')}</span>
      <button type="button" className="btn" onClick={() => step('prev')}>Back</button>
      <button type="button" className="btn" onClick={() => step('next')}>Next</button>
    </div>
  )
}

export function SlideEditor({ view, item, start, addAfter, onClose, onBuild, onDesign }: {
  view: ControlView; item: ItemView; start: string | null; addAfter: boolean; onClose: () => void; onBuild: () => void; onDesign: (slideId: string) => void
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const words = useRef<HTMLTextAreaElement>(null)
  const added = useRef(0)
  const newKey = () => `new-${++added.current}`
  const [first] = useState(() => {
    const sections = draftOf(item.sections)
    const key = start ?? allSlides(sections)[0]?.key ?? ''
    return addAfter ? { sections: replaceSlide(sections, key, (s) => [s, newSlide(item.sections, s, 'new-0')]), key: 'new-0' } : { sections, key }
  })
  const [draft, setDraft] = useState<DraftSection[]>(first.sections)
  const [selected, setSelected] = useState(first.key)
  const [library, setLibrary] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  /** Where to go once unsaved changes are discarded. */
  const [leaving, setLeaving] = useState<(() => void) | null>(null)
  useEffect(() => {
    dialog.current?.showModal()
    words.current?.focus()
  }, [])

  const slides = allSlides(draft)
  const slide = slides.find((s) => s.key === selected)
  const section = draft.find((s) => s.slides.some((one) => one.key === selected))
  const changes = useMemo(() => changesIn(item.sections, draft), [item.sections, draft])
  const before = useMemo(() => new Map(item.sections.flatMap((s) => s.slides.map((one) => [one.id, one]))), [item.sections])
  /** A copy looks like its source, and any other new slide like the first one, until it is saved. */
  const lookOf = (one: { id?: string; copyOf?: string } | undefined) => (before.get(one?.id ?? one?.copyOf ?? '') ?? item.sections[0]?.slides[0])?.thumb
  const edited = (one: { id?: string; text: string }) => isChanged(one.text, before.get(one.id ?? '')?.lines)
  const onScreen = view.onAir ? view.onScreen?.slideId : null
  const liveSlide = slides.find((s) => s.id !== undefined && s.id === onScreen)
  const updatesScreen = liveSlide !== undefined && edited(liveSlide)
  const isLive = slide?.id !== undefined && slide.id === onScreen
  const times = repeats(item, section?.id)

  const edit = (next: DraftSection[], select = selected) => {
    setError(null)
    setLeaving(null)
    setDraft(next)
    setSelected(select)
  }
  const insert = (copy: boolean) => {
    const key = newKey()
    edit(replaceSlide(draft, selected, (s) => [s, copy ? copyOfSlide(s, key) : newSlide(item.sections, s, key)]), key)
  }
  const split = () => {
    const parts = slide && splitText(slide.text, words.current?.selectionStart ?? 0)
    if (!parts) {
      setError('Put the cursor where the new slide should start, then split.')
      words.current?.focus()
      return
    }
    const key = newKey()
    edit(replaceSlide(draft, selected, (s) => [{ ...s, text: parts[0] }, copyOfSlide(s, key, parts[1])]), key)
  }
  const remove = () => edit(replaceSlide(draft, selected, () => []), neighbour(draft, selected) ?? '')
  const leave = (go: () => void) => {
    if (changes.length) setLeaving(() => go)
    else go()
  }
  const keepEditing = () => {
    setLeaving(null)
    words.current?.focus()
  }
  const escape = () => (leaving ? keepEditing() : leave(onClose))
  const save = async () => {
    if (busy) return
    const blank = slides.findIndex((s) => !linesOf(s.text).length)
    if (blank >= 0) {
      setSelected(slides[blank]?.key ?? selected)
      setError(`Slide ${blank + 1} is empty. Type its words or delete it.`)
      return
    }
    if (!changes.length) {
      onClose()
      return
    }
    setBusy(true)
    const problem = failure(await act({ type: 'edit_slides', scope: library ? 'library' : 'service', itemId: item.id, sections: changes }))
    setBusy(false)
    if (problem) setError(problem)
    else onClose()
  }
  const look = lookOf(slide)
  const design = look?.layers.find((l) => l.kind === 'slide')?.design
  const problems = useDesignProblems(design, linesOf(slide?.text ?? ''))
  if (!look) return null
  return (
    <dialog ref={dialog} className="slide-editor" aria-label="Edit slides"
      onCancel={(event) => { event.preventDefault(); escape() }}
      onKeyDown={(event) => {
        if (event.key === 'Escape') {
          event.preventDefault()
          // Closing removes the dialog before the window hears the key, and there Esc clears the screens.
          event.stopPropagation()
          escape()
        }
        if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) void save()
      }}>
      <header>
        <h2>{item.title}</h2>
        {view.onAir && <LiveStrip view={view} />}
      </header>
      <div className="editor-body">
        <nav className="editor-list" aria-label="Slides">
          {draft.map((part) => part.slides.length > 0 && (
            <section key={part.id} aria-label={part.name}>
              <h3>{part.name}</h3>
              {part.slides.map((one) => (
                <Tile key={one.key} slideKey={one.key} look={lookOf(one) ?? look} text={one.text} number={slides.indexOf(one) + 1} selected={one.key === selected}
                  live={one.id !== undefined && one.id === onScreen} changed={edited(one)} onSelect={setSelected} />
              ))}
            </section>
          ))}
        </nav>
        <div className="editor-main">
          <div className={`editor-preview${isLive ? ' live' : ''}`}><DraftPreview look={look} text={slide?.text ?? ''} /></div>
          <SpellTextarea key={selected} ref={words} autoFocus aria-label="Slide text" placeholder="Type the words for this slide" value={slide?.text ?? ''}
            onChange={(event) => edit(replaceSlide(draft, selected, (s) => [{ ...s, text: event.target.value }]))} />
          <div className="editor-tools">
            <button type="button" className="btn" onClick={() => insert(false)}>New slide</button>
            <button type="button" className="btn" onClick={() => insert(true)}>Duplicate</button>
            <button type="button" className="btn" onClick={split}>Split at cursor</button>
            <button type="button" className="btn destructive" disabled={isLive || slides.length === 1}
              title={isLive ? 'This slide is on screen. Take another slide first.' : undefined} onClick={remove}>Delete</button>
          </div>
          <div className="editor-notes">
            {error && <span role="alert" className="warn-text">{error}</span>}
            {problems.map((problem) => <span key={problem} className="warn-text">{problem}</span>)}
            {isLive && <span className="on-screen-note">This slide is on screen. The audience sees your changes when you choose Save and update screen.</span>}
            {times > 1 && <span className="mute">{section?.name} comes up {times} times. Changes show in each one.</span>}
          </div>
        </div>
      </div>
      <footer>
        {leaving ? (
          <>
            <strong className="grow" role="alert">Discard your changes?</strong>
            <button type="button" className="btn" onClick={keepEditing}>Keep editing</button>
            <button type="button" className="btn destructive" onClick={leaving}>Discard</button>
          </>
        ) : (
          <>
            <button type="button" className="btn" onClick={() => leave(onBuild)}>{item.kind === 'song' ? 'Lyrics and order…' : 'Open in Build'}</button>
            {slide?.id !== undefined && <button type="button" className="btn" onClick={() => leave(() => onDesign(slide.id ?? ''))}>Design this slide…</button>}
            <span className="grow" />
            {item.kind === 'song' && <LibraryChoice checked={library} onChange={setLibrary} />}
            <button type="button" className="btn" onClick={() => leave(onClose)}>Cancel</button>
            <button type="button" className={`btn ${updatesScreen ? 'update-live' : 'primary'}`} title="⌘Enter" disabled={busy} onClick={() => void save()}>
              {updatesScreen ? 'Save and update screen' : 'Save'}
            </button>
          </>
        )}
      </footer>
    </dialog>
  )
}
