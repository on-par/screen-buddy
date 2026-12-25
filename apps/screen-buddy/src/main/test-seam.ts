/** The test seam of spec 1.1 (Q-F), switched on only by SCREEN_BUDDY_E2E=1 in an unpackaged build (acceptance 124). Headless needs only an unpackaged build. */
export interface TestSeam {
  /** JSON file `{ displays, operatorId }` that stands in for the real displays. */
  fakeDisplaysPath: string | null
  /** Expose what each output drew to `electronApp.evaluate`. */
  outputHook: boolean
  /** Start of the app clock (ms since epoch), from SCREEN_BUDDY_NOW. */
  nowStart: number | null
  /** No window is ever shown and the app stays out of the Dock and focus, from SCREEN_BUDDY_HEADLESS=1 (any unpackaged build). */
  headless: boolean
  /** The assistant plays this script file instead of calling a provider, from SCREEN_BUDDY_ASSISTANT_SCRIPT. Null outside e2e; empty when e2e gives none. */
  assistantScript: string | null
}

const OFF: TestSeam = { fakeDisplaysPath: null, outputHook: false, nowStart: null, headless: false, assistantScript: null }

export function testSeam(env: Record<string, string | undefined>, isPackaged: boolean): TestSeam {
  if (isPackaged) return OFF
  const headless = env['SCREEN_BUDDY_HEADLESS'] === '1'
  if (env['SCREEN_BUDDY_E2E'] !== '1') return { ...OFF, headless }
  const now = Date.parse(String(env['SCREEN_BUDDY_NOW']))
  return {
    fakeDisplaysPath: env['SCREEN_BUDDY_FAKE_DISPLAYS'] || null,
    outputHook: true,
    nowStart: Number.isNaN(now) ? null : now,
    headless,
    assistantScript: env['SCREEN_BUDDY_ASSISTANT_SCRIPT'] ?? '',
  }
}

/** The app clock: real time, or real time shifted to start at `nowStart`. */
export function clock(nowStart: number | null, realNow: () => number = Date.now): () => number {
  if (nowStart === null) return realNow
  const offset = nowStart - realNow()
  return () => realNow() + offset
}
