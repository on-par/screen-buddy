// Test fixture (spec 8.8): Amazing Grace, John Newton (1779), public domain, as an operator would paste it.
import type { Service } from '../shared/model'
import { emptyService, songFromLyrics } from './songs'

export const AMAZING_GRACE = `Verse 1
Amazing grace! How sweet the sound
That saved a wretch like me!
I once was lost, but now am found;
Was blind, but now I see.

Verse 2
'Twas grace that taught my heart to fear,
And grace my fears relieved;
How precious did that grace appear
The hour I first believed.

Verse 3
Through many dangers, toils and snares,
I have already come;
'Tis grace hath brought me safe thus far,
And grace will lead me home.

Verse 4
When we've been there ten thousand years,
Bright shining as the sun,
We've no less days to sing God's praise
Than when we'd first begun.`

/** A service holding only Amazing Grace, two lines per slide (8 cues), item id `amazing-grace`. */
export function amazingGraceService(): Service {
  const song = songFromLyrics('amazing-grace', 'Amazing Grace', AMAZING_GRACE, 2)
  if (typeof song === 'string') throw new Error(song)
  return { ...emptyService(), items: [song] }
}
