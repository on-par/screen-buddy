import { describe, expect, it } from 'vitest'
import { fileRef } from '../../shared/media'
import { importOutcome, parseProbe } from './media-import'

const refused = (name: string) => ({ error: `${name}: Media can't be played. Convert it to H.264 MP4.` })
const probe = (duration: number | null, width = 1920, height = 1080) => ({ ok: true as const, duration, width, height })

describe('importOutcome', () => {
  it('adds an image with no duration', () => {
    expect(importOutcome('/x/a.png', probe(null))).toEqual({ action: { type: 'add_media', file: fileRef('/x/a.png'), duration: null } })
    expect(importOutcome('/x/a.png', probe(5))).toEqual({ action: { type: 'add_media', file: fileRef('/x/a.png'), duration: null } })
  })

  it('adds a video with its duration', () => {
    expect(importOutcome('/x/clip.mp4', probe(12.5))).toEqual({ action: { type: 'add_media', file: fileRef('/x/clip.mp4'), duration: 12.5 } })
  })

  it('refuses a video without a usable duration', () => {
    for (const duration of [null, Number.NaN, 0, Number.POSITIVE_INFINITY]) {
      expect(importOutcome('/x/clip.mp4', probe(duration))).toEqual(refused('clip.mp4'))
    }
  })

  it('refuses a file the probe could not play, or with no picture', () => {
    expect(importOutcome('/x/clip.mp4', { ok: false, code: 'DECODE' })).toEqual(refused('clip.mp4'))
    expect(importOutcome('/x/a.png', probe(null, 0, 1080))).toEqual(refused('a.png'))
    expect(importOutcome('/x/a.png', probe(null, 1920, 0))).toEqual(refused('a.png'))
  })
})

describe('parseProbe', () => {
  it('rejects a reply that is not an object', () => {
    for (const value of [null, undefined, 'ok', 5]) expect(parseProbe(value)).toEqual({ ok: false, code: 'BAD_REPLY' })
  })

  it('passes on a failure code, or UNKNOWN without one', () => {
    expect(parseProbe({ ok: false, code: 'DECODE' })).toEqual({ ok: false, code: 'DECODE' })
    expect(parseProbe({ ok: false, code: 3 })).toEqual({ ok: false, code: 'UNKNOWN' })
    expect(parseProbe({})).toEqual({ ok: false, code: 'UNKNOWN' })
    expect(parseProbe({ ok: 'true', code: 'X' })).toEqual({ ok: false, code: 'X' })
  })

  it('reads a success, zeroing junk sizes and dropping a junk duration', () => {
    expect(parseProbe({ ok: true, duration: 4, width: 640, height: 360 })).toEqual(probe(4, 640, 360))
    expect(parseProbe({ ok: true, duration: '4', width: 'x', height: Number.NaN })).toEqual(probe(null, 0, 0))
    expect(parseProbe({ ok: true, width: Number.POSITIVE_INFINITY, height: 360 })).toEqual(probe(null, 0, 360))
  })
})
