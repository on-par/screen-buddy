// How much a device may ask of the control server (ADR-012). Times come from the caller's clock; nothing here has a timer.

const SECOND = 1000

export const LIMITS = {
  /** From all devices together: six digits can't be guessed while pairing is open. */
  wrongCodes: { most: 10, within: 60 * SECOND },
  /** For each device. */
  actions: { perSecond: 20, burst: 40 },
  /** For each screen, shared by all devices. */
  pictures: { perSecond: 4, burst: 1 },
  pairBody: 1024,
  body: 128 * 1024,
  devices: 32,
  socketsPerDevice: 2,
} as const

/** The whole seconds for `Retry-After`; at least one. */
const seconds = (ms: number): number => Math.max(1, Math.ceil(ms / SECOND))

/** Locks everyone out after too many failures, until enough of them are old. */
export function lockout({ most, within }: { most: number; within: number }, now: () => number = Date.now) {
  let failures: number[] = []
  return {
    fail(): void {
      failures.push(now())
    },
    /** How long to wait, in seconds. 0: go on. */
    retryAfter(): number {
      failures = failures.filter((at) => now() - at < within)
      const freeing = failures.at(-most)
      return freeing === undefined ? 0 : seconds(freeing + within - now())
    },
  }
}

/** Lets each key do `perSecond` things a second, and `burst` at once after a rest. */
export function rateLimit({ perSecond, burst }: { perSecond: number; burst: number }, now: () => number = Date.now) {
  const buckets = new Map<string, { left: number; at: number }>()
  return {
    /** Takes one turn. Answers how long to wait, in seconds; 0: go on. */
    take(key: string): number {
      const at = now()
      const before = buckets.get(key) ?? { left: burst, at }
      const left = Math.min(burst, before.left + (Math.max(0, at - before.at) * perSecond) / SECOND)
      buckets.set(key, { left: left >= 1 ? left - 1 : left, at })
      return left >= 1 ? 0 : seconds(((1 - left) * SECOND) / perSecond)
    },
    forget(key: string): void {
      buckets.delete(key)
    },
  }
}
