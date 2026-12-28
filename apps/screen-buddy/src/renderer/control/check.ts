// What Check service found, for the page (spec 12.5), and measuring slide text or looking for fonts when main asks. One subscription for the
// whole window: the preload has no way to unsubscribe.
import { useSyncExternalStore } from 'react'
import type { CheckView, FitQuestion } from '../../shared/check-service'
import { fontLoadKey } from '../../shared/style'
import { warn } from '../../shared/warn'
import { designTooLong, textTooLong } from '../compositor'
import { hasFont } from './fonts'

let current: CheckView | null = null
const listeners = new Set<() => void>()
const receive = (view: CheckView) => {
  current = view
  for (const listener of listeners) listener()
}
window.check.onView(receive)
void window.check.view().then((view) => { if (!current) receive(view) }, (error: unknown) => warn('check-view', error))

const subscribe = (listener: () => void) => {
  listeners.add(listener)
  return () => listeners.delete(listener)
}
export const useCheck = (): CheckView | null => useSyncExternalStore(subscribe, () => current)

export const runCheck = (): void => void window.check.run().catch((error: unknown) => warn('check-run', error))

/** Measures with the outputs' own text code, so the answer is what the screens will do. */
async function measure({ id, slides }: FitQuestion): Promise<void> {
  const fonts = [...new Set(slides.flatMap(({ style, design }) =>
    (design ? design.flatMap((e) => (e.kind === 'text' ? [e.style.font] : [])) : [style.font]).map(fontLoadKey)))]
  // A font that can't load draws in the fallback on the screens too.
  await Promise.all(fonts.map((key) => document.fonts.load(key).catch((error: unknown) => warn('check-font', error))))
  window.check.answered(id, slides.map(({ lines, style, design }) => (design ? designTooLong(design, lines) : textTooLong(lines, style))))
}
window.check.onMeasure((question) => void measure(question).catch((error: unknown) => warn('check-measure', error)))

window.check.onFonts(({ id, families }) => {
  const ctx = document.createElement('canvas').getContext('2d')
  if (ctx) window.check.answered(id, families.map((family) => !hasFont(family, ctx)))
  else console.warn('[screen-buddy] check-fonts failed code=NO_2D_CONTEXT')
})
