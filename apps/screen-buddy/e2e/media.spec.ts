import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, test } from '@playwright/test'
import { addScreen, launch, type Launched } from './app'

// A 1×1 PNG, written at run time: no media files live in the repo.
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64')

let launched: Launched
test.afterEach(async () => {
  await launched.app.close()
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
  await control.getByRole('button', { name: 'Background…' }).click()
  await control.getByRole('button', { name: /Video or image/ }).click()
  await expect.poll(layersOf).toEqual(['background:backdrop.png'])
  await expect(control.getByRole('complementary', { name: 'Layers' })).toContainText('Default · still')

  // G7: a file the probe cannot play is refused and adds nothing.
  await pickNext(join(dir, 'broken.mp4'))
  await control.getByRole('button', { name: 'Add media…' }).click()
  await expect(control.getByRole('alert')).toHaveText("broken.mp4: Media can't be played. Convert it to H.264 MP4.")
  await expect(control.getByRole('tab')).toHaveCount(0)

  // A3: an image cue goes on the Slide layer over the background.
  await pickNext(join(dir, 'welcome.png'))
  await control.getByRole('button', { name: 'Add media…' }).click()
  await control.getByRole('tab', { name: 'welcome' }).click()
  await control.getByRole('button', { name: /^Cue 01 Image/ }).click()
  await expect.poll(layersOf).toEqual(['background:backdrop.png', 'media:welcome.png'])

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
