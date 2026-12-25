import { afterEach, describe, expect, it, vi } from 'vitest'
import { watchPictures, type Picture } from './watch-pictures'

const picture = (text: string, isPrivate = false): Picture => ({ jpeg: Buffer.from(text), isPrivate })
const settled = () => new Promise((done) => { setImmediate(done) })

/** A camera that answers only when told to, on a hand-moved clock. */
function setUp() {
  const clock = { now: 10_000 }
  const asked: { screenId: string; answer(picture: Picture | null): void; fail(error: Error): void }[] = []
  const pictures = watchPictures((screenId) => new Promise((answer, fail) => { asked.push({ screenId, answer, fail }) }), () => clock.now)
  const answer = async (what: Picture | null, which = asked.length - 1) => {
    asked[which]?.answer(what)
    await settled()
  }
  return { clock, asked, pictures, answer }
}

afterEach(() => { vi.restoreAllMocks() })

describe('pictures for watching devices', () => {
  it('takes one picture at a time per screen, however many devices ask, and at most four a second', async () => {
    const { clock, asked, pictures, answer } = setUp()
    for (let i = 0; i < 5; i++) expect(pictures.current('a')).toBeNull()
    pictures.current('b')
    expect(asked.map((a) => a.screenId)).toEqual(['a', 'b'])
    await answer(picture('one'), 0)
    clock.now += 249
    expect(pictures.current('a')).toMatchObject({ jpeg: Buffer.from('one'), isPrivate: false })
    expect(asked).toHaveLength(2)
    clock.now += 1
    pictures.current('a')
    expect(asked).toHaveLength(3)
  })

  it('gives a new version only when the picture or its privacy changes', async () => {
    const { clock, pictures, answer } = setUp()
    const next = async (what: Picture) => {
      clock.now += 250
      pictures.current('a')
      await answer(what)
      return pictures.current('a')?.version
    }
    const first = await next(picture('one'))
    expect(await next(picture('one'))).toBe(first)
    const second = await next(picture('two'))
    expect(second).not.toBe(first)
    expect(await next(picture('two', true))).not.toBe(second)
  })

  it('stops trusting a picture after three seconds, and tries again when a stuck window never answers', async () => {
    const log = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    const { clock, asked, pictures, answer } = setUp()
    pictures.current('a')
    await answer(picture('one'))
    clock.now += 2_999
    expect(pictures.current('a')).not.toBeNull()
    clock.now += 1
    expect(pictures.current('a')).toBeNull()
    expect(asked).toHaveLength(2)
    clock.now += 2_998
    pictures.current('a')
    expect(asked).toHaveLength(2)
    clock.now += 1
    pictures.current('a')
    expect(asked).toHaveLength(3)
    expect(log.mock.calls).toEqual([['[screen-buddy] watch-picture a failed code=TIMEOUT']])
    // The stuck window's old answer comes at last: too late to count.
    await answer(picture('old'), 1)
    expect(pictures.current('a')).toBeNull()
    await answer(picture('new'), 2)
    expect(pictures.current('a')?.jpeg.toString()).toBe('new')
  })

  it('carries on after a picture fails or there is none', async () => {
    const { clock, asked, pictures, answer } = setUp()
    pictures.current('a')
    await answer(null)
    expect(pictures.current('a')).toBeNull()
    clock.now += 250
    pictures.current('a')
    asked[1]?.fail(new Error('gone'))
    await settled()
    clock.now += 250
    pictures.current('a')
    await answer(picture('back'))
    expect(pictures.current('a')?.jpeg.toString()).toBe('back')
  })
})
