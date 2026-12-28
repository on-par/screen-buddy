import type { AudioDevice } from '../../shared/audio'
import type { AudioOutputPort } from './audio-output'

/** Sound outputs for tests: `set` is a plug or unplug, as the audio window would report it. */
export class FakeAudioOutputs implements AudioOutputPort {
  private listeners = new Set<() => void>()
  private dead = false
  constructor(private devices: AudioDevice[]) {}
  list(): AudioDevice[] {
    return this.devices
  }
  stopped(): boolean {
    return this.dead
  }
  onChange(listener: () => void): () => void {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }
  set(devices: AudioDevice[]): void {
    this.devices = devices
    this.dead = false
    for (const listener of this.listeners) listener()
  }
  /** The audio window died too often. The next `set` is it coming back. */
  die(): void {
    this.devices = []
    this.dead = true
    for (const listener of this.listeners) listener()
  }
}
