// Sound (A4, Beckett G10, G11, Q-Y): the saved output device, its state as devices come and go, and what the one
// hidden audio window plays. Devices come through a port (like the display port) so this is tested with a fake.
import { validVolume, audioRoute, SOUND_PROBLEM, resolveDevice, type AudioChoice, type AudioCue, type AudioDevice, type AudioStatus, type AudioView } from '../../shared/audio'
import { mediaUrl } from '../../shared/media'
import type { ActionResult } from '../../shared/model'
import type { ShowState } from '../show'
import { clockOf } from './media-show'

/** The Mac's sound outputs, as the audio window reports them. */
export interface AudioOutputPort {
  list(): AudioDevice[]
  /** The audio window died and nothing brings it back but Restart sound. */
  stopped(): boolean
  /** Calls `listener` when the list changes (plug, unplug, sleep). Returns an unsubscribe. */
  onChange(listener: () => void): () => void
}

/** App preferences, per Mac. */
export interface ChoiceStore {
  load(): AudioChoice | null
  save(choice: AudioChoice): void
}

/** The live video's sound, only while on air with the Slide layer showing and the cue's sound on. */
export function audioCue(state: ShowState, masterVolume = 1): AudioCue | null {
  const { video, service } = state
  if (!state.onAir || !video) return null
  const layer = service.layers.find((l) => l.kind === 'slide')
  if (!layer || layer.cleared) return null
  const item = service.items.find((i) => i.id === video.itemId)
  const slide = item?.kind === 'media' ? item.slides.find((s) => s.id === video.slideId) : undefined
  if (!slide?.video?.sound) return null
  return { url: mediaUrl(slide.content.media.path), clock: clockOf(video, slide.video.end), duration: video.duration, volume: slide.video.volume * masterVolume }
}

export interface Audio {
  setMasterVolume(level: unknown): ActionResult
  view(): AudioView
  /** The operator picks a device by id; anything else is refused. */
  choose(deviceId: unknown): ActionResult
  /** Where sound goes now. */
  route(): { sinkId: string | null; muted: boolean }
  onChange(listener: () => void): () => void
  stop(): void
}

export function runAudio(port: AudioOutputPort, store: ChoiceStore): Audio {
  let choice = store.load()
  const statusNow = (): AudioStatus => (port.stopped() ? 'stopped' : audioRoute(choice, port.list()).status)
  let status = statusNow()
  let notice: AudioView['notice'] = null
  const listeners = new Set<() => void>()
  const changed = () => {
    for (const listener of listeners) listener()
  }
  const say = (text: string) => {
    notice = { id: (notice?.id ?? 0) + 1, text }
  }

  const unsubscribe = port.onChange(() => {
    const next = statusNow()
    if (status !== 'stopped' && next === 'stopped') say(`${SOUND_PROBLEM.stopped}.`)
    if ((status === 'ok' || status === 'stopped') && next === 'missing') say(`${SOUND_PROBLEM.missing}. Sound is off.`)
    if (status === 'stopped' && next === 'ok') say('Sound is on again.')
    if (status === 'missing' && next === 'ok') say(`Sound output found. ${choice?.label ?? ''}. Sound is on again.`)
    status = next
    changed()
  })

  return {
    view() {
      const devices = port.list()
      const current = resolveDevice(choice, devices)
      return {
        masterVolume: choice?.masterVolume ?? 1,
        status,
        label: choice?.label ?? null,
        devices: devices.map((d) => ({ ...d, selected: d.deviceId === current?.deviceId })),
        notice,
      }
    },
    setMasterVolume(level) {
      if (!choice) return { ok: false, error: 'Choose a sound output.' }
      if (!validVolume(level)) return { ok: false, error: 'Choose a volume from 0 to 100%.' }
      choice = { ...choice, masterVolume: level }
      store.save(choice)
      changed()
      return { ok: true }
    },
    choose(deviceId) {
      const device = port.list().find((d) => d.deviceId === deviceId)
      if (!device) return { ok: false, error: 'That sound output is not connected.' }
      choice = { ...choice, deviceId: device.deviceId, label: device.label }
      store.save(choice)
      status = 'ok'
      changed()
      return { ok: true }
    },
    route() {
      const { sinkId, muted } = audioRoute(choice, port.list())
      return { sinkId, muted }
    },
    onChange(listener) {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    stop: unsubscribe,
  }
}

/** Permissions (G10, Q-Y 4): only the hidden audio window may check or use 'media' and speaker selection. */
export const audioMayUse = (isAudioWindow: boolean, permission: string): boolean =>
  isAudioWindow && (permission === 'media' || permission === 'speaker-selection')
