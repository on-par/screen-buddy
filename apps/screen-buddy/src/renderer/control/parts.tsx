// Small shared pieces of the control window: the action door, popovers and the display list.
import { useEffect, useRef, useState, type ReactNode } from 'react'
import type { Action, ActionResult } from '../../shared/model'
import type { DisplayView } from '../../shared/view'
import { warn } from '../../shared/warn'

/**
 * Sends an action to the show. Every change goes through here and the main process's action layer.
 * If the send itself fails, logs one warn line (the action type and the error code) and answers null.
 */
export const act = (action: Action): Promise<ActionResult | null> =>
  window.buddy.act(action).catch((error: unknown) => {
    warn(`act ${action.type}`, error)
    return null
  })

/** Ticks while media is live so the time remaining counts down. */
export function useNow(active: boolean): number {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    if (!active) return undefined
    const timer = setInterval(() => setNow(Date.now()), 250)
    return () => clearInterval(timer)
  }, [active])
  return now
}

/** A small popover that closes on Esc or a click outside it. */
export function Popover({ onClose, className = '', label, children }: { onClose: () => void; className?: string; label: string; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const outside = (event: MouseEvent) => {
      if (!(event.target instanceof Node) || !ref.current?.parentElement?.contains(event.target)) onClose()
    }
    const escape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      event.stopImmediatePropagation()
      onClose()
    }
    document.addEventListener('mousedown', outside)
    window.addEventListener('keydown', escape, true)
    return () => {
      document.removeEventListener('mousedown', outside)
      window.removeEventListener('keydown', escape, true)
    }
  }, [onClose])
  return (
    <div ref={ref} role="dialog" aria-label={label} className={`popover panel ${className}`}>
      {children}
    </div>
  )
}

/** One row per display a screen may use; rows used by another screen are disabled ("Used by Main"). */
export function DisplayRows({ displays, onPick, currentScreen }: { displays: DisplayView[]; onPick: (id: string) => void; currentScreen?: string }) {
  return displays.map((d) => {
    const usedBy = d.usedBy === currentScreen ? null : d.usedBy
    return (
      <button key={d.id} type="button" className="row" disabled={usedBy !== null} onClick={() => onPick(d.id)}>
        <span>{d.label}</span>
        <small>{usedBy ? `Used by ${usedBy}` : d.size}</small>
      </button>
    )
  })
}

/** Plays the shake animation once each time `trigger` changes to a new value. */
export function useShake(): [boolean, () => void] {
  const [shaking, setShaking] = useState(false)
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined)
  const shake = () => {
    setShaking(false)
    requestAnimationFrame(() => setShaking(true))
    clearTimeout(timer.current)
    timer.current = setTimeout(() => setShaking(false), 450)
  }
  return [shaking, shake]
}
