// Themes: pick a look for some of an item's slides, or start a new slide from one. Also where themes are changed and deleted.
import { useState } from 'react'
import { drawnText, MAX_THEME_NAME, sampleOf, wordsField, type Theme } from '../../shared/design'
import { addElement } from '../../shared/design-edit'
import type { BackgroundSpec } from '../../shared/media'
import type { Action, Snapshot } from '../../shared/model'
import { BUILT_IN_STYLE } from '../../shared/style'
import type { ControlView, ItemView } from '../../shared/view'
import type { ThemeDraft } from './DesignEditor'
import { takeKey, useModal } from './modal'
import { act } from './parts'
import { Preview } from './Preview'
import { failure } from './SlideEditor'
import type { Say } from './SlideTools'
import { SpellTextarea } from './spelling/SpellField'
import './design.css'

const picture = ({ elements, background }: Theme, behind: BackgroundSpec): Snapshot => ({
  layers: [
    { kind: 'background', ...(background ?? behind), opacity: 1 },
    { kind: 'slide', lines: [wordsField(elements)?.name ?? ''], opacity: 1, style: BUILT_IN_STYLE, design: sampleOf(elements) },
  ],
  transition: { kind: 'cut' }, at: 0,
})

const copyName = (themes: Theme[], name: string): string => {
  const base = `${name.slice(0, MAX_THEME_NAME - 9)} copy`
  let free = base
  for (let n = 2; themes.some((t) => t.name.toLowerCase() === free.toLowerCase()); n++) free = `${base} ${n}`
  return free
}

