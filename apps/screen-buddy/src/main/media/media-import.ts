// Import (slice 4, G7): what a picked file becomes once the audio window's probe has tried to play it. Pure.
import { fileRef } from '../../shared/media'
import type { MediaAction } from '../../shared/media'

/** What the hidden probe reports: it loaded the metadata and decoded the first frame, or it could not. */
export type ProbeResult = { ok: true; duration: number | null; width: number; height: number } | { ok: false; code: string }

export const CANT_PLAY = "Media can't be played. Convert it to H.264 MP4."

/** The add_media action for a playable file, or the message for one that is refused (nothing is added). */
export function importOutcome(path: string, probe: ProbeResult): { action: Extract<MediaAction, { type: 'add_media' }> } | { error: string } {
  const file = fileRef(path)
  if (file.kind === 'audio') {
    if (!probe.ok || !probe.duration || probe.duration < 0 || !Number.isFinite(probe.duration)) {
      return { error: file.name + ': Could not decode audio. Try MP3 or WAV.' }
    }
    return { action: { type: 'add_media', file, duration: probe.duration } }
  }
  if (!probe.ok || !probe.width || !probe.height) return { error: `${file.name}: ${CANT_PLAY}` }
  const duration = file.kind === 'video' && probe.duration !== null && Number.isFinite(probe.duration) ? probe.duration : null
  if (file.kind === 'video' && !duration) return { error: `${file.name}: ${CANT_PLAY}` }
  return { action: { type: 'add_media', file, duration } }
}

/** Checks the probe's answer, which comes over IPC from the audio window. */
const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null
const num = (x: unknown): number => (typeof x === 'number' && Number.isFinite(x) ? x : 0)

export function parseProbe(value: unknown): ProbeResult {
  if (!isRecord(value)) return { ok: false, code: 'BAD_REPLY' }
  const v = value
  if (v['ok'] !== true) return { ok: false, code: typeof v['code'] === 'string' ? v['code'] : 'UNKNOWN' }
  return { ok: true, duration: typeof v['duration'] === 'number' ? v['duration'] : null, width: num(v['width']), height: num(v['height']) }
}
