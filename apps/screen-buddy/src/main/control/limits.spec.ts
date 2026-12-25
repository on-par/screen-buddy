import { describe, expect, it } from 'vitest'
import { LIMITS, lockout, rateLimit } from './limits'

function clock(start = 1_000_000) {
  let time = start
  return { now: () => time, pass: (ms: number) => { time += ms } }
}

describe('the lockout', () => {
  it('starts at the tenth failure in a minute, and ends when the oldest is a minute old', () => {
    const { now, pass } = clock()
    const wrong = lockout(LIMITS.wrongCodes, now)
    for (let i = 0; i < 9; i++) {
      wrong.fail()
      pass(1000)
    }
    expect(wrong.retryAfter()).toBe(0)
    wrong.fail()
    expect(wrong.retryAfter()).toBe(51)
    pass(50_999)
    expect(wrong.retryAfter()).toBe(1)
    pass(1)
    expect(wrong.retryAfter()).toBe(0)
    // Nine are left in the last minute, so one more locks again.
    wrong.fail()
    expect(wrong.retryAfter()).toBe(1)
  })
})

describe('the rate limit', () => {
  it('lets a device send 40 at once, then 20 a second', () => {
    const { now, pass } = clock()
    const actions = rateLimit(LIMITS.actions, now)
    const sent = (tries: number) => Array.from({ length: tries }, () => actions.take('ipad')).filter((wait) => wait === 0).length
    expect(sent(60)).toBe(40)
    expect(actions.take('ipad')).toBe(1)
    pass(1000)
    expect(sent(60)).toBe(20)
    pass(50)
    expect(sent(3)).toBe(1)
    pass(3_600_000)
    expect(sent(60)).toBe(40)
  })

  it('says how long to wait when turns are rare', () => {
    const { now, pass } = clock()
    const slow = rateLimit({ perSecond: 0.25, burst: 1 }, now)
    expect([slow.take('a'), slow.take('a')]).toEqual([0, 4])
    pass(2000)
    expect(slow.take('a')).toBe(2)
    pass(2000)
    expect(slow.take('a')).toBe(0)
  })

  it('counts each device by itself, and forgets one that left', () => {
    const { now, pass } = clock()
    const one = rateLimit({ perSecond: 1, burst: 1 }, now)
    expect([one.take('a'), one.take('a'), one.take('b')]).toEqual([0, 1, 0])
    one.forget('a')
    expect(one.take('a')).toBe(0)
    // A clock set back does not take turns away.
    pass(-10_000)
    expect(one.take('a')).toBe(1)
  })
})