export function ThemePicker({ view, item, start, onClose, onEdit, onAdded, say }: {
  view: ControlView
  /** The item whose slides get the theme; none: add a new slide. */
  item: ItemView | undefined
  /** The slides ticked and the theme chosen to begin with; no slides: all of them. */
  start: { slideIds: string[]; themeId?: string }
  onClose: () => void
  /** Opens a theme to change; the slides ticked come back with it. */
  onEdit: (theme: ThemeDraft, slideIds: string[]) => void
  onAdded: () => void
  say: Say
}) {
  const dialog = useModal((event) => {
    if (event.key !== 'Escape') return
    takeKey(event)
    onClose()
  })
  const slides = item?.sections.flatMap((s) => s.slides.map((slide) => ({ ...slide, section: s.name }))) ?? []
  const [chosen, setChosen] = useState<string | null>(() => start.themeId ?? slides.find((s) => start.slideIds.includes(s.id))?.design?.themeId ?? null)
  const [picked, setPicked] = useState(() => new Set(start.slideIds.length ? start.slideIds : slides.map((s) => s.id)))
  const [words, setWords] = useState('')
  const [deleting, setDeleting] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const theme = view.themes.find((t) => t.id === chosen)
  const ids = slides.map((s) => s.id).filter((id) => picked.has(id))
  const live = view.onAir && view.onScreen?.itemId === item?.id && ids.includes(view.onScreen?.slideId ?? '')
  const count = ids.length === 1 ? '1 slide' : `${ids.length} slides`
  const send = async (action: Action, done: () => void) => {
    const problem = failure(await act(action), 'Could not do that. Try again.')
    setError(problem)
    if (!problem) done()
  }
  const apply = (themeId: string | null) => item && send({ type: 'apply_theme', itemId: item.id, slideIds: ids, themeId, ...(live && { updateScreen: true }) }, () => {
    onClose()
    say(theme && themeId ? `${theme.name} is on ${count}` : `Took the theme off ${count}`, true)
  })
  const add = () => theme && send({ type: 'add_slide_from_theme', themeId: theme.id, words }, onAdded)
  const toggle = (id: string) => setPicked((old) => {
    const next = new Set(old)
    if (!next.delete(id)) next.add(id)
    return next
  })
  return (
    <dialog ref={dialog} className="slide-editor theme-picker" aria-label="Themes"
      onCancel={(event) => event.preventDefault()}>
      <header>
        <h2>{item ? `Themes · ${item.title}` : 'New slide from a theme'}</h2>
      </header>
      <div className="theme-body">
        <div className="theme-list">
          <div className="theme-cards" role="group" aria-label="Choose a theme">
            {view.themes.map((one) => (
              <button key={one.id} type="button" className="theme-card" aria-pressed={one.id === chosen} aria-label={one.name} onClick={() => {
                setDeleting(false)
                setChosen(one.id)
              }}>
                <span className="thumb"><Preview snapshot={picture(one, view.defaultBackground.spec)} label={drawnText(sampleOf(one.elements), []).join(' ') || one.name} /></span>
                <span>{one.name}</span>
              </button>
            ))}
            {!view.themes.length && <p className="mute">No themes yet. Make one here, or save one from a slide you designed.</p>}
          </div>
          <div className="design-actions">
            <button type="button" className="btn" onClick={() => onEdit({ name: '', elements: addElement([], 'text').elements, background: { media: { type: 'color', value: '#14161D' }, dim: 0 } }, ids)}>New theme…</button>
            <span className="grow" />
            {theme && (deleting ? (
              <>
                <span role="alert">Delete {theme.name}? Slides keep how they look.</span>
                <button type="button" className="btn" onClick={() => setDeleting(false)}>Keep it</button>
                <button type="button" className="btn destructive" onClick={() => void send({ type: 'delete_theme', id: theme.id }, () => setDeleting(false))}>Delete theme</button>
              </>
            ) : (
              <>
                <button type="button" className="btn" onClick={() => onEdit(theme, ids)}>Change theme…</button>
                <button type="button" className="btn" onClick={() => void send({ type: 'save_theme', name: copyName(view.themes, theme.name), elements: theme.elements, background: theme.background ?? null }, () => undefined)}>Duplicate</button>
                <button type="button" className="btn destructive" onClick={() => setDeleting(true)}>Delete…</button>
              </>
            ))}
          </div>
        </div>
        {item ? (
          <section className="theme-slides" aria-label="Slides">
            <label className="design-check">
              <input type="checkbox" checked={ids.length === slides.length} onChange={(event) => setPicked(new Set(event.currentTarget.checked ? slides.map((s) => s.id) : []))} />
              <span>All {slides.length} slides</span>
            </label>
            {slides.map((slide, i) => (
              <label key={slide.id} className="theme-slide">
                <input type="checkbox" aria-label={`Slide ${i + 1} ${slide.section}`} checked={picked.has(slide.id)} onChange={() => toggle(slide.id)} />
                <span className="thumb"><Preview snapshot={slide.thumb} label={slide.lines.join('\n')} /></span>
              </label>
            ))}
          </section>
        ) : (
          <section className="theme-slides" aria-label="Slide">
            <label className="design-field">
              <span>{(theme && wordsField(theme.elements)?.name) ?? 'Words'}</span>
              <SpellTextarea aria-label="Slide words" autoFocus rows={5} value={words} onChange={(event) => setWords(event.currentTarget.value)} />
            </label>
            <span className="mute">You fill in the rest next.</span>
          </section>
        )}
      </div>
      <div className="editor-notes">
        {error && <span role="alert" className="warn-text">{error}</span>}
        {live && <span className="on-screen-note">One of these slides is on screen. The audience sees the change at once.</span>}
      </div>
      <footer>
        {item && <button type="button" className="btn" disabled={!slides.some((s) => picked.has(s.id) && s.design)} onClick={() => void apply(null)}>Take the theme off</button>}
        <span className="grow" />
        <button type="button" className="btn" onClick={onClose}>Cancel</button>
        {item ? (
          <button type="button" className={`btn ${live ? 'update-live' : 'primary'}`} disabled={!theme || !ids.length} onClick={() => void apply(chosen)}>
            {live ? 'Apply and update screen' : `Apply to ${count}`}
          </button>
        ) : <button type="button" className="btn primary" disabled={!theme || !words.trim()} onClick={() => void add()}>Add to service</button>}
      </footer>
    </dialog>
  )
}
