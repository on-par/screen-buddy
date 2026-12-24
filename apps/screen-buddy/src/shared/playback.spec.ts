import { describe, expect, it } from 'vitest'
import { LOAD_WAIT_MS, isLastFrame, leavesStage, loadStep, syncStep } from './playback'

describe('syncStep', () => {
  it('plays on with no change while within 40 ms of the clock', () => {
    expect(syncStep(0, 0, true, 10)).toEqual({ seek: null, rate: 1, play: true })
    expect(syncStep(0.04, 0, true, 10)).toEqual({ seek: null, rate: 1, play: true })
    expect(syncStep(0, 0.04, true, 10)).toEqual({ seek: null, rate: 1, play: true })
  })

  it('nudges the rate past 40 ms: slower when ahead, faster when behind', () => {
    expect(syncStep(0.05, 0, true, 10)).toEqual({ seek: null, rate: 0.97, play: true })
    expect(syncStep(0.25, 0, true, 10)).toEqual({ seek: null, rate: 0.97, play: true })
    expect(syncStep(0, 0.05, true, 10)).toEqual({ seek: null, rate: 1.03, play: true })
    expect(syncStep(0, 0.25, true, 10)).toEqual({ seek: null, rate: 1.03, play: true })
  })

  it('seeks to the clock past 250 ms, either way', () => {
    expect(syncStep(0.26, 0, true, 10)).toEqual({ seek: 0, rate: 1, play: true })
    expect(syncStep(0, 0.26, true, 10)).toEqual({ seek: 0.26, rate: 1, play: true })
  })

  it('waits at 0 before the scheduled start', () => {
    expect(syncStep(0, -0.1, true, 10)).toEqual({ seek: null, rate: 1, play: false })
    expect(syncStep(3, -0.1, true, 10)).toEqual({ seek: 0, rate: 1, play: false })
  })

  it('stops on the last frame at the end', () => {
    expect(syncStep(10, 10, true, 10)).toEqual({ seek: null, rate: 1, play: false })
    expect(syncStep(9, 12, true, 10)).toEqual({ seek: 10, rate: 1, play: false })
  })

  it('paused, holds the position and seeks only when more than 50 ms off', () => {
    expect(syncStep(0, 0.05, false, 10)).toEqual({ seek: null, rate: 1, play: false })
    expect(syncStep(0, 0.06, false, 10)).toEqual({ seek: 0.06, rate: 1, play: false })
    expect(syncStep(0.06, 0, false, 10)).toEqual({ seek: 0, rate: 1, play: false })
    expect(syncStep(4, 4, false, 10)).toEqual({ seek: null, rate: 1, play: false })
  })
})

describe('syncStep in a loop', () => {
  it('a video that starts over a moment before or after the clock is nudged, not thrown back across the join', () => {
    expect(syncStep(0.01, 9.99, true, 10, true)).toEqual({ seek: null, rate: 1, play: true })
    expect(syncStep(0.05, 9.95, true, 10, true)).toEqual({ seek: null, rate: 0.97, play: true })
    expect(syncStep(9.95, 0.05, true, 10, true)).toEqual({ seek: null, rate: 1.03, play: true })
  })

  it('still seeks when it is far off, within a pass or across the join', () => {
    expect(syncStep(1, 4, true, 10, true)).toEqual({ seek: 4, rate: 1, play: true })
    expect(syncStep(1, 9, true, 10, true)).toEqual({ seek: 9, rate: 1, play: true })
    expect(syncStep(9, 1, true, 10, true)).toEqual({ seek: 1, rate: 1, play: true })
  })

  it('without a loop, the start and the end are far apart', () => {
    expect(syncStep(0.01, 9.99, true, 10)).toEqual({ seek: 9.99, rate: 1, play: true })
  })
})

describe('isLastFrame', () => {
  it('uses the last two frames to judge the frame length', () => {
    expect(isLastFrame(9, 8.5, 9.75)).toBe(true)
    expect(isLastFrame(9, 8.5, 9.76)).toBe(false)
  })

  it('assumes 30 fps with no earlier frame, the same frame again, or after a wrap', () => {
    expect(isLastFrame(9.96, null, 10)).toBe(true)
    expect(isLastFrame(9.9, null, 10)).toBe(false)
    expect(isLastFrame(9.9, 9.9, 9.94)).toBe(true)
    expect(isLastFrame(0, 9.9, 10)).toBe(false)
  })
})

describe('loadStep', () => {
  it('shows a ready video, even one that had failed', () => {
    expect(loadStep(0, 0, true, false)).toBe('show')
    expect(loadStep(0, 0, true, true)).toBe('show')
  })

  it('holds the screens while loading, up to the wait', () => {
    expect(loadStep(1000, 1000 + LOAD_WAIT_MS - 1, false, false)).toBe('hold')
    expect(loadStep(1000, 1000 + LOAD_WAIT_MS, false, false)).toBe('error')
  })

  it('is an error at once when loading failed', () => {
    expect(loadStep(1000, 1000, false, true)).toBe('error')
  })
})

describe('leavesStage (issue 17)', () => {
  const stage = { stage: { current: [], next: null, clock: false, message: 'Wrap up' } }
  it('is true only when a Stage picture gives way to a Full one', () => {
    expect(leavesStage(stage, {})).toBe(true)
    expect(leavesStage(stage, stage)).toBe(false)
    expect(leavesStage({}, stage)).toBe(false)
    expect(leavesStage({}, {})).toBe(false)
  })
})
