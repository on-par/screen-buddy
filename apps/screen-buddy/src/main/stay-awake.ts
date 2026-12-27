import type { Show } from './outputs'

/** What has to be held off now. The display case also keeps the Mac itself awake. */
export type Blocker = 'prevent-display-sleep' | 'prevent-app-suspension'

/**
 * Live: the screens must not sleep and no screensaver may start. Otherwise a Mac that falls asleep misses its
 * schedule: it stays awake, with its display free to sleep, while Auto is on and something is coming up.
 */
export function blockerNeeded(show: Pick<Show, 'state' | 'view'>): Blocker | null {
  const { onAir, macros } = show.state()
  if (onAir) return 'prevent-display-sleep'
  return macros.armed && show.view().schedule.some((entry) => entry.next) ? 'prevent-app-suspension' : null
}
