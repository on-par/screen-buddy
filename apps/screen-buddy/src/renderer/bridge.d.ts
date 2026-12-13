import type { Action, ActionResult, FrameReport, Snapshot } from '../shared/model'
import type { ControlView } from '../shared/view'

// What the preload scripts expose to the pages.
declare global {
  interface Window {
    buddy: {
      view(): Promise<ControlView>
      act(action: Action): Promise<ActionResult>
      onView(listener: (view: ControlView) => void): void
    }
    output: {
      onSnapshot(listener: (snapshot: Snapshot) => void): void
      report(frame: FrameReport): void
    }
  }
}
