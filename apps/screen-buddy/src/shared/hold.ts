// Black and Logo: what the audience sees instead of the show while the operator holds it. The show itself does not
// change, so letting go brings back the current cue as it is by then.
import type { FileRef } from './media'
import type { Action, Snapshot, SnapshotLayer } from './model'

export type Hold = 'black' | 'logo'
/** The image file the Logo hold shows. */
export type Logo = FileRef

/** Holds the audience on Black or Logo, or lets go when it is already there. */
export const toggleHold = (hold: Hold, current: Hold | null): Action => ({ type: 'set_hold', hold: current === hold ? null : hold })

/** The picture to draw: the snapshot itself, or what holds it. */
export function drawn(snapshot: Snapshot): Snapshot {
  if (!snapshot.hold) return snapshot
  return { ...snapshot, layers: snapshot.hold === 'logo' && snapshot.logo ? [snapshot.logo] : [] }
}

/** Every layer to keep loaded: the show behind a hold, and the logo before it is asked for, so neither ever flashes. */
export const loadedLayers = (snapshot: Snapshot): SnapshotLayer[] =>
  snapshot.logo ? [...snapshot.layers, snapshot.logo] : snapshot.layers
