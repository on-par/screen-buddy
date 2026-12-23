import { describe, expect, it } from 'vitest'
import { isStageFields, presetOf, STAGE_PRESETS, stageRegions, type StagePart } from './stage'

const parts = (...shown: StagePart[]) => stageRegions(new Set(shown), 1000).map((r) => [r.part, r.top, r.height])

describe('where a Stage screen puts its parts', () => {
  it('gives the current words the most room, with the next slide under them and the clock strip last', () => {
    expect(parts('strip', 'next')).toEqual([['current', 0, 500], ['next', 500, 350], ['strip', 850, 150]])
  })

  it('gives the current words the whole screen when nothing else shows', () => {
    expect(parts()).toEqual([['current', 0, 1000]])
  })

  it('puts a message on top and notes above the clock', () => {
    expect(parts('strip', 'notes', 'nextItem', 'next', 'message').map(([part]) => part))
      .toEqual(['message', 'current', 'next', 'nextItem', 'notes', 'strip'])
    expect(parts('message')).toEqual([['message', 0, 140], ['current', 140, 860]])
    expect(parts('nextItem')).toEqual([['current', 0, 920], ['nextItem', 920, 80]])
    expect(parts('notes')).toEqual([['current', 0, 455], ['notes', 455, 545]])
  })

  it('fills any height without gaps or overlaps', () => {
    for (const height of [1080, 767, 131]) {
      const regions = stageRegions(new Set<StagePart>(['message', 'next', 'nextItem', 'notes', 'strip']), height)
      let top = 0
      for (const region of regions) {
        expect(region.top).toBe(top)
        top += region.height
      }
      expect(top).toBe(height)
    }
  })
})

describe('stage views', () => {
  it('names the view the parts match, or none once one is changed', () => {
    expect(presetOf({ ...STAGE_PRESETS.worship })).toBe('worship')
    expect(presetOf({ ...STAGE_PRESETS.sermon })).toBe('sermon')
    expect(presetOf({ ...STAGE_PRESETS.sermon, clock: false })).toBeNull()
  })

  it('accepts only a full set of on and off choices', () => {
    expect(isStageFields(STAGE_PRESETS.worship)).toBe(true)
    for (const bad of [null, 'worship', {}, { ...STAGE_PRESETS.worship, notes: 'yes' }]) expect(isStageFields(bad)).toBe(false)
  })
})
