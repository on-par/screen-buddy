import type { AudioDevice } from '../../shared/audio'
import type { AudioOutputPort } from './audio-output'

/** Sound outputs for tests: `set` is a plug or unplug, as the audio window would report it. */
export class FakeAudioOutputs implements AudioOutputPort {
  private listeners = new Set<() => void>()
  constructor(private devices: AudioDevice[]) {}
  list(): AudioDevice[] {
    return this.devices
  }
  onChange(listener: () => void): () => void {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }
  set(devices: AudioDevice[]): void {
    this.devices = devices
    for (const listener of this.listeners) listener()
  }
}
