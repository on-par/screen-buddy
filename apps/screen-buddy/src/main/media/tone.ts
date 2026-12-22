import { byteRange } from './media-scheme'
import type { AudioCue } from '../../shared/audio'
import { START_AHEAD_MS } from '../../shared/playback'

const duration = 1.5
export const toneUrl = 'sb-media://tone/output.wav'

export function toneCue(volume: number): AudioCue {
  return { url: toneUrl, duration, volume, clock: { playing: true, startAt: Date.now() + START_AHEAD_MS } }
}

/** Mono PCM at −24 dBFS with 30 ms ramps. The regular audio element routes it to the chosen output. */
export function toneResponse(header: string | null): Response {
  const rate = 24000
  const samples = rate * duration
  const bytes = new Uint8Array(44 + samples * 2)
  const wav = new DataView(bytes.buffer)
  bytes.set(new TextEncoder().encode('RIFF    WAVEfmt '))
  wav.setUint32(4, bytes.length - 8, true)
  wav.setUint32(16, 16, true)
  wav.setUint16(20, 1, true)
  wav.setUint16(22, 1, true)
  wav.setUint32(24, rate, true)
  wav.setUint32(28, rate * 2, true)
  wav.setUint16(32, 2, true)
  wav.setUint16(34, 16, true)
  bytes.set(new TextEncoder().encode('data'), 36)
  wav.setUint32(40, samples * 2, true)
  for (let i = 0; i < samples; i++) {
    const gain = Math.min(1, i / (rate * 0.03), (samples - i) / (rate * 0.03))
    wav.setInt16(44 + i * 2, 2067 * gain * Math.sin(2 * Math.PI * 440 * i / rate), true)
  }
  const range = byteRange(header, bytes.length)
  const body = range ? bytes.subarray(range.start, range.end + 1) : bytes
  const headers = new Headers({ 'content-type': 'audio/wav', 'accept-ranges': 'bytes', 'content-length': String(body.length) })
  if (range) headers.set('content-range', `bytes ${range.start}-${range.end}/${bytes.length}`)
  return new Response(body, { status: range ? 206 : 200, headers })
}
