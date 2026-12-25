import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, test, type Page } from '@playwright/test'
import { addScreen, launch, laptop, pickNext, projector, tv, type Launched } from './app'

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64')
const SECONDS = 8

let launched: Launched
test.afterEach(async () => {
  await launched.close()
})

/**
 * Records a real video in the app's own Chromium (no media files live in the repo): red for the first half, then blue.
 * A string, because it runs in the page and these tests are typed for Node.
 */
const recordClip = (page: Page) => page.evaluate<number[]>(`(async () => {
  const canvas = Object.assign(document.createElement('canvas'), { width: 160, height: 90 })
  const pen = canvas.getContext('2d')
  const recorder = new MediaRecorder(canvas.captureStream(15), { mimeType: 'video/mp4;codecs=vp9' })
  const parts = []
  recorder.addEventListener('dataavailable', (event) => parts.push(event.data))
  const stopped = new Promise((resolve) => recorder.addEventListener('stop', resolve))
  const began = performance.now()
  const paint = () => {
    pen.fillStyle = performance.now() - began < ${SECONDS * 500} ? '#ff0000' : '#0000ff'
    pen.fillRect(0, 0, 160, 90)
  }
  paint()
  recorder.start()
  const timer = setInterval(paint, 50)
  await new Promise((resolve) => setTimeout(resolve, ${SECONDS * 1000}))
  clearInterval(timer)
  recorder.stop()
  await stopped
  return [...new Uint8Array(await new Blob(parts).arrayBuffer())]
})()`)

/** The color in the middle of each output's window: what the room sees. */
const colors = () => launched.app.evaluate(async ({ BrowserWindow }) => {
  const outputs = BrowserWindow.getAllWindows().filter((w) => w.webContents.getURL().includes('/output/'))
  return Promise.all(outputs.map(async (output) => {
    const image = await output.webContents.capturePage({ x: 240, y: 135, width: 1, height: 1 })
    const [blue = 0, green = 0, red = 0] = image.toBitmap()
    return red > 180 && blue < 90 && green < 90 ? 'red' : blue > 180 && red < 90 && green < 90 ? 'blue' : red + green + blue < 30 ? 'black' : 'other'
  }))
})

/** Every picture the outputs draw from now on, not just the ones a screenshot happens to catch. A string, as above. */
const watchFrames = `(() => {
  const gl = document.querySelector('canvas').getContext('webgl2')
  const pixel = new Uint8Array(4)
  window.blackFrames = 0
  const look = () => {
    gl.readPixels(gl.drawingBufferWidth / 2, gl.drawingBufferHeight / 2, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel)
    if (pixel[0] + pixel[1] + pixel[2] < 30) window.blackFrames++
    requestAnimationFrame(look)
  }
  requestAnimationFrame(look)
})()`

const inOutputs = (script: string) => launched.app.evaluate(({ BrowserWindow }, code) => Promise.all(
  BrowserWindow.getAllWindows().filter((w) => w.webContents.getURL().includes('/output/')).map((w) => w.webContents.executeJavaScript(code) as Promise<unknown>),
), script)

const showing = async () => (await launched.outputs()).map((o) => o.frame?.layers.map((l) => l.media ?? l.kind).join())

test('a real video on two screens follows a seek, then holds, loops, clears or advances at its end (A3)', async () => {
  test.setTimeout(240_000)
  launched = await launch(undefined, [laptop, projector, tv])
  const { control } = launched
  const dir = mkdtempSync(join(tmpdir(), 'screen-buddy-clip-'))
  writeFileSync(join(dir, 'clip.mp4'), Buffer.from(await recordClip(control)))
  writeFileSync(join(dir, 'after.png'), PNG)
  await control.getByRole('button', { name: 'Media', exact: true }).click()
  for (const [title, name] of [['clip', 'clip.mp4'], ['after', 'after.png']] as const) {
    await pickNext(launched, 'open', join(dir, name))
    await control.getByRole('button', { name: 'Add media…' }).click()
    await control.getByRole('button', { name, exact: true }).click()
    await control.getByRole('group', { name: `Use ${name}` }).getByRole('button', { name: 'Add to service' }).click()
    await control.getByRole('tab', { name: title }).waitFor()
  }
  await addScreen(control, 'Main', 'Projector')
  await addScreen(control, 'Lobby', 'Lobby TV')
  await control.getByRole('button', { name: 'Go Live' }).click()
  await expect.poll(showing).toEqual(['', ''])

  const transport = control.getByRole('region', { name: 'Video transport' })
  const seek = transport.getByRole('slider', { name: 'Seek video' })
  /** Takes the clip, stops it, picks the end mode and drops the playhead a little before the end. */
  const nearTheEnd = async (mode: string) => {
    await control.getByRole('tab', { name: 'clip' }).click()
    await control.getByRole('button', { name: /^Cue 01 Video/ }).click()
    await transport.getByRole('button', { name: 'Pause' }).click()
    await transport.getByLabel('At end').selectOption({ label: mode })
    const box = await seek.boundingBox()
    await seek.click({ position: { x: (box?.width ?? 0) * 0.8, y: (box?.height ?? 0) / 2 } })
    // Paused, the seek shows the new position's picture on both screens, and nothing ends.
    await expect.poll(colors).toEqual(['blue', 'blue'])
    await transport.getByRole('button', { name: 'Play' }).click()
  }

  await nearTheEnd('Hold last frame')
  await expect(transport).toContainText('ENDED')
  expect(await colors()).toEqual(['blue', 'blue'])
  expect(await showing()).toEqual(['clip.mp4', 'clip.mp4'])

  await inOutputs(watchFrames)
  await nearTheEnd('Loop')
  await expect.poll(colors).toEqual(['red', 'red'])
  await expect.poll(colors, { timeout: SECONDS * 1000 }).toEqual(['blue', 'blue'])
  // Seeking and looping keep the last picture up until the next one is ready.
  expect(await inOutputs('window.blackFrames')).toEqual([0, 0])

  await nearTheEnd('Clear slide')
  await expect.poll(showing).toEqual(['', ''])
  await expect.poll(colors).toEqual(['black', 'black'])

  await nearTheEnd('Next cue')
  await expect.poll(showing).toEqual(['after.png', 'after.png'])
})
