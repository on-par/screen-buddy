// The right-click menu on a slide, and Edit text: a small editor beside the slide. Both sit in the top layer.
import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react'
import { isChanged, likeOf, linesToSave, replaceSlide, draftOf, changesIn } from '../../shared/slide-draft'
import type { ControlView, ItemView } from '../../shared/view'
import { act } from './parts'
import { SpellTextarea } from './spelling/SpellField'
import { failure, LibraryChoice, repeats, SlideEditor } from './SlideEditor'
import { SlideDesigner, ThemeEditor, type ThemeDraft } from './DesignEditor'
import { ThemePicker } from './ThemePicker'
import './slides.css'

/** What is open for a slide: its menu or its text at a point in the window, or the editor. */
export type SlideTool =
  | { kind: 'menu' | 'text'; itemId: string; slideId: string; x: number; y: number }
  | { kind: 'editor'; itemId: string; slideId: string | null; addAfter?: boolean }
  | { kind: 'design'; itemId: string; slideId: string }
  /** The themes, for these slides of an item; with no item, to add a slide made from one. */
  | { kind: 'themes'; itemId: string | null; slideIds: string[]; themeId?: string }
  | { kind: 'theme'; theme: ThemeDraft; back: SlideTool }

export type Say = (text: string, undo?: boolean) => void

/** A dialog at a point, moved to stay inside the window. A click outside it or Esc closes it. */
function AtPoint({ x, y, label, className, onClose, children }: { x: number; y: number; label: string; className: string; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const dialog = ref.current
    if (!dialog) return undefined
    dialog.showModal()
    dialog.style.left = `${Math.max(8, Math.min(x, window.innerWidth - dialog.offsetWidth - 8))}px`
    dialog.style.top = `${Math.max(8, Math.min(y, window.innerHeight - dialog.offsetHeight - 8))}px`
    return () => dialog.close()
  }, [x, y])
  return (
    <dialog ref={ref} aria-label={label} className={`at-point ${className}`}
      onCancel={(event) => { event.preventDefault(); onClose() }}
      onMouseDown={(event) => { if (event.target === event.currentTarget) onClose() }}
      onContextMenu={(event) => { event.preventDefault(); if (event.target === event.currentTarget) onClose() }}>
      {children}
    </dialog>
  )
}

function moveFocus(event: KeyboardEvent<HTMLElement>): void {
  const step = { ArrowDown: 1, ArrowUp: -1 }[event.key]
  if (!step) return
  event.preventDefault()
  const items = [...event.currentTarget.querySelectorAll<HTMLButtonElement>('button:not(:disabled)')]
  const at = items.findIndex((b) => b === document.activeElement)
  // Nothing is focused when the menu opens: ↓ goes to the first choice, ↑ to the last.
  items[at < 0 && step < 0 ? items.length - 1 : (at + step + items.length) % items.length]?.focus()
}

function SlideMenu({ item, slideId, live, x, y, open, onClose, say }: { item: ItemView; slideId: string; live: boolean; x: number; y: number; open: (tool: SlideTool) => void; onClose: () => void; say: Say }) {
  const change = (done: string, slides: Parameters<typeof replaceSlide>[2]) => {
    onClose()
    const sections = changesIn(item.sections, replaceSlide(draftOf(item.sections), slideId, slides))
    void act({ type: 'edit_slides', itemId: item.id, sections }).then((result) => {
      const error = failure(result)
      say(error ?? done, !error)
    })
  }
  const only = item.sections.reduce((n, s) => n + s.slides.length, 0) === 1
  return (
    <AtPoint x={x} y={y} label="Slide menu" className="slide-menu" onClose={onClose}>
      <div role="menu" aria-label="Slide" tabIndex={-1} onKeyDown={moveFocus}>
        <button type="button" role="menuitem" onClick={() => open({ kind: 'text', itemId: item.id, slideId, x, y })}>Edit text</button>
        <button type="button" role="menuitem" onClick={() => open({ kind: 'editor', itemId: item.id, slideId })}>Edit slides…</button>
        <button type="button" role="menuitem" onClick={() => open({ kind: 'design', itemId: item.id, slideId })}>Design slide…</button>
        <button type="button" role="menuitem" onClick={() => open({ kind: 'themes', itemId: item.id, slideIds: [slideId] })}>Use a theme…</button>
        <hr />
        <button type="button" role="menuitem" onClick={() => open({ kind: 'editor', itemId: item.id, slideId, addAfter: true })}>New slide after</button>
        <button type="button" role="menuitem" onClick={() => change('Slide duplicated', (slide) => [slide, { key: 'copy', text: slide.text, ...likeOf(slide) }])}>Duplicate</button>
        <button type="button" role="menuitem" className="danger" disabled={live || only}
          onClick={() => change('Slide deleted', () => [])}>
          Delete{live ? <small>On screen now</small> : only && <small>Only slide</small>}
        </button>
      </div>
    </AtPoint>
  )
}

