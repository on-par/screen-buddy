// The slide designer (issue 18): one slide, or one theme, edited as a draft. Nothing reaches a screen until it is saved,
// and a slide that is on screen says so on the button.
import { useEffect, useState, type ReactNode } from 'react'
import { drawnText, follows, MAX_ELEMENTS, MAX_THEME_NAME, sampleOf, themedLook, wordsField, type DesignElement, type Theme } from '../../shared/design'
import {
  addElement, change, copyElement, historyOf, moveBox, plainDesign, record, redo, undo, type DesignDraft, type NewElement,
} from '../../shared/design-edit'
import type { BackgroundSpec } from '../../shared/media'
import type { ActionResult, Snapshot } from '../../shared/model'
import { linesOf, linesToSave } from '../../shared/slide-draft'
import { BUILT_IN_STYLE } from '../../shared/style'
import type { ControlView, ItemView, SectionView } from '../../shared/view'
import { warn } from '../../shared/warn'
import { DesignCanvas, SHAPES } from './DesignCanvas'
import { useDesignProblems } from './design-problems'
import { ElementPanel, FillIn } from './ElementPanel'
import { localFonts } from './fonts'
import { takeKey, useModal } from './modal'
import { act } from './parts'
import { failure, LiveStrip } from './SlideEditor'
import type { Say } from './SlideTools'
import './design.css'

/** A saved theme, or a new one that has no id yet. */
export type ThemeDraft = Omit<Theme, 'id'> & { id?: string }

const ADD: [NewElement, string][] = [['text', 'Text'], ['picture', 'Picture'], ['box', 'Box'], ['ellipse', 'Circle']]
const NUDGES: Partial<Record<string, [number, number]>> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }

const typing = (target: EventTarget | null): boolean =>
  target instanceof HTMLTextAreaElement || target instanceof HTMLSelectElement || target instanceof HTMLInputElement

