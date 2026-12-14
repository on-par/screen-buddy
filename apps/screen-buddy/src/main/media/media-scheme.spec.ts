import { describe, expect, it } from 'vitest'
import { mediaUrl } from '../../shared/media'
import { byteRange, contentType, servedPath } from './media-scheme'

describe('contentType', () => {
  it('names known types by extension, any case', () => {
    expect(contentType('/a/b.MP4')).toBe('video/mp4')
    expect(contentType('/a/b.m4v')).toBe('video/mp4')
    expect(contentType('/a/b.mov')).toBe('video/quicktime')
    expect(contentType('/a/b.webm')).toBe('video/webm')
    expect(contentType('/a/b.png')).toBe('image/png')
    expect(contentType('/a/b.jpg')).toBe('image/jpeg')
    expect(contentType('/a/b.jpeg')).toBe('image/jpeg')
    expect(contentType('/a/b.webp')).toBe('image/webp')
    expect(contentType('/a/b.gif')).toBe('image/gif')
  })

  it('falls back to bytes for anything else', () => {
    expect(contentType('/a/b.txt')).toBe('application/octet-stream')
    expect(contentType('/a/README')).toBe('application/octet-stream')
  })
})

const allowed = (path: string) => path === '/a/clip.mp4'

describe('byteRange', () => {
  it('reads a closed or open-ended range', () => {
    expect(byteRange('bytes=100-199', 1000)).toEqual({ start: 100, end: 199 })
    expect(byteRange('bytes=0-', 1000)).toEqual({ start: 0, end: 999 })
    expect(byteRange(' bytes=999- ', 1000)).toEqual({ start: 999, end: 999 })
  })

  it('clamps the end to the file', () => {
    expect(byteRange('bytes=900-999', 1000)).toEqual({ start: 900, end: 999 })
    expect(byteRange('bytes=900-5000', 1000)).toEqual({ start: 900, end: 999 })
  })

  it('reads a suffix as the last bytes', () => {
    expect(byteRange('bytes=-500', 1000)).toEqual({ start: 500, end: 999 })
    expect(byteRange('bytes=-5000', 1000)).toEqual({ start: 0, end: 999 })
  })

  it('is the whole file for no, malformed or unsatisfiable ranges', () => {
    for (const header of [null, '', 'bytes=-', 'items=0-1', 'bytes=0-1,5-6', 'bytes=a-b', 'bytes=1000-', 'bytes=1500-1600']) {
      expect(byteRange(header, 1000)).toBeNull()
    }
    expect(byteRange('bytes=0-10', 0)).toBeNull()
  })
})

describe('servedPath', () => {
  it('serves only allow-listed paths of our scheme', () => {
    expect(servedPath(mediaUrl('/a/clip.mp4'), allowed)).toBe('/a/clip.mp4')
    expect(servedPath(mediaUrl('/a/other.mp4'), allowed)).toBeNull()
    expect(servedPath('file:///a/clip.mp4', allowed)).toBeNull()
    expect(servedPath('sb-media://file/a%2Fclip.mp4', () => true)).toBeNull()
  })
})
