import type { Snapshot, SnapshotLayer } from './model'

/** Interpolate changed layers only. A transport change keeps the same video picture. */
export function blend(previous: Snapshot | undefined, current: Snapshot, now: number): Snapshot {
  if (!previous || current.transition.kind === 'cut' || !current.transition.seconds) return current
  const progress = Math.max(0, now - current.at) / (current.transition.seconds * 1000)
  if (progress >= 1) return current
  const layers: SnapshotLayer[] = []
  for (const kind of ['background', 'slide', 'lowerThird', 'overlay'] as const) {
    const match = (layer: SnapshotLayer) => layer.kind === kind || (kind === 'slide' && layer.kind === 'media')
    const before = previous.layers.filter(match)
    const after = current.layers.find(match)
    const first = before[0]
    if (before.length === 1 && first && after && (JSON.stringify(first) === JSON.stringify(after) ||
      (first.kind === 'media' && after.kind === 'media' && first.media.path === after.media.path))) {
      layers.push(after)
      continue
    }
    for (const layer of before) {
      const opacity = layer.opacity * (1 - progress)
      if (opacity >= 1 / 255) layers.push({ ...layer, opacity })
    }
    if (after) layers.push({ ...after, opacity: after.opacity * progress })
  }
  const stage = current.stage
  return { ...current, layers, ...(stage && !previous.stage && { stage: { ...stage, opacity: progress } }) }
}

/** One per output or preview. A new take starts from what was visible at the time of the take. */
export function transitionFrame() {
  let source: Snapshot | undefined
  let target: Snapshot | undefined
  return (current: Snapshot, now: number): Snapshot => {
    if (current.at !== target?.at) {
      source = target ? blend(source, target, current.at) : { layers: [], transition: { kind: 'cut' }, at: 0 }
    }
    target = current
    const visible = blend(source, current, now)
    if (visible === current) source = undefined
    return visible
  }
}
