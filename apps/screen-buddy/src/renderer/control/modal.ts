import { useEffect, useRef, type RefObject } from 'react'

/**
 * Opens a dialog over the whole window and hands it every key first, wherever the focus is: a button that goes away
 * takes the focus with it, and Esc must still close the dialog rather than clear the screens.
 */
export function useModal(onKey: (event: KeyboardEvent) => void): RefObject<HTMLDialogElement | null> {
  const dialog = useRef<HTMLDialogElement>(null)
  const latest = useRef(onKey)
  useEffect(() => {
    latest.current = onKey
  })
  useEffect(() => {
    dialog.current?.showModal()
    const listen = (event: KeyboardEvent) => latest.current(event)
    window.addEventListener('keydown', listen, true)
    return () => window.removeEventListener('keydown', listen, true)
  }, [])
  return dialog
}

/** Ends a key's trip here. */
export function takeKey(event: KeyboardEvent): void {
  event.preventDefault()
  event.stopImmediatePropagation()
}
