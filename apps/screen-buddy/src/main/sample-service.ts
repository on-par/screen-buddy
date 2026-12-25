// The sample Sunday service: shown on the first launch, and by "Open sample service". It holds no files, so it works
// offline on any Mac. The hymn is public domain (Fanny Crosby, 1873).
import type { Service, TextItem } from '../shared/model'
import { THEME_BACKGROUND } from './media/media-show'
import { emptyService, songFromLyrics } from './songs'

export const SAMPLE_NAME = 'Sample Sunday service'

const BLESSED_ASSURANCE = `Verse 1
Blessed assurance, Jesus is mine!
Oh, what a foretaste of glory divine!
Heir of salvation, purchase of God,
Born of His Spirit, washed in His blood.

Chorus
This is my story, this is my song,
Praising my Savior all the day long;
This is my story, this is my song,
Praising my Savior all the day long.

Verse 2
Perfect submission, perfect delight,
Visions of rapture now burst on my sight;
Angels descending bring from above
Echoes of mercy, whispers of love.

Chorus

Verse 3
Perfect submission, all is at rest,
I in my Savior am happy and blest;
Watching and waiting, looking above,
Filled with His goodness, lost in His love.

Chorus`

/** A text item with one section; each entry of `slides` is one slide's lines. */
function textItem(id: string, title: string, slides: string[][]): TextItem {
  return {
    kind: 'text',
    id,
    title,
    sections: [{ id, name: 'Text', slides: slides.map((lines, i) => ({ id: `${id}-${i + 1}`, content: { type: 'text', lines }, edited: false })) }],
    arrangement: [id],
    themeId: 'deep',
  }
}

export function sampleService(): Service {
  const song = songFromLyrics('sample-song', 'Blessed Assurance', BLESSED_ASSURANCE, 2)
  if (typeof song === 'string') throw new Error(song)
  const base = emptyService()
  return {
    ...base,
    name: SAMPLE_NAME,
    items: [
      { kind: 'countdown', id: 'sample-countdown', title: 'Service starts soon', mode: 'duration', seconds: 300 },
      textItem('sample-welcome', 'Welcome', [['Welcome!', "We're glad you're here"]]),
      song,
      textItem('sample-news', 'Announcements', [
        ['Coffee and conversation', 'Join us in the lobby after the service'],
        ['Small groups', 'Wednesday at 7:00 PM'],
        ['Food drive', 'Bring canned goods next Sunday'],
      ]),
    ],
    transition: { kind: 'fade', seconds: 0.4 },
    // Text items bring no background of their own, so the welcome slide starts on the built-in one.
    layers: base.layers.map((layer) => (layer.kind === 'background' ? { ...layer, content: THEME_BACKGROUND } : layer)),
  }
}
