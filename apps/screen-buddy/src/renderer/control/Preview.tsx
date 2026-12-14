// Card and thumbnail previews: one shared WebGL2 compositor draws each preview, then it is copied into the
// preview's own 2D canvas. Animated previews redraw at 15 fps; still ones only when their snapshot changes (spec 1.1).
import { useEffect, useRef } from 'react'
import type { Snapshot } from '../../shared/model'
import { createCompositor } from '../compositor'

const mounted = new Set<() => void>()
const compositor = createCompositor(document.createElement('canvas'), true, () => {
  for (const draw of mounted) draw()
})
const animated = new Set<{ canvas: HTMLCanvasElement; snapshot: Snapshot }>()
const STILL_SECONDS = 6

function paint(canvas: HTMLCanvasElement, snapshot: Snapshot, seconds: number): void {
  const width = Math.round(canvas.clientWidth * devicePixelRatio)
  const height = Math.round(canvas.clientHeight * devicePixelRatio)
  if (!compositor || !width || !height) return
  canvas.width = width
  canvas.height = height
  compositor.draw(snapshot, width, height, seconds)
  canvas.getContext('2d')?.drawImage(compositor.canvas, 0, 0)
}

setInterval(() => {
  const seconds = performance.now() / 1000
  for (const entry of animated) paint(entry.canvas, entry.snapshot, seconds)
}, 1000 / 15)

export function Preview({ snapshot, animate = false, label }: { snapshot: Snapshot; animate?: boolean; label: string }) {
  const ref = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const canvas = ref.current
    if (!canvas) return undefined
    const entry = { canvas, snapshot }
    const moving = animate && snapshot.layers.some((l) => l.kind === 'background')
    const draw = () => paint(canvas, snapshot, moving ? performance.now() / 1000 : STILL_SECONDS)
    draw()
    mounted.add(draw)
    const resize = new ResizeObserver(draw)
    resize.observe(canvas)
    void document.fonts.ready.then(draw)
    if (moving) animated.add(entry)
    return () => {
      resize.disconnect()
      mounted.delete(draw)
      animated.delete(entry)
    }
  }, [snapshot, animate])
  return <canvas ref={ref} role="img" aria-label={label} />
}
