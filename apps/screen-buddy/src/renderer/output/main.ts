// Output window: draws the latest snapshot from main every frame with the shared compositor. No framework.
import '@fontsource-variable/inter'
import '@fontsource-variable/bricolage-grotesque'
import '@fontsource-variable/geist-mono'
import { drawn, loadedLayers } from '../../shared/hold'
import { leavesStage } from '../../shared/playback'
import { transitionFrame } from '../../shared/transition'
import type { Snapshot } from '../../shared/model'
import { createCompositor } from '../compositor'
import { mediaPool } from '../media-pool'

const canvas = document.createElement('canvas')
document.body.append(canvas)
const media = mediaPool()
const compositor = createCompositor(canvas, false, media)

if (compositor) {
  let snapshot: Snapshot = { layers: [], transition: { kind: 'cut' }, at: 0 }
  // What is on screen: the latest snapshot, or the one before while a taken video is still loading (Q-X 5).
  const picture = transitionFrame()
  let shown = snapshot
  let reported = ''
  window.output.onSnapshot((next) => {
    snapshot = next
  })
  const frame = (ms: number): void => {
    const now = Date.now()
    const visible = picture(snapshot, now)
    media.update({ ...visible, layers: loadedLayers(visible) }, now)
    const step = media.loadStep(snapshot, now)
    if (step !== 'hold' || leavesStage(shown, snapshot)) shown = visible
    // A hold cuts in at once; the show carries on, loaded and in time, behind it.
    const front = snapshot.hold ? drawn(snapshot) : shown
    const width = Math.round(canvas.clientWidth * devicePixelRatio)
    const height = Math.round(canvas.clientHeight * devicePixelRatio)
    const report = compositor.draw(front, width, height, ms / 1000)
    const layers = report.layers.map((l, i) => {
      const layer = front.layers[i]
      return layer?.kind === 'media' && layer.media.kind === 'video' ? { ...l, video: media.status(layer.media, now) } : l
    })
    const drawnFrame = { layers, ...(report.stage && { stage: report.stage }) }
    const key = JSON.stringify(drawnFrame)
    if (key !== reported) {
      reported = key
      window.output.report(drawnFrame)
    }
    requestAnimationFrame(frame)
  }
  requestAnimationFrame(frame)
  document.body.dataset['renderer'] = 'webgl2'
} else {
  document.body.dataset['renderer'] = 'none'
}
