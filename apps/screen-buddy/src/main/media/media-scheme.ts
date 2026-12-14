// The media door (spec 1.1, Q-G): which requests the sb-media scheme answers, and with which bytes. Pure.
import { pathOfUrl } from '../../shared/media'

const TYPES: Record<string, string> = {
  mp4: 'video/mp4',
  m4v: 'video/mp4',
  mov: 'video/quicktime',
  webm: 'video/webm',
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  webp: 'image/webp',
  gif: 'image/gif',
}

export const contentType = (path: string): string =>
  TYPES[(path.split('.').at(-1) ?? '').toLowerCase()] ?? 'application/octet-stream'

/** The byte range a Range header asks for (one range; video seeks need it), clamped to the file. Null: the whole file. */
export function byteRange(header: string | null, size: number): { start: number; end: number } | null {
  const match = /^bytes=(\d*)-(\d*)$/.exec(header?.trim() ?? '')
  if (!match || size === 0) return null
  const [, from = '', to = ''] = match
  if (!from && !to) return null
  if (!from) return { start: Math.max(0, size - Number(to)), end: size - 1 }
  const start = Number(from)
  if (start >= size) return null
  return { start, end: to ? Math.min(Number(to), size - 1) : size - 1 }
}

/** The file a request may read: a path the service references (or one being checked at import), else null. */
export function servedPath(url: string, allowed: (path: string) => boolean): string | null {
  const path = pathOfUrl(url)
  return path !== null && allowed(path) ? path : null
}
