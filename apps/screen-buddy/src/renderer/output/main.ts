// Output window: draws the latest snapshot from main every frame with the shared compositor. No framework.
import '@fontsource-variable/inter'
import '@fontsource-variable/bricolage-grotesque'
import '@fontsource-variable/geist-mono'
import { drawn, loadedLayers } from '../../shared/hold'
import { leavesStage } from '../../shared/playback'
import { transitionFrame } from '../../shared/transition'
import type { Snapshot } from '../../shared/model'
import { warn } from '../../shared/warn'
import { createCompositor } from '../compositor'
import { mediaPool } from '../media-pool'

const canvas = document.createElement('canvas')
document.body.append(canvas)
const media = mediaPool()

/** Longest side of a picture for a watching device: sharp on a phone, light on the Wi-Fi. */
const PICTURE = 960
const small = document.createElement('canvas')

/** A small JPEG of what was just drawn. Scaling happens on the GPU, so the show never waits for it. Call right after a draw. */
function capture(request: number, isPrivate: boolean): void {
  const failed = (error: unknown): void => {
    warn('output-picture', error)
    window.output.captured(request, null, isPrivate)
  }
  const scale = Math.min(1, PICTURE / Math.max(canvas.width, canvas.height))
  small.width = Math.max(1, Math.round(canvas.width * scale))
  small.height = Math.max(1, Math.round(canvas.height * scale))
  const ctx = small.getContext('2d')
  if (!ctx) {
    failed(Object.assign(new Error('No 2D context'), { code: 'NO_CONTEXT' }))
    return
  }
  ctx.drawImage(canvas, 0, 0, small.width, small.height)
  small.toBlob((blob) => {
    if (!blob) {
      failed(Object.assign(new Error('No picture'), { code: 'NO_BLOB' }))
      return
    }
    blob.arrayBuffer().then((jpeg) => window.output.captured(request, jpeg, isPrivate), failed)
  }, 'image/jpeg', 0.7)
}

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
  let wanted: number | null = null
  window.output.onCapture((request) => {
    wanted = request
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
    if (wanted !== null) {
      capture(wanted, Boolean(front.stage))
      wanted = null
    }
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
