// Stream screens (issue 25, ADR-008): the livestream's own picture of the live cue. It is made from the room's picture
// only, so speaker notes and stage messages, which are never in that, cannot reach it.
import type { Screen, Snapshot, SnapshotLayer } from '../shared/model'
import { KEY_COLORS, STREAM_DEFAULT, wordsBand, type StreamFields } from '../shared/stream'

export const streamOf = (screen: Pick<Screen, 'stream'>): StreamFields => screen.stream ?? STREAM_DEFAULT

type SlideLayer = Extract<SnapshotLayer, { kind: 'slide' }>

const carried = (layer: SnapshotLayer, fields: StreamFields): boolean => {
  switch (layer.kind) {
    case 'background': return fields.background === 'room'
    case 'slide': return fields.words !== 'off'
    default: return fields[layer.kind]
  }
}

/** White with a hard black edge: soft shadows and see-through colors would mix with the key color. */
const keyedStyle = (style: SlideLayer['style']): SlideLayer['style'] =>
  ({ ...style, color: '#FFFFFF', shadow: 'off', outline: { width: 'medium', color: '#000000' } })

export function streamSnapshot(full: Snapshot, fields: StreamFields): Snapshot {
  // A layer turned down to nothing is not there: the words make no room for it.
  const layers = full.layers.filter((layer) => layer.opacity > 0 && carried(layer, fields))
  const name = layers.some((l) => l.kind === 'lowerThird')
  const banner = layers.some((l) => l.kind === 'overlay' && l.overlay.type === 'message' && l.overlay.placement === 'banner')
  const placed = layers.map((layer): SnapshotLayer => {
    if (layer.kind !== 'slide') return layer
    // A design fills the whole picture, and its see-through shapes and soft edges would mix with a key color.
    const { design, ...plain } = layer
    if (fields.words === 'lowerThird') {
      return { ...plain, style: { ...layer.style, size: 3.2, align: 'center', position: { mode: 'lower' } }, band: wordsBand(name, banner) }
    }
    return design && fields.background === 'room' ? layer : plain
  })
  if (fields.background === 'room') return { ...full, layers: placed }
  return {
    ...full,
    key: KEY_COLORS[fields.background],
    // Half-faded graphics would be tinted by the key color, so on a key everything is fully on or gone.
    transition: { kind: 'cut' },
    layers: placed.map((l) => (l.kind === 'slide' ? { ...l, opacity: 1, style: keyedStyle(l.style) } : { ...l, opacity: 1 })),
  }
}
