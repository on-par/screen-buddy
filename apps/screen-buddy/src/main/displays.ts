import type { DisplayInfo, Rect } from '../shared/model'

export type { DisplayInfo, Rect } from '../shared/model'

/** Port for everything the app needs to know about connected displays. */
export interface DisplayProvider {
  list(): DisplayInfo[]
  /** The id of the display a window with these bounds is on (Electron's `screen.getDisplayMatching`). */
  displayAt(bounds: Rect): string
  /** Calls `listener` after a display is added, removed or changed, or the Mac resumes. Returns an unsubscribe. */
  onChange(listener: () => void): () => void
}
