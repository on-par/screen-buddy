import { describe, expect, it, vi } from 'vitest'
import { backgroundName, clockText, fileRef, fitScale, mediaUrl, pathOfUrl, positionAt } from './media'

describe('media URLs', () => {
  it('round-trips paths with spaces and unicode', () => {
    const path = '/Users/me/My Clips/Grüße 🎬.mp4'
    expect(mediaUrl('/a b')).toBe('sb-media://file/%2Fa%20b')
    expect(pathOfUrl(mediaUrl(path))).toBe(path)
  })

  it('ignores a query or hash', () => {
    expect(pathOfUrl(`${mediaUrl('/a/b.mp4')}?t=1`)).toBe('/a/b.mp4')
    expect(pathOfUrl(`${mediaUrl('/a/b.mp4')}#x`)).toBe('/a/b.mp4')
  })

  it('refuses URLs that are not ours, relative paths and bad encoding', () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    expect(pathOfUrl('file:///a/b.mp4')).toBeNull()
    expect(pathOfUrl('sb-media://other/%2Fa')).toBeNull()
    expect(pathOfUrl('sb-media://file/a/b.mp4')).toBeNull()
    expect(pathOfUrl('sb-media://file/')).toBeNull()
    expect(pathOfUrl('sb-media://file/%E0%A4%A')).toBeNull()
    vi.restoreAllMocks()
  })
})

describe('fileRef', () => {
  it('names images by extension, any case', () => {
    for (const ext of ['png', 'jpg', 'jpeg', 'webp', 'gif', 'JPG']) {
      expect(fileRef(`/x/Photo.${ext}`)).toEqual({ type: 'file', path: `/x/Photo.${ext}`, kind: 'image', name: `Photo.${ext}` })
    }
  })

  it('tries everything else as video, including no extension', () => {
    expect(fileRef('/x/clip.mov').kind).toBe('video')
    expect(fileRef('/x.y/README')).toEqual({ type: 'file', path: '/x.y/README', kind: 'video', name: 'README' })
    expect(fileRef('/x/png')).toMatchObject({ kind: 'video', name: 'png' })
    expect(fileRef('pic.png')).toMatchObject({ kind: 'image', name: 'pic.png' })
  })
})

describe('fitScale', () => {
  const wide = { width: 1920, height: 1080 }
  const tall = { width: 1080, height: 1920 }
  const square = { width: 1000, height: 1000 }

  it('fit shows the whole picture with bars', () => {
    const w = fitScale(wide, square, 'fit')
    expect(w.x).toBe(1)
    expect(w.y).toBeCloseTo(9 / 16)
    const t = fitScale(tall, square, 'fit')
    expect(t.x).toBeCloseTo(9 / 16)
    expect(t.y).toBe(1)
  })

  it('fill covers the frame, cropping', () => {
    const w = fitScale(wide, square, 'fill')
    expect(w.x).toBeCloseTo(16 / 9)
    expect(w.y).toBe(1)
    const t = fitScale(tall, square, 'fill')
    expect(t.x).toBe(1)
    expect(t.y).toBeCloseTo(16 / 9)
  })

  it('matching shapes and zero sizes are unscaled', () => {
    expect(fitScale(wide, wide, 'fit')).toEqual({ x: 1, y: 1 })
    expect(fitScale(wide, wide, 'fill')).toEqual({ x: 1, y: 1 })
    for (const zero of [{ width: 0, height: 10 }, { width: 10, height: 0 }]) {
      expect(fitScale(zero, square, 'fill')).toEqual({ x: 1, y: 1 })
      expect(fitScale(wide, zero, 'fill')).toEqual({ x: 1, y: 1 })
    }
  })
})

describe('positionAt', () => {
  it('playing, counts seconds from the start, clamped to the video', () => {
    const clock = { playing: true as const, startAt: 1000 }
    expect(positionAt(clock, 10, 3500)).toBe(2.5)
    expect(positionAt(clock, 10, 500)).toBe(0)
    expect(positionAt(clock, 10, 20000)).toBe(10)
  })

  it('paused, stays at the position, clamped', () => {
    expect(positionAt({ playing: false, position: 4 }, 10, 99999)).toBe(4)
    expect(positionAt({ playing: false, position: -1 }, 10, 0)).toBe(0)
    expect(positionAt({ playing: false, position: 12 }, 10, 0)).toBe(10)
  })
})

describe('clockText', () => {
  it('reads minutes and seconds, rounded up', () => {
    expect(clockText(0)).toBe('0:00')
    expect(clockText(0.2)).toBe('0:01')
    expect(clockText(1)).toBe('0:01')
    expect(clockText(1.0005)).toBe('0:01')
    expect(clockText(59.5)).toBe('1:00')
    expect(clockText(65)).toBe('1:05')
    expect(clockText(600)).toBe('10:00')
    expect(clockText(-5)).toBe('0:00')
  })
})

describe('backgroundName', () => {
  it('names a color, the built-in and a file', () => {
    expect(backgroundName({ type: 'color', value: '#112233' })).toBe('#112233')
    expect(backgroundName({ type: 'media', ref: { type: 'builtin', id: 'aurora' } })).toBe('aurora')
    expect(backgroundName({ type: 'media', ref: fileRef('/x/Beach.jpg') })).toBe('Beach.jpg')
  })
})
