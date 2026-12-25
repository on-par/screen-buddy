import { describe, expect, it } from 'vitest'
import { clock, testSeam } from './test-seam'

const all = {
  SCREEN_BUDDY_E2E: '1',
  SCREEN_BUDDY_FAKE_DISPLAYS: '/tmp/displays.json',
  SCREEN_BUDDY_NOW: '2026-12-13T10:42:00Z',
  SCREEN_BUDDY_HEADLESS: '1',
  SCREEN_BUDDY_ASSISTANT_SCRIPT: '/tmp/script.json',
}
const off = { fakeDisplaysPath: null, outputHook: false, nowStart: null, headless: false, assistantScript: null }

describe('test seam (124)', () => {
  it('a packaged build ignores every test variable', () => {
    expect(testSeam(all, true)).toEqual(off)
  })

  it('an unpackaged build ignores them without SCREEN_BUDDY_E2E=1, except headless', () => {
    expect(testSeam({ ...all, SCREEN_BUDDY_E2E: undefined }, false)).toEqual({ ...off, headless: true })
    expect(testSeam({ ...all, SCREEN_BUDDY_E2E: 'true', SCREEN_BUDDY_HEADLESS: undefined }, false)).toEqual(off)
  })

  it('an unpackaged build with SCREEN_BUDDY_E2E=1 uses them', () => {
    expect(testSeam(all, false)).toEqual({
      fakeDisplaysPath: '/tmp/displays.json',
      outputHook: true,
      nowStart: Date.parse('2026-12-13T10:42:00Z'),
      headless: true,
      assistantScript: '/tmp/script.json',
    })
  })

  it('without fake displays, a start time or headless, only the output hook is on', () => {
    expect(testSeam({ SCREEN_BUDDY_E2E: '1', SCREEN_BUDDY_FAKE_DISPLAYS: '', SCREEN_BUDDY_NOW: 'soon', SCREEN_BUDDY_HEADLESS: 'true' }, false)).toEqual({
      fakeDisplaysPath: null,
      outputHook: true,
      nowStart: null,
      headless: false,
      assistantScript: '',
    })
  })

  it('the clock starts at the given time and runs at real speed', () => {
    let real = 5_000
    const now = clock(1_000_000, () => real)
    expect(now()).toBe(1_000_000)
    real += 250
    expect(now()).toBe(1_000_250)
    expect(clock(null, () => real)()).toBe(5_250)
  })
})
