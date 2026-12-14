// Output window: draws the latest snapshot from main every frame with the shared compositor. No framework.
import '@fontsource-variable/inter'
import '@fontsource-variable/bricolage-grotesque'
import '@fontsource-variable/geist-mono'
import type { Snapshot } from '../../shared/model'
import { createCompositor } from '../compositor'

const canvas = document.createElement('canvas')
document.body.append(canvas)
const compositor = createCompositor(canvas)

if (compositor) {
  let snapshot: Snapshot = { layers: [], transition: { kind: 'cut' }, at: 0 }
  let reported = ''
  window.output.onSnapshot((next) => {
    snapshot = next
  })
  const frame = (ms: number): void => {
    const width = Math.round(canvas.clientWidth * devicePixelRatio)
    const height = Math.round(canvas.clientHeight * devicePixelRatio)
    const drawn = compositor.draw(snapshot, width, height, ms / 1000)
    const key = JSON.stringify(drawn)
    if (key !== reported) {
      reported = key
      window.output.report(drawn)
    }
    requestAnimationFrame(frame)
  }
  requestAnimationFrame(frame)
  document.body.dataset['renderer'] = 'webgl2'
} else {
  document.body.dataset['renderer'] = 'none'
}
