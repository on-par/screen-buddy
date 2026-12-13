import type { Section, Service } from '../shared/model'

// TEMPORARY: a hard-coded service until Build (spec 8) lands and services come from the operator.
// Amazing Grace, John Newton (1779), public domain. Two lines per slide.

const verses: [string, string, string, string][] = [
  ['Amazing grace! How sweet the sound', 'That saved a wretch like me!', 'I once was lost, but now am found;', 'Was blind, but now I see.'],
  ["'Twas grace that taught my heart to fear,", 'And grace my fears relieved;', 'How precious did that grace appear', 'The hour I first believed.'],
  ['Through many dangers, toils and snares,', 'I have already come;', "'Tis grace hath brought me safe thus far,", 'And grace will lead me home.'],
  ["When we've been there ten thousand years,", 'Bright shining as the sun,', "We've no less days to sing God's praise", "Than when we'd first begun."],
]

const sections: Section[] = verses.map((lines, v) => ({
  id: `verse-${v + 1}`,
  name: `Verse ${v + 1}`,
  slides: [0, 2].map((first, s) => ({
    id: `verse-${v + 1}-${s + 1}`,
    content: { type: 'text' as const, lines: lines.slice(first, first + 2) },
    edited: false,
  })),
}))

export function sampleService(): Service {
  return {
    id: 'sample-service',
    name: 'Sunday Service',
    items: [
      {
        kind: 'song',
        id: 'amazing-grace',
        title: 'Amazing Grace',
        credit: { title: 'Amazing Grace', subtitle: 'John Newton' },
        linesPerSlide: 2,
        sections,
        arrangement: sections.map((s) => s.id),
        themeId: 'deep',
        background: { type: 'builtin', id: 'aurora' },
      },
    ],
    transition: { kind: 'cut', seconds: 0 },
    layers: [
      { kind: 'background', content: null, cleared: false, opacity: 1 },
      { kind: 'slide', content: null, cleared: false, opacity: 1 },
      { kind: 'lowerThird', content: null, cleared: false, opacity: 1 },
      { kind: 'overlay', content: null, cleared: false, opacity: 1 },
    ],
    live: { itemId: null, cueIndex: null },
  }
}