function Designer({ view, title, first, renamed = false, theme, behind, live, saveLabel, onSave, onClose, head, foot, say }: {
  view: ControlView
  title: string
  first: DesignDraft
  /** The name changed too, so there is something to save. */
  renamed?: boolean
  theme: boolean
  /** What shows behind a slide with no background of its own. */
  behind: BackgroundSpec | null
  live: boolean
  saveLabel: string
  /** Saves the draft; null means it is saved. */
  onSave: (draft: DesignDraft) => Promise<string | null>
  onClose: () => void
  head?: ReactNode
  foot?: ReactNode
  say?: Say
}) {
  const [history, setHistory] = useState(() => historyOf(first))
  const [selected, setSelected] = useState<string | null>(null)
  const [shape, setShape] = useState<keyof typeof SHAPES>('16:9')
  const [fonts, setFonts] = useState<string[]>([])
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [asking, setAsking] = useState<'discard' | 'theme' | null>(null)
  const [themeName, setThemeName] = useState('')
  const [start] = useState(() => JSON.stringify(first))
  useEffect(() => {
    void localFonts().then((families) => setFonts(families ?? []))
  }, [])

  const draft = history.present
  const { elements } = draft
  const element = elements.find((e) => e.id === selected)
  const edit = (part: Partial<DesignDraft>, tag?: string) => {
    setError(null)
    setAsking(null)
    setHistory((h) => record(h, { ...h.present, ...part }, tag))
  }
  const step = (go: typeof undo<DesignDraft>) => {
    setError(null)
    setHistory(go)
  }
  const words = linesOf(draft.words)
  const field = wordsField(elements)
  const shownElements = theme ? sampleOf(elements) : elements
  const shownWords = theme ? [field?.name ?? ''] : words
  const background = draft.background ?? behind
  const snapshot: Snapshot = {
    layers: [
      ...(background ? [{ kind: 'background' as const, ...background, opacity: 1 }] : []),
      { kind: 'slide', lines: shownWords, opacity: 1, style: BUILT_IN_STYLE, design: shownElements },
    ],
    transition: { kind: 'cut' }, at: 0,
  }
  const found = useDesignProblems(shownElements, shownWords)
  const problems = !theme && elements.length > 0 && !field && words.length ? [...found, 'No text box shows the slide’s words. Add Text to show them.'] : found
  const emptyOf = (e: DesignElement): string | null => {
    if (e.kind === 'picture') return e.file ? null : theme ? e.name : `${e.name}: choose a picture`
    return !theme && e.kind === 'text' && !drawnText([e], words).length ? `${e.name}: nothing to show` : null
  }

  const add = (kind: NewElement) => {
    const made = addElement(elements, kind)
    edit({ elements: made.elements })
    setSelected(made.id)
  }
  const pickTheme = (id: string) => {
    const next = view.themes.find((t) => t.id === id)
    if (!next) return
    const { themeId } = draft
    const look = themedLook(next, view.themes.find((t) => t.id === themeId), { design: { elements }, background: draft.background })
    edit({ elements: look.design?.elements ?? elements, background: look.background, themeId: id })
    setSelected(null)
  }
  const dirty = renamed || JSON.stringify(draft) !== start
  const leave = () => {
    if (asking) setAsking(null)
    else if (dirty) setAsking('discard')
    else onClose()
  }
  const save = async () => {
    if (busy) return
    if (!dirty) {
      onClose()
      return
    }
    setBusy(true)
    const problem = await onSave(draft)
    setBusy(false)
    if (problem) setError(problem)
    else onClose()
  }
  const saveAsTheme = async () => {
    const problem = failure(await act({ type: 'save_theme', name: themeName, elements, background: draft.background }), 'Could not save the theme. Try again.')
    if (problem) {
      setError(problem)
      return
    }
    // The slide was made into this theme, so it follows it from here on.
    const name = themeName.trim()
    window.buddy.view().then(({ themes }) => {
      const made = themes.find((t) => t.name === name)
      if (made) edit({ themeId: made.id })
    }, (reason: unknown) => warn('view', reason))
    setAsking(null)
    setError(null)
    say?.(`Saved the theme ${name}`)
  }
  const onKey = (event: KeyboardEvent) => {
    const command = event.metaKey || event.ctrlKey
    const key = event.key.toLowerCase()
    if (key === 'escape') {
      takeKey(event)
      if (selected && !asking) setSelected(null)
      else leave()
    } else if (key === 'enter' && command) {
      takeKey(event)
      void save()
    } else if (command && key === 'z') {
      takeKey(event)
      step(event.shiftKey ? redo : undo)
    } else if (!element || typing(event.target)) {
      return
    } else if (command && key === 'd') {
      takeKey(event)
      const copy = copyElement(elements, element.id)
      edit({ elements: copy.elements })
      setSelected(copy.id)
    } else if (key === 'delete' || key === 'backspace') {
      takeKey(event)
      edit({ elements: elements.filter((e) => e !== element) })
      setSelected(null)
    } else {
      const nudge = NUDGES[event.key]
      if (!nudge) return
      takeKey(event)
      const by = event.shiftKey ? 5 : 0.5
      edit({ elements: change(elements, element.id, (e) => ({ ...e, box: moveBox(e.box, nudge[0] * by, nudge[1] * by).box })) }, `nudge-${element.id}`)
    }
  }
  const dialog = useModal(onKey)
  const panel = { draft, edit, view, theme }
  return (
    <dialog ref={dialog} tabIndex={-1} className="slide-editor designer" aria-label={theme ? 'Edit theme' : 'Design slide'}
      onCancel={(event) => event.preventDefault()}>
      <header>
        <h2>{title}</h2>
        {head}
        {view.onAir && <LiveStrip view={view} />}
      </header>
      <div className="design-tools" role="toolbar" aria-label="Design">
        <span className="mute">Add</span>
        {ADD.map(([kind, name]) => <button key={kind} type="button" className="btn" disabled={elements.length >= MAX_ELEMENTS} onClick={() => add(kind)}>{name}</button>)}
        <span className="design-gap" />
        <button type="button" className="btn" disabled={!history.past.length} title="⌘Z" onClick={() => step(undo)}>Undo</button>
        <button type="button" className="btn" disabled={!history.future.length} title="⇧⌘Z" onClick={() => step(redo)}>Redo</button>
        <span className="grow" />
        {!theme && view.themes.length > 0 && (
          <select className="btn" aria-label="Theme" value={view.themes.some((t) => t.id === draft.themeId) ? draft.themeId : ''} onChange={(event) => pickTheme(event.currentTarget.value)}>
            <option value="" disabled>Use a theme…</option>
            {view.themes.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
          </select>
        )}
        <div className="design-choice" role="group" aria-label="Screen shape">
          {(['16:9', '4:3'] as const).map((one) => <button key={one} type="button" aria-pressed={one === shape} onClick={() => setShape(one)}>{one}</button>)}
        </div>
      </div>
      <div className="design-body">
        <DesignCanvas snapshot={snapshot} label={drawnText(shownElements, shownWords).join('\n') || 'Empty slide'} elements={elements} emptyOf={emptyOf}
          selected={selected} shape={shape} live={live} onSelect={setSelected} onChange={(next, tag) => edit({ elements: next }, tag)} />
        <aside className="design-panel" aria-label="Settings">
          {element ? <ElementPanel key={element.id} {...panel} element={element} fonts={fonts} select={setSelected} /> : <FillIn {...panel} />}
        </aside>
      </div>
      <div className="editor-notes">
        {error && <span role="alert" className="warn-text">{error}</span>}
        {problems.map((problem) => <span key={problem} className="warn-text">{problem}</span>)}
        {live && <span className="on-screen-note">This slide is on screen. The audience sees your changes when you choose {saveLabel}.</span>}
      </div>
      <footer>
        {asking === 'discard' ? (
          <>
            <strong className="grow" role="alert">Discard your changes?</strong>
            <button type="button" className="btn" onClick={() => setAsking(null)}>Keep editing</button>
            <button type="button" className="btn destructive" onClick={onClose}>Discard</button>
          </>
        ) : asking === 'theme' ? (
          <form className="design-save" onSubmit={(event) => {
            event.preventDefault()
            void saveAsTheme()
          }}>
            <input autoFocus required aria-label="Theme name" placeholder="Theme name" maxLength={MAX_THEME_NAME} value={themeName} onChange={(event) => setThemeName(event.currentTarget.value)} />
            <span className="mute grow">Keeps the look, not this slide’s words.</span>
            <button type="button" className="btn" onClick={() => setAsking(null)}>Cancel</button>
            <button type="submit" className="btn primary">Save theme</button>
          </form>
        ) : (
          <>
            {!theme && <button type="button" className="btn" disabled={!elements.length} onClick={() => setAsking('theme')}>Save as a theme…</button>}
            {foot}
            <span className="grow" />
            <button type="button" className="btn" onClick={leave}>Cancel</button>
            <button type="button" className={`btn ${live && dirty ? 'update-live' : 'primary'}`} title="⌘Enter" disabled={busy} onClick={() => void save()}>{live && dirty ? saveLabel : 'Save'}</button>
          </>
        )}
      </footer>
    </dialog>
  )
}

export function SlideDesigner({ view, item, slide, onClose, say }: { view: ControlView; item: ItemView; slide: SectionView['slides'][number]; onClose: () => void; say: Say }) {
  // What the slide was when the designer opened, so unchanged words are saved exactly as they were.
  const [before] = useState(slide)
  const [first] = useState((): DesignDraft => {
    const style = slide.thumb.layers.find((l) => l.kind === 'slide')?.style ?? BUILT_IN_STYLE
    const { design } = slide
    return { elements: design?.elements ?? plainDesign(style), words: slide.lines.join('\n'), background: slide.background, ...(design?.themeId !== undefined && { themeId: design.themeId }) }
  })
  const live = view.onAir && view.onScreen?.itemId === item.id && view.onScreen.slideId === slide.id
  const save = async ({ elements, words, background, themeId }: DesignDraft) => {
    const lines = linesToSave(words, before.lines)
    if (!lines.some((line) => line.trim())) return 'Type the words for this slide.'
    // Untouched, a plain slide's text box is no design: it goes on following the lyric style.
    const plain = !before.design && themeId === undefined && JSON.stringify(elements) === JSON.stringify(first.elements)
    const design = plain || !elements.length ? null : { elements, ...(themeId !== undefined && { themeId }) }
    const result: ActionResult | null = await act({ type: 'set_slide_design', itemId: item.id, slideId: slide.id, lines, design, background, ...(live && { updateScreen: true }) })
    return failure(result)
  }
  return <Designer view={view} title={`Design slide · ${item.title}`} first={first} theme={false} behind={item.background} live={live}
    saveLabel="Save and update screen" onSave={save} onClose={onClose} say={say} />
}

export function ThemeEditor({ view, theme, onClose, say }: { view: ControlView; theme: ThemeDraft; onClose: () => void; say: Say }) {
  const [name, setName] = useState(theme.name)
  const [update, setUpdate] = useState(true)
  const { id } = theme
  const saved = view.themes.find((t) => t.id === id)
  const slides = view.items.flatMap((item) => item.sections.flatMap((s) => s.slides))
  const uses = saved ? slides.filter((slide) => follows(slide, saved)).length : 0
  const save = async ({ elements, background }: DesignDraft) => {
    if (!elements.length) return 'Add something to the theme first.'
    const problem = failure(await act({ type: 'save_theme', ...(id !== undefined && { id }), name, elements, background, updateSlides: update && uses > 0 }), 'Could not save the theme. Try again.')
    if (!problem && id === undefined) say(`Saved the theme ${name.trim()}`)
    return problem
  }
  const [first] = useState((): DesignDraft => ({ elements: theme.elements, words: '', background: theme.background ?? null }))
  return <Designer view={view} title="Theme" theme behind={view.defaultBackground.spec} live={false} saveLabel="Save" onSave={save} onClose={onClose}
    first={first} renamed={name !== theme.name || id === undefined}
    head={<input className="design-name" aria-label="Theme name" placeholder="Theme name" maxLength={MAX_THEME_NAME} value={name} onChange={(event) => setName(event.currentTarget.value)} />}
    foot={uses > 0 && (
      <label className="library-choice">
        <input type="checkbox" checked={update} onChange={(event) => setUpdate(event.currentTarget.checked)} />
        Also update the {uses === 1 ? 'slide' : `${uses} slides`} that use{uses === 1 ? 's' : ''} it{view.onAir && ', except the one on screen'}
      </label>
    )} />
}
