import type { AudioDevice, AudioPlan, AudioView } from '../shared/audio'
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
    /** Media and sound doors (control window). */
    media: {
      /** Opens the native picker, checks the file, and adds it as a cue. */
      add(): Promise<ActionResult>
      /** Opens the native picker and makes the file the background for all songs. */
      background(itemId: string | undefined, confirmed: boolean): Promise<ActionResult>
      audioView(): Promise<AudioView>
      onAudioView(listener: (view: AudioView) => void): void
      masterVolume(level: number): Promise<ActionResult>
      chooseAudio(deviceId: string): Promise<ActionResult>
    }
    /** The service file (control window): ⌘S, Save as, ⌘O, ⌘N, and answers to the open question. */
    files: {
      command(command: 'save' | 'saveAs' | 'open' | 'create'): Promise<void>
      answer(askId: number, answer: string): Promise<void>
    }
    audio: {
      onPlan(listener: (plan: AudioPlan) => void): void
      devices(devices: AudioDevice[]): void
      onProbe(listener: (request: { id: number; url: string; kind: 'image' | 'video' }) => void): void
      probed(id: number, result: unknown): void
    }
    output: {
      onSnapshot(listener: (snapshot: Snapshot) => void): void
      report(frame: FrameReport): void
    }
  }
}
