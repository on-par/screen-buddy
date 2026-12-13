export interface Rect {
  x: number
  y: number
  width: number
  height: number
}

export interface DisplayInfo {
  id: string
  label: string
  bounds: Rect
}

/** Port for everything the app needs to know about connected displays. */
export interface DisplayProvider {
  list(): DisplayInfo[]
  primaryId(): string
  /** Calls `listener` after a display is added, removed or changed, or the Mac resumes. Returns an unsubscribe. */
  onChange(listener: () => void): () => void
}
