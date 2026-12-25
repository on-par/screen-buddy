// Card and thumbnail previews: one shared WebGL2 compositor draws each preview, then it is copied into the
// preview's own 2D canvas. Animated previews redraw at 15 fps; still ones only when their snapshot changes (spec 1.1).
import { useEffect, useRef } from 'react'
import { drawn, loadedLayers } from '../../shared/hold'
import { mediaUrl } from '../../shared/media'
import { transitionFrame } from '../../shared/transition'
import { designFiles } from '../../shared/design'
import type { Snapshot } from '../../shared/model'
import { createCompositor } from '../compositor'
import { mediaPool } from '../media-pool'

/** One pool of (muted) media elements for every preview in the control window. */
export const media = mediaPool()
const mounted = new Set<() => void>()
const compositor = createCompositor(document.createElement('canvas'), true, media, () => {
  for (const draw of mounted) draw()
})
const animated = new Set<{ canvas: HTMLCanvasElement; snapshot: Snapshot; visible: boolean }>()
/** Snapshots whose media must stay loaded: mounted previews, plus the live video for the transport. */
export const mediaUsers = new Set<{ snapshot: Snapshot }>()
const hasFile = (snapshot: Snapshot): boolean =>
  loadedLayers(snapshot).some((l) => l.kind === 'media' || (l.kind === 'slide' && designFiles(l.design).length > 0) || (l.kind === 'background' && l.media.type === 'media' && l.media.ref.type === 'file'))

/** Feeds the pool every media layer in use; a timed (live) layer wins over an untimed thumbnail of the same file. */
function updateMedia(): void {
  const layers = new Map<string, Snapshot['layers'][number]>()
  for (const { snapshot } of mediaUsers) {
    for (const layer of loadedLayers(snapshot)) {
      const key = layer.kind === 'media' ? `m:${mediaUrl(layer.media.path, layer.media.chosenAt)}` : layer.kind === 'background' ? `b:${JSON.stringify(layer.media)}`
        : layer.kind === 'slide' ? designFiles(layer.design).map((file) => file.path).join('\n') : ''
      if (!key || (layers.has(key) && !(layer.kind === 'media' && layer.clock))) continue
      layers.set(key, layer)
    }
  }
  media.update({ layers: [...layers.values()], transition: { kind: 'cut' }, at: 0 }, Date.now())
}
const STILL_SECONDS = 6

function paint(canvas: HTMLCanvasElement, snapshot: Snapshot, seconds: number): void {
  const width = Math.round(canvas.clientWidth * devicePixelRatio)
  const height = Math.round(canvas.clientHeight * devicePixelRatio)
  if (!compositor || !width || !height) return
  canvas.width = width
  canvas.height = height
  compositor.draw(drawn(snapshot), width, height, seconds)
  canvas.getContext('2d')?.drawImage(compositor.canvas, 0, 0)
}

setInterval(() => {
  updateMedia()
  const seconds = performance.now() / 1000
  for (const entry of animated) if (entry.visible) paint(entry.canvas, entry.snapshot, seconds)
}, 1000 / 15)

export function Preview({ snapshot, animate = false, label }: { snapshot: Snapshot; animate?: boolean; label: string }) {
  const ref = useRef<HTMLCanvasElement>(null)
  const picture = useRef(transitionFrame())
  useEffect(() => {
    const canvas = ref.current
    if (!canvas) return undefined
    const entry = {
      canvas,
      // A long sermon has hundreds of slides: only the ones in sight are drawn.
      visible: false,
      get snapshot() { return animate ? picture.current(snapshot, Date.now()) : snapshot },
    }
    const ticking = snapshot.layers.some((l) => l.kind === 'overlay' && l.overlay.type !== 'message')
    const moving = (animate && (snapshot.transition.kind === 'fade' || Boolean(snapshot.stage) || snapshot.layers.some((l) => l.kind === 'background'))) || hasFile(snapshot) || ticking
    const draw = () => {
      if (entry.visible) paint(canvas, entry.snapshot, moving ? performance.now() / 1000 : STILL_SECONDS)
    }
    const sight = new IntersectionObserver((changes) => {
      entry.visible = changes.at(-1)?.isIntersecting === true
      draw()
    }, { rootMargin: '200px' })
    sight.observe(canvas)
    mounted.add(draw)
    const resize = new ResizeObserver(draw)
    resize.observe(canvas)
    void document.fonts.ready.then(draw)
    if (moving) animated.add(entry)
    mediaUsers.add(entry)
    return () => {
      resize.disconnect()
      sight.disconnect()
      mounted.delete(draw)
      animated.delete(entry)
      mediaUsers.delete(entry)
    }
  }, [snapshot, animate])
  return <canvas ref={ref} role="img" aria-label={label} />
}
