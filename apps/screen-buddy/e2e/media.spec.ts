import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, test } from '@playwright/test'
import { addScreen, addSong, launch, type Launched } from './app'

// A 1×1 PNG, written at run time: no media files live in the repo.
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64')

let launched: Launched
test.afterEach(async () => {
  await launched.close()
})

/** The next native Open dialog answers with `path` (main's dialog cannot be clicked from a test). */
const pickNext = (path: string) =>
  launched.app.evaluate(({ dialog }, picked) => {
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [picked] })
  }, path)

const layersOf = async () => (await launched.outputs())[0]?.frame?.layers.map((l) => `${l.kind}:${l.media ?? l.text ?? ''}`)

test('a background for all songs, an image cue, a refused file and the media door (A2, A3, G7, Q-G)', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'screen-buddy-media-'))
  writeFileSync(join(dir, 'backdrop.png'), PNG)
  writeFileSync(join(dir, 'welcome.png'), PNG)
  writeFileSync(join(dir, 'broken.mp4'), 'not a video')
  launched = await launch()
  const { app, control } = launched
  await addScreen(control, 'Main', 'Projector')
  await control.getByRole('button', { name: 'Go Live' }).click()

  // A2: the background plays at once while nothing is live.
  await pickNext(join(dir, 'backdrop.png'))
  await control.getByRole('button', { name: 'Media', exact: true }).click()
  await control.getByRole('button', { name: 'Background…' }).click()
  await control.getByRole('button', { name: /Video or image/ }).click()
  await control.getByRole('button', { name: 'Apply live' }).click()
  await expect.poll(layersOf).toEqual(['background:backdrop.png'])
  await expect(control.getByRole('complementary', { name: 'Layers' })).toContainText('Default · still')

  // G7: a file the probe cannot play is refused and adds nothing.
  await pickNext(join(dir, 'broken.mp4'))
  await control.getByRole('button', { name: 'Add media…' }).click()
  await expect(control.getByRole('status').filter({ hasText: "broken.mp4: Media can't be played. Convert it to H.264 MP4." })).toBeVisible()
  await expect(control.getByRole('tab')).toHaveCount(0)

  // A3: an image cue goes on the Slide layer over the background.
  await pickNext(join(dir, 'welcome.png'))
  await control.getByRole('button', { name: 'Add media…' }).click()
  await control.getByRole('button', { name: 'welcome.png', exact: true }).click()
  await expect(control.getByRole('tab')).toHaveCount(0)
  await control.getByRole('group', { name: 'Use welcome.png' }).getByRole('button', { name: 'Add to service' }).click()
  await control.getByRole('tab', { name: 'welcome' }).click()
  await control.getByRole('button', { name: /^Cue 01 Image/ }).click()
  await expect.poll(layersOf).toEqual(['background:backdrop.png', 'media:welcome.png'])

  const edge = () => app.evaluate(async ({ BrowserWindow }) => {
    const output = BrowserWindow.getAllWindows().find(w => w.webContents.getURL().includes('/output/'))
    const image = await output?.webContents.capturePage({ x: 8, y: 100, width: 1, height: 1 })
    return image?.toBitmap().subarray(0, 3).join(',')
  })
  await expect.poll(edge).toBe('0,0,0')
  await control.getByRole('button', { name: 'Fill', exact: true }).click()
  await control.getByRole('button', { name: 'Apply live' }).click()
  await expect(control.getByRole('button', { name: 'Fill', exact: true })).toHaveAttribute('aria-pressed', 'true')
  await expect.poll(edge).not.toBe('0,0,0')
  await control.getByRole('button', { name: 'Choose a sound output' }).click()
  await expect(control.getByRole('slider', { name: 'Master volume' })).toHaveValue('100')
  await control.getByRole('button', { name: 'Done' }).click()

  // Q-G: the door serves files the service uses and nothing else.
  const status = (path: string) =>
    app.evaluate(async ({ session }, url) => (await session.defaultSession.fetch(url)).status, `sb-media://file/${encodeURIComponent(path)}`)
  expect(await status(join(dir, 'welcome.png'))).toBe(200)
  expect(await status(join(dir, 'broken.mp4'))).toBe(403)
  expect(await status('/etc/hosts')).toBe(403)

  // G10: one hidden audio window owns all sound.
  const windows = await app.evaluate(({ BrowserWindow }) =>
    BrowserWindow.getAllWindows().map((w) => ({ url: w.webContents.getURL(), visible: w.isVisible() })),
  )
  expect(windows.filter((w) => w.url.includes('/audio/')).map((w) => w.visible)).toEqual([false])
})

