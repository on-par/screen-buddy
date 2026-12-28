// Sound output (A4, Beckett G10 and Q-Y): which device the one audio window plays to, and when it must be silent.
import { positionAt, type VideoClock } from './media'

export interface AudioDevice {
  deviceId: string
  label: string
}

/** The saved choice, per Mac in app preferences (never in the service file). */
export interface AudioChoice {
  masterVolume?: number
  deviceId: string
  label: string
}

/** `missing`: the chosen device is gone. `stopped`: the audio window died too often, and waits for Restart sound. */
export type AudioStatus = 'none' | 'ok' | 'missing' | 'stopped'

/** What is wrong with the sound, in the words every part of the control window uses. */
export const SOUND_PROBLEM: Record<Exclude<AudioStatus, 'ok'>, string> = {
  none: 'Choose a sound output',
  missing: 'Sound output not found',
  stopped: 'Sound stopped working',
}

export const isOutputId = (id: unknown): id is string =>
  typeof id === 'string' && id.length > 0 && id !== 'default' && id !== 'communications'

/** The devices the operator may pick: audio outputs without the system's 'default' and 'communications' aliases (Q-Y 1). */
export function outputDevices(raw: { kind: string; deviceId: string; label: string }[]): AudioDevice[] {
  return raw
    .filter((d) => d.kind === 'audiooutput' && isOutputId(d.deviceId))
    .map(({ deviceId, label }) => ({ deviceId, label }))
}

/** The saved device among those present: by id first, then by label (G10). */
export function resolveDevice(choice: AudioChoice | null, devices: AudioDevice[]): AudioDevice | null {
  if (!choice) return null
  return devices.find((d) => d.deviceId === choice.deviceId) ?? (choice.label ? devices.find((d) => d.label === choice.label) : null) ?? null
}

/**
 * Where sound goes. With no choice, or the chosen device gone, it is muted: never the system default (G10, Q-Y 3).
 * `sinkId` stays on the last good device while muted, so nothing plays anywhere until it returns.
 */
export function audioRoute(choice: AudioChoice | null, devices: AudioDevice[]): { status: AudioStatus; sinkId: string | null; muted: boolean } {
  if (!choice) return { status: 'none', sinkId: null, muted: true }
  const device = resolveDevice(choice, devices)
  if (!device) return { status: 'missing', sinkId: null, muted: true }
  return { status: 'ok', sinkId: device.deviceId, muted: false }
}

/** Reads saved preferences; anything malformed counts as no choice. */
const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null

export function parseChoice(value: unknown): AudioChoice | null {
  if (!isRecord(value)) return null
  const audio = value['audio']
  if (!isRecord(audio)) return null
  const { deviceId, label, masterVolume } = audio
  const volume = validVolume(masterVolume) ? { masterVolume } : {}
  return isOutputId(deviceId) && typeof label === 'string' ? { deviceId, label, ...volume } : null
}

/** The cue sound the audio window plays: the active video or audio file, on the same clock as the screens. */
export interface AudioCue {
  url: string
  clock: VideoClock
  duration: number
  volume: number
}

/** The music bed under the slides: repeats, and fades out from `fadeAt`. */
export interface MusicCue extends AudioCue {
  fadeAt?: number
}

export const FADE_OUT_MS = 5000

/** How much of the music is left, 1 to 0, once a fade out began at `fadeAt`. */
export const fadeLevel = (fadeAt: number | undefined, now: number): number =>
  fadeAt === undefined ? 1 : Math.min(1, Math.max(0, 1 - (now - fadeAt) / FADE_OUT_MS))

/**
 * How loud the music bed is now. It is silent under a cue with its own sound, paused or playing, so it never
 * comes up behind a speaker; it returns when that sound ends or another cue is taken.
 */
export function musicLevel(music: MusicCue, cue: AudioCue | null, now: number): number {
  // A finished cue may also be parked on its last frame, paused at its end.
  const ended = cue && !(cue.clock.playing && cue.clock.loop) && positionAt(cue.clock, cue.duration, now) >= cue.duration
  return cue && !ended ? 0 : music.volume * fadeLevel(music.fadeAt, now)
}

/** One 50 ms step from `current` toward `target`: a full change takes half a second, so the music never jumps. */
export const glide = (current: number, target: number): number =>
  current + Math.min(0.1, Math.max(-0.1, target - current))

/** Everything the audio window needs. */
export interface AudioPlan {
  cue: AudioCue | null
  music: MusicCue | null
  sinkId: string | null
  muted: boolean
}

export const validVolume = (value: unknown): value is number => typeof value === 'number' && value >= 0 && value <= 1

export interface AudioView {
  audioError?: boolean
  musicError?: boolean
  tone?: 'playing' | 'failed'
  masterVolume: number
  status: AudioStatus
  /** The saved device's name, present or not. */
  label: string | null
  devices: { deviceId: string; label: string; selected: boolean }[]
  notice: { id: number; text: string } | null
}

