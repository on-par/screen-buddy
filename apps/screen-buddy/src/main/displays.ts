import type { DisplayInfo } from '../shared/model'

export type { DisplayInfo, Rect } from '../shared/model'

/** Port for everything the app needs to know about connected displays. */
export interface DisplayProvider {
  list(): DisplayInfo[]
  primaryId(): string
  /** Calls `listener` after a display is added, removed or changed, or the Mac resumes. Returns an unsubscribe. */
  onChange(listener: () => void): () => void
}