test('A4 a device list failure silences the saved output until it returns', async () => {
  launched = await launch()
  const { app, control } = launched
  const audio = app.windows().find(page => page.url().includes('/audio/'))
  if (!audio) throw new Error('Audio window missing')
  const change = (id: string) => audio.evaluate(`{
    navigator.mediaDevices.enumerateDevices = async () => {
      if (!"${id}") throw new Error("Unavailable")
      return [{ kind: "audiooutput", deviceId: "${id}", label: "Sanctuary" }]
    }
    navigator.mediaDevices.dispatchEvent(new Event("devicechange"))
  }`)
  await change('desk')
  await control.getByRole('button', { name: 'Choose a sound output' }).click()
  await control.getByRole('button', { name: 'Sanctuary' }).click()
  await control.getByRole('button', { name: 'Done' }).click()
  const connected = control.getByRole('button', { name: 'Sound: Sanctuary' })
  await expect(connected).toBeVisible()
  await change('')
  await expect(control.getByRole('button', { name: 'Sound output not found' })).toBeVisible()
  await change('desk-2')
  await expect(connected).toBeVisible()
  await expect(control.getByText('Sound output found. Sanctuary. Sound is on again.')).toBeVisible()
})

test('A2 a pending background selection cannot change the picture after Go Live', async () => {
  const file = join(mkdtempSync(join(tmpdir(), 'screen-buddy-late-')), 'song.png')
  writeFileSync(file, PNG)
  launched = await launch()
  const { app, control } = launched
  await addScreen(control, 'Main', 'Window on this Mac')
  await app.evaluate(({ dialog }, path) => {
    dialog.showOpenDialog = () => new Promise(resolve => {
      process.once('finishPicker', () => resolve({ canceled: false, filePaths: [path] }))
    })
  }, file)
  await expect(control.getByRole('dialog')).toHaveCount(0)
  await control.keyboard.press('Meta+Shift+M')
  await control.getByRole('button', { name: 'Background…' }).click()
  await control.getByRole('button', { name: /Video or image/ }).click()
  await expect.poll(() => app.evaluate(() => process.listenerCount('finishPicker') > 0)).toBe(true)
  await control.getByRole('button', { name: 'Go Live' }).click()
  await control.getByRole('button', { name: 'LIVE', exact: true }).waitFor()
  await app.evaluate(() => {
    const events: NodeJS.EventEmitter = process
    events.emit('finishPicker')
  })
  await expect(control.getByRole('status').filter({ hasText: 'The show went live' })).toBeVisible()
  await expect.poll(layersOf).toEqual([])
})

test('media dragged from the bin goes behind the words of one slide, or into the service as a cue', async () => {
  const file = join(mkdtempSync(join(tmpdir(), 'screen-buddy-bin-')), 'sunrise.png')
  writeFileSync(file, PNG)
  launched = await launch()
  const { control } = launched
  await addScreen(control, 'Main', 'Projector')
  await addSong(control, 'Grace', 'Amazing grace\nHow sweet the sound\n\nThat saved a wretch\nLike me')
  const cue = (n: string) => control.getByRole('button', { name: new RegExp(`^Cue ${n} `) })
  await cue('01').click()
  await control.getByRole('button', { name: 'Go Live' }).click()
  await pickNext(file)
  await control.getByRole('button', { name: 'Media', exact: true }).click()
  await control.getByRole('button', { name: 'Add media…' }).click()
  const tile = control.getByRole('button', { name: 'sunrise.png', exact: true })

  // Another slide changes at once and the live picture stays.
  await tile.dragTo(cue('02'))
  await expect(control.getByRole('button', { name: 'Remove sunrise.png from slide 02' })).toBeVisible()
  // A duplicate keeps it.
  await cue('02').click({ button: 'right' })
  await control.getByRole('menuitem', { name: 'Duplicate' }).click()
  await expect(control.getByRole('button', { name: 'Remove sunrise.png from slide 03' })).toBeVisible()
  await expect.poll(async () => (await layersOf())?.[0]).toBe('background:aurora')
  await cue('02').click()
  await expect.poll(async () => (await layersOf())?.[0]).toBe('background:sunrise.png')

  // The live slide asks first.
  await control.getByRole('button', { name: 'Remove sunrise.png from slide 02' }).click()
  await expect.poll(async () => (await layersOf())?.[0]).toBe('background:sunrise.png')
  await control.getByRole('button', { name: 'Apply live' }).click()
  await expect.poll(async () => (await layersOf())?.[0]).toBe('background:aurora')

  await tile.dragTo(control.getByRole('tab', { name: 'Grace' }))
  await expect(control.getByRole('tablist', { name: 'Service items' }).getByRole('tab')).toHaveText(['sunrise', 'Grace'])
})
