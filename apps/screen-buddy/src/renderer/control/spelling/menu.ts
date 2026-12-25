// The word menu's state and keys (spec 12.2). The field keeps the focus while the menu is open: slide editors save when
// they lose it. So the menu's keys are caught here, before any other shortcut or dialog sees them. Opened from a Check
// service row there is no field, and the menu has the focus.
import { useSyncExternalStore } from 'react'
import { warn } from '../../../shared/warn'

export interface MenuTarget {
  word: string
  x: number
  y: number
  /** The menu is drawn in here: the open dialog, or the page. */
  within: HTMLElement
  field?: HTMLElement
  pick(replacement: string): void
}

export interface MenuState extends MenuTarget {
  /** Best first; null while they are looked up. */
  suggestions: string[] | null
  active: number
}

let state: MenuState | null = null
const listeners = new Set<() => void>()
const set = (next: MenuState | null) => {
  state = next
  for (const listener of listeners) listener()
}

export const useSpellMenu = (): MenuState | null =>
  useSyncExternalStore((listener) => {
    listeners.add(listener)
    return () => listeners.delete(listener)
  }, () => state)

export const closeSpellMenu = (): void => {
  if (state) set(null)
}

export function openSpellMenu(target: MenuTarget): void {
  const opened: MenuState = { ...target, suggestions: null, active: 0 }
  set(opened)
  window.spelling.suggest(target.word).then(
    (suggestions) => { if (state?.word === target.word && state.pick === target.pick) set({ ...state, suggestions }) },
    (error: unknown) => {
      warn('spelling-suggest', error)
      if (state?.pick === target.pick) set({ ...state, suggestions: [] })
    },
  )
}

/** Runs a menu item: closes the menu first, so what it does meets no open menu. */
export function choose(run: () => void): void {
  closeSpellMenu()
  run()
}

const failed = (error: unknown) => warn('spelling-word', error)

/** The menu's items under the suggestions, in order. */
export function wordActions({ word }: MenuTarget): { label: string; run: () => void }[] {
  return [
    { label: 'Ignore', run: () => void window.spelling.ignore(word).catch(failed) },
    { label: 'Ignore in this service', run: () => void window.buddy.act({ type: 'ignore_word', word }).catch(failed) },
    { label: 'Add to dictionary', run: () => void window.spelling.add(word).catch(failed) },
  ]
}

export const menuRuns = (menu: MenuState): (() => void)[] => [
  ...(menu.suggestions ?? []).map((suggestion) => () => menu.pick(suggestion)),
  ...wordActions(menu).map(({ run }) => run),
]

window.addEventListener('keydown', (event) => {
  if (!state) return
  const runs = menuRuns(state)
  const step = event.key === 'ArrowDown' ? 1 : event.key === 'ArrowUp' ? -1 : 0
  if (step) set({ ...state, active: (state.active + step + runs.length) % runs.length })
  else if (event.key === 'Enter' || (event.key === ' ' && !state.field)) {
    // Not before the suggestions are in: Return must pick the best one, never Ignore.
    const run = state.suggestions && runs[state.active]
    if (run) choose(run)
  } else {
    const { field } = state
    closeSpellMenu()
    // Typing goes on in the field. Without one, a plain key only closes the menu: it must never take a cue or clear a layer.
    if (event.key !== 'Escape' && (field || event.metaKey || event.key === 'Tab')) return
  }
  event.preventDefault()
  event.stopImmediatePropagation()
}, true)
