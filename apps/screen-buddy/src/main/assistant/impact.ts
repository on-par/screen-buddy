// What the room sees, worked out from the state alone: used to tell the operator which screens an action changes, and
// to catch an edit that would reach a live screen.
import type { Item } from '../../shared/model'
import { stepCue } from '../cues'
import { startItemId } from '../groups'
import { backgroundFor, endOfCue } from '../media/media-show'
import { joinNames, rehearseMacro, statusOf, type ShowState } from '../show'
import { snapshotOf } from '../snapshot'
import { screenSnapshot } from '../stage'

/** What each open output shows, by screen id. Empty off air. */
function pictures(state: ShowState): Map<string, string> {
  const shown = new Map<string, string>()
  if (!state.onAir) return shown
  const full = snapshotOf(state.service, 0, state.appStyle, state.video)
  const next = stepCue(state.service, startItemId(state), 1)
  for (const screen of state.screens) {
    const status = statusOf(screen, state)
    if (status !== 'live' && status !== 'opening') continue
    const { layers, stage } = screenSnapshot(state, full, next, screen)
    shown.set(screen.id, JSON.stringify([layers, stage, screen.target]))
  }
  return shown
}

/** Names of the screens that look different after than before. */
function screensChanged(before: ShowState, after: ShowState): string[] {
  const was = pictures(before)
  const is = pictures(after)
  return [...new Set([...before.screens, ...after.screens].filter((s) => was.get(s.id) !== is.get(s.id)).map((s) => s.name))]
}

/** What goes on screen by itself when the playing video ends: the next cue with its background, or an armed macro's picture. */
function upNext(state: ShowState): string | null {
  if (!state.onAir || !state.video) return null
  const { itemId } = state.video
  const end = endOfCue(state.service, state.video)
  const macro = end !== 'loop' && state.macros.armed && state.service.macros?.find((m) => m.trigger?.on === 'media_ended' && m.trigger.itemId === itemId)
  if (macro) {
    const { ok, snapshot } = rehearseMacro(state, macro, 0)
    if (ok) return JSON.stringify(snapshot.layers.filter((l) => l.kind !== 'lowerThird' && l.kind !== 'overlay'))
  }
  if (end !== 'advance') return null
  const cue = stepCue(state.service, startItemId(state), 1)
  if (!cue) return null
  const item = state.service.items.find((i) => i.id === cue.itemId)
  return JSON.stringify([cue.slide, backgroundFor(state.service, item, cue.slide)])
}

/** What the room would see or hear differently, as plain sentences. Empty when nothing changes. */
export function effects(before: ShowState, after: ShowState): string[] {
  const names = screensChanged(before, after)
  return [
    ...(names.length ? [`${joinNames(names)} ${names.length === 1 ? 'changes' : 'change'}.`] : []),
    // A sound cue and the music under the slides draw nothing, so what plays is compared by itself.
    ...(before.onAir && JSON.stringify([before.video, before.music]) !== JSON.stringify([after.video, after.music]) ? ['What is playing changes.'] : []),
    ...(before.video === after.video && upNext(before) !== upNext(after) ? ['The cue that follows this video by itself changes.'] : []),
  ]
}

const slidesOf = (item: Item | undefined): string[] =>
  item?.kind === 'song' || item?.kind === 'text' ? item.sections.flatMap((s) => s.slides.map((slide) => slide.content.lines.join('\n'))) : []

// Slide by slide while they line up. Split differently, both are shown whole, so a new order or a repeat can't hide.
const only = (mine: readonly string[], other: readonly string[]) => (mine.length === other.length ? mine.filter((text, n) => text !== other[n]) : mine)

/** The words an edit takes away and puts in, one text per slide, for the operator to read before Apply. */
export function slidesChanged(before: ShowState, after: ShowState): { before: string[]; after: string[] } {
  const was = before.service.items.filter((i) => !after.service.items.includes(i))
  const is = after.service.items.filter((i) => !before.service.items.includes(i))
  const pairs = [...new Set([...was, ...is].map((i) => i.id))].map((id) => [slidesOf(was.find((i) => i.id === id)), slidesOf(is.find((i) => i.id === id))] as const)
  return { before: pairs.flatMap(([a, b]) => only(a, b)), after: pairs.flatMap(([a, b]) => only(b, a)) }
}

/** What a waiting card rests on: if any of this changes, the card no longer describes what would happen (spec 11.5). */
export function stamp(state: ShowState): string {
  const { service, screens, onAir, documentId } = state
  return JSON.stringify([
    documentId, onAir, service.live, service.layers, service.transition,
    screens.map((s) => {
      const status = statusOf(s, state)
      // An output that finishes opening is the same screen.
      return [s.id, s.name, s.layout, s.target, status === 'opening' ? 'live' : status]
    }),
  ])
}
