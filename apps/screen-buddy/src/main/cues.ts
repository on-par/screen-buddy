import type { MediaSlide } from '../shared/media'
import type { CueRef, Item, Service, Slide } from '../shared/model'
import { mediaCues } from './media/media-show'

export interface Cue extends CueRef {
  slide: Slide | MediaSlide
  sectionName: string
}

/** The cues of an item: its arrangement, section by section, each slide in order. */
export function cuesOf(item: Item): Cue[] {
  if (item.kind === 'countdown' || item.kind === 'slot') return []
  if (item.kind === 'media') return mediaCues(item)
  return item.arrangement
    .flatMap((sectionId) => {
      const section = item.sections.find((s) => s.id === sectionId)
      return section ? section.slides.map((slide) => ({ itemId: item.id, slide, sectionName: section.name })) : []
    })
    .map((cue, cueIndex) => ({ ...cue, cueIndex }))
}

export function findCue(service: Service, ref: CueRef): Cue | undefined {
  const item = service.items.find((i) => i.id === ref.itemId)
  return item ? cuesOf(item)[ref.cueIndex] : undefined
}

/** First (or last) cue of the first item with cues, walking from item `start` in `step` direction. */
function edgeCue(service: Service, start: number, step: 1 | -1): Cue | null {
  const items = step === 1 ? service.items.slice(start) : service.items.slice(0, start + 1).toReversed()
  for (const item of items) {
    const cues = cuesOf(item)
    const cue = step === 1 ? cues[0] : cues.at(-1)
    if (cue) return cue
  }
  return null
}

/**
 * What Next (step 1) or Prev (step -1) goes to (spec 13.5): the neighbouring cue in the item,
 * else the first (last) cue of the next (previous) item that has cues, else null at the edge of the service.
 * With nothing live, Next goes to the first cue of the selected item and Prev has nowhere to go.
 */
export function stepCue(service: Service, selectedItemId: string | null, step: 1 | -1): Cue | null {
  const { itemId, cueIndex } = service.live
  const item = service.items.find((i) => i.id === itemId)
  if (!item || cueIndex === null) {
    if (step === -1) return null
    return edgeCue(service, Math.max(0, service.items.findIndex((i) => i.id === selectedItemId)), 1)
  }
  const neighbour = cuesOf(item)[cueIndex + step]
  return neighbour ?? edgeCue(service, service.items.indexOf(item) + step, step)
}
