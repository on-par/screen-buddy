/** Waits before each new try. After the last one it gives up. */
export const RETRY_MS = [250, 1000, 4000]
/** Up this long after a try, it counts as well again: a later crash gets every try back. */
export const STEADY_MS = 60_000

/** Brings something that crashed back: a few tries, each after a longer wait, so a crash loop cannot spin. */
export function retry(again: () => void) {
  let tries = 0
  let lastTry = 0
  let timer: ReturnType<typeof setTimeout> | undefined
  return {
    /** Plans the next try. False when it gives up; a crash after that, once someone brought it back, starts over. */
    crashed(): boolean {
      // `performance.now` does not jump with the wall clock.
      if (performance.now() - lastTry >= STEADY_MS) tries = 0
      const wait = RETRY_MS[tries]
      clearTimeout(timer)
      timer = undefined
      if (wait === undefined) {
        tries = 0
        return false
      }
      tries++
      timer = setTimeout(() => {
        timer = undefined
        lastTry = performance.now()
        again()
      }, wait)
      return true
    },
    waiting: () => timer !== undefined,
    stop() {
      clearTimeout(timer)
      timer = undefined
    },
  }
}
