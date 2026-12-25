// Small shared pieces of the assistant panel: icons, tags and the live countdown.
import { useEffect, useState, type MouseEvent, type ReactNode } from 'react'
import type { ActorKind } from '../../../shared/assistant'

const PATHS = {
  assistant: 'M12 3l2.2 6.1L20 12l-5.8 2.9L12 21l-2.2-6.1L4 12l5.8-2.9z',
  client: 'M9 7V3M15 7V3M6 7h12v4a6 6 0 0 1-12 0zM12 17v4',
  operator: 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4 21a8 8 0 0 1 16 0',
  check: 'M5 12.5l4.5 4.5L19 7.5',
  cross: 'M6 6l12 12M18 6L6 18',
  clock: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM12 7v5l3 2',
} satisfies Record<ActorKind, string> & Record<string, string>

export const Icon = ({ name, size = 14 }: { name: keyof typeof PATHS; size?: number }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d={PATHS[name]} />
  </svg>
)

export const Spinner = () => <span className="as-spinner" aria-hidden="true" />

export const Tag = ({ tone = '', children }: { tone?: string; children: ReactNode }) => <span className={`as-tag ${tone}`}>{children}</span>

/** Seconds left until a moment on the real clock, kept current while shown. */
export function useSecondsLeft(until: number): number {
  const [now, setNow] = useState(Date.now)
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 250)
    return () => clearInterval(timer)
  }, [])
  return Math.max(0, Math.ceil((until - now) / 1000))
}

/** After a pointer click no button keeps focus, so the operator's next Space moves the show and not the button. */
export function releaseFocus(event: MouseEvent): void {
  if (event.detail > 0 && event.target instanceof Element) event.target.closest<HTMLElement>('button, summary')?.blur()
}
