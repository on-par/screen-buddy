// Output window: raw WebGL2, no framework. M0 clears to one solid colour.
const CLEAR = [13 / 255, 14 / 255, 18 / 255, 1] as const

const canvas = document.createElement('canvas')
document.body.append(canvas)
const gl = canvas.getContext('webgl2')

if (gl) {
  const draw = (): void => {
    canvas.width = Math.round(canvas.clientWidth * devicePixelRatio)
    canvas.height = Math.round(canvas.clientHeight * devicePixelRatio)
    gl.viewport(0, 0, canvas.width, canvas.height)
    gl.clearColor(...CLEAR)
    gl.clear(gl.COLOR_BUFFER_BIT)
  }
  draw()
  addEventListener('resize', draw)
  document.body.dataset['renderer'] = 'webgl2'
} else {
  console.warn('[screen-buddy] output-webgl2 failed code=NO_WEBGL2')
  document.body.dataset['renderer'] = 'none'
}
