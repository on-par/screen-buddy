import { useEffect, useRef } from 'react'
import { hint, isHelpKey, SHORTCUTS } from '../../shared/shortcuts'
import './shortcuts.css'

/** Typing a question mark into a field is only ever typing. */
const isTyping = (target: EventTarget | null): boolean =>
  target instanceof HTMLElement && (target.isContentEditable || target.matches('input:not([type="range"]), textarea, select'))

/** Opens the list, unless another panel or question is open: that comes first. */
export function openShortcuts(): boolean {
  if (document.querySelector('[role="dialog"], dialog[open]')) return false
  const dialog = document.querySelector<HTMLDialogElement>('dialog.shortcuts')
  dialog?.showModal()
  return dialog !== null
}

/** The ? button and the list of keyboard shortcuts. A modal dialog: Esc closes it, never the show, and focus goes back. */
export function ShortcutsHelp() {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (!isHelpKey(event) || event.repeat || isTyping(event.target)) return
      const dialog = ref.current
      if (dialog?.open) dialog.close()
      else if (!openShortcuts()) return
      event.preventDefault()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])
  return (
    <>
      <button type="button" className="btn help-button" aria-haspopup="dialog" aria-label="Keyboard shortcuts" title={hint('help')}
        onClick={() => ref.current?.showModal()}>?</button>
      <dialog ref={ref} className="shortcuts" aria-labelledby="shortcuts-title"
        onClick={(event) => {
          // Only the backdrop is the dialog itself: the sheet inside fills the rest.
          if (event.target === event.currentTarget) event.currentTarget.close()
        }}>
        <div className="shortcuts-sheet">
          <header>
            <h2 id="shortcuts-title">Keyboard shortcuts</h2>
            <button type="button" className="btn" onClick={() => ref.current?.close()}>Close</button>
          </header>
          <div className="shortcuts-groups">
            {SHORTCUTS.map((group) => (
              <section key={group.title}>
                <h3>{group.title}</h3>
                <dl>
                  {group.items.map((item) => (
                    <div key={item.id} data-shortcut={item.id}>
                      <dt>{item.does}</dt>
                      <dd>{item.keys.map((key) => <kbd key={key} className="kbd">{key}</kbd>)}</dd>
                    </div>
                  ))}
                </dl>
              </section>
            ))}
          </div>
          <p>Black and Logo cover the audience screens. Press the same key again to bring your slide back. Stage screens keep the words.</p>
          <p>Go Live and End show are always a click, so a stray key can never start or stop the show.</p>
          <p>While a panel is open, Esc closes the panel and leaves your screens alone. Single keys do nothing while you type.</p>
        </div>
      </dialog>
    </>
  )
}
