// Add scripture: type a reference, preview its slides, add them. Main finds and splits the passage; nothing here goes live.
import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import type { Snapshot } from '../../shared/model'
import { TRANSLATION, type Passage } from '../../shared/passage'
import { resolveStyle } from '../../shared/style'
import type { ControlView } from '../../shared/view'
import { warn } from '../../shared/warn'
import { act } from './parts'
import { Preview } from './Preview'
import './notes.css'
import './scripture.css'

export function ScripturePicker({ view, onClose }: { view: ControlView; onClose: () => void }) {
  const [reference, setReference] = useState('')
  const [passage, setPassage] = useState<Passage | null>(null)
  const [error, setError] = useState('')
  const typed = useRef('')
  useEffect(() => {
    const escape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      event.stopImmediatePropagation()
      onClose()
    }
    window.addEventListener('keydown', escape, true)
    return () => window.removeEventListener('keydown', escape, true)
  }, [onClose])
  const find = async () => {
    const found = await window.scripture.find(reference).catch((reason: unknown) => {
      warn('scripture-find', reason)
      return 'Could not look up that passage.'
    })
    // The reference changed while main was looking: this answer is for the old one.
    if (typed.current !== reference) return
    setPassage(typeof found === 'string' ? null : found)
    setError(typeof found === 'string' ? found : '')
  }
  const add = async () => {
    const result = await act({ type: 'add_scripture', reference })
    if (result?.ok) onClose()
    else setError(result?.error ?? 'Could not add that passage.')
  }
  const thumb = (lines: string[]): Snapshot => ({
    layers: [
      { kind: 'background', ...view.defaultBackground.spec, opacity: 1 },
      { kind: 'slide', lines, opacity: 1, style: resolveStyle(view.serviceStyle ?? undefined, view.appStyle) },
    ],
    transition: { kind: 'cut' },
    at: 0,
  })
  const count = passage?.slides.length ?? 0
  // Outside the service column, whose stacking level would keep the box under the cue rail.
  return createPortal(
    <div className="notes-scrim">
      <div role="dialog" aria-label="Add scripture" className="import-box scripture-box panel">
        <header>
          <h2>Add scripture</h2>
          <span className="mute">{TRANSLATION.name} ({TRANSLATION.id})</span>
        </header>
        <form onSubmit={(event) => {
          event.preventDefault()
          void find()
        }}>
          <input aria-label="Reference" autoFocus placeholder="John 3:16-18" value={reference} onChange={(event) => {
            typed.current = event.target.value
            setReference(event.target.value)
            setPassage(null)
            setError('')
          }} />
          <button type="submit" className="btn">Preview</button>
        </form>
        {error && <p role="alert" className="warn-text">{error}</p>}
        {passage && (
          <ol className="scripture-slides" aria-label={passage.title}>
            {passage.slides.map((slide, n) => (
              <li key={n}><Preview snapshot={thumb(slide.lines)} label={slide.lines.join('\n')} /></li>
            ))}
          </ol>
        )}
        <div className="buttons">
          <button type="button" className="btn" onClick={onClose}>Cancel</button>
          <button type="button" className="btn primary" disabled={!passage} onClick={() => void add()}>
            {passage ? `Add ${count} ${count === 1 ? 'slide' : 'slides'} to service` : 'Add to service'}
          </button>
        </div>
      </div>
    </div>,
    document.body,
  )
}