function QuickEdit({ item, slideId, live, x, y, onClose }: { item: ItemView; slideId: string; live: boolean; x: number; y: number; onClose: () => void }) {
  const section = item.sections.find((s) => s.slides.some((slide) => slide.id === slideId))
  const before = section?.slides.find((s) => s.id === slideId)?.lines
  const [text, setText] = useState(() => before?.join('\n') ?? '')
  const [library, setLibrary] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const times = repeats(item, section?.id)
  const updatesScreen = live && isChanged(text, before)
  const save = async () => {
    const result = await act({ type: 'update_slide', scope: library ? 'library' : 'service', itemId: item.id, slideId, lines: linesToSave(text, before) })
    const problem = failure(result)
    if (problem) setError(problem)
    else onClose()
  }
  return (
    <AtPoint x={x} y={y} label="Edit text" className="quick-edit" onClose={onClose}>
      <SpellTextarea aria-label="Slide text" autoFocus rows={5} value={text}
        onFocus={(event) => event.target.setSelectionRange(text.length, text.length)}
        onChange={(event) => { setError(null); setText(event.target.value) }}
        onKeyDown={(event) => { if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) void save() }} />
      {live && <span className="on-screen-note">On screen now. The audience sees the change when you update.</span>}
      {times > 1 && <span className="mute">{section?.name} comes up {times} times. This changes each one.</span>}
      {item.kind === 'song' && <LibraryChoice checked={library} onChange={setLibrary} />}
      {error && <span role="alert" className="warn-text">{error}</span>}
      <div className="buttons">
        <button type="button" className="btn" onClick={onClose}>Cancel</button>
        <button type="button" className={`btn ${updatesScreen ? 'update-live' : 'primary'}`} title="⌘Enter" onClick={() => void save()}>
          {updatesScreen ? 'Update screen' : 'Save'}
        </button>
      </div>
    </AtPoint>
  )
}

export function SlideTools({ tool, view, setTool, onBuild, onAdded, say }: { tool: SlideTool; view: ControlView; setTool: (tool: SlideTool | null) => void; onBuild: () => void; onAdded: () => void; say: Say }) {
  if (tool.kind === 'theme') return <ThemeEditor view={view} theme={tool.theme} onClose={() => setTool(tool.back)} say={say} />
  const item = view.items.find((i) => i.id === tool.itemId)
  const slides = item?.sections.flatMap((s) => s.slides) ?? []
  const close = () => setTool(null)
  if (tool.kind === 'themes') {
    return <ThemePicker key={tool.itemId} view={view} item={item} start={tool} onClose={close} onAdded={onAdded} say={say}
      onEdit={(theme, slideIds) => setTool({ kind: 'theme', theme, back: { ...tool, slideIds, ...(theme.id !== undefined && { themeId: theme.id }) } })} />
  }
  if (!item || !slides.length) return null
  if (tool.kind === 'editor') {
    return <SlideEditor view={view} item={item} start={tool.slideId} addAfter={tool.addAfter === true} onClose={close} onBuild={onBuild}
      onDesign={(slideId) => setTool({ kind: 'design', itemId: item.id, slideId })} />
  }
  const slide = slides.find((s) => s.id === tool.slideId)
  if (!slide) return null
  if (tool.kind === 'design') return <SlideDesigner key={slide.id} view={view} item={item} slide={slide} onClose={close} say={say} />
  const props = { item, slideId: tool.slideId, x: tool.x, y: tool.y, live: view.onAir && view.onScreen?.slideId === tool.slideId, onClose: close }
  return tool.kind === 'menu' ? <SlideMenu {...props} open={setTool} say={say} /> : <QuickEdit {...props} />
}
