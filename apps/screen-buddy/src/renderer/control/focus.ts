import { useLayoutEffect, useState, type RefObject } from 'react'

/** When `ref`'s element goes away with the focus inside it, focus returns to the control that had it before. */
export function useReturnFocus(ref: RefObject<HTMLElement | null>): void {
  const [opener] = useState(() => document.activeElement)
  useLayoutEffect(() => {
    const element = ref.current
    // After React has removed the element (it stays put in a StrictMode rehearsal of this cleanup).
    return () => queueMicrotask(() => {
      if (element?.isConnected || document.activeElement !== document.body) return
      if (opener instanceof HTMLElement && opener.isConnected) opener.focus()
    })
  }, [ref, opener])
}
