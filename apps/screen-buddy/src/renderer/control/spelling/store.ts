// What main says about spelling, for the page. One subscription for the whole window: the preload has no way to unsubscribe.
import { useSyncExternalStore } from 'react'
import type { SpellingView } from '../../../shared/spelling'
import { warn } from '../../../shared/warn'

let current: SpellingView | null = null
const listeners = new Set<() => void>()
const receive = (view: SpellingView) => {
  current = view
  for (const listener of listeners) listener()
}
window.spelling.onChange(receive)
void window.spelling.view().then((view) => { if (!current) receive(view) }, (error: unknown) => warn('spelling-view', error))

/** Hears every change that can make an underline wrong: settings, dictionaries, ignored words. */
export function onSpelling(listener: () => void): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}
/** Whether to underline while typing. */
export const underlining = (): boolean => current?.enabled === true && current.unavailable === null
export const useSpelling = (): SpellingView | null => useSyncExternalStore(onSpelling, () => current)
