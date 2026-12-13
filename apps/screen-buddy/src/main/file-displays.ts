import { readFileSync, unwatchFile, watchFile } from 'node:fs'
import type { DisplayInfo, DisplayProvider } from './displays'
import { warn } from '../shared/warn'

interface DisplaysFile {
  displays: DisplayInfo[]
  operatorId: string
}

/** Anything but null or undefined can be read by key (a number or string just reads as undefined). */
const isObject = (value: unknown): value is Record<string, unknown> => value !== null && value !== undefined

function isDisplay(d: unknown): d is DisplayInfo {
  if (!isObject(d) || typeof d['id'] !== 'string' || typeof d['label'] !== 'string') return false
  const bounds = d['bounds']
  return isObject(bounds) && ['x', 'y', 'width', 'height'].every((k) => typeof bounds[k] === 'number')
}

/** Reads the fake displays file. A file that is missing or malformed reads as no displays, with one warn line. */
export function readDisplaysFile(path: string): DisplaysFile {
  try {
    const data: unknown = JSON.parse(readFileSync(path, 'utf8'))
    if (isObject(data) && typeof data['operatorId'] === 'string' && Array.isArray(data['displays'])) {
      const displays: unknown[] = data['displays']
      if (displays.every(isDisplay)) return { displays, operatorId: data['operatorId'] }
    }
    warn('fake-displays read', Object.assign(new Error(), { code: 'BAD_SHAPE' }))
  } catch (error) {
    warn('fake-displays read', error)
  }
  return { displays: [], operatorId: '' }
}

/**
 * Display provider backed by a JSON file (test seam, spec 1.1 Q-F).
 * Rewriting the file plugs or unplugs displays exactly as a real change would.
 */
export function fileDisplays(path: string, pollMs = 50): DisplayProvider & { stop(): void } {
  let current = readDisplaysFile(path)
  const listeners = new Set<() => void>()
  const changed = (): void => {
    current = readDisplaysFile(path)
    for (const listener of listeners) listener()
  }
  watchFile(path, { interval: pollMs }, changed)
  return {
    list: () => [...current.displays],
    // The file names the display the control window is on, whatever the window's real bounds.
    displayAt: () => current.operatorId,
    onChange(listener) {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    stop: () => unwatchFile(path, changed),
  }
}
