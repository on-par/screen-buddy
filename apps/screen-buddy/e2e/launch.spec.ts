// Opening the app or a service from outside: a second copy, and Finder's "open this file".
import { spawn } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { expect, test } from '@playwright/test'
import { addScreen, addSong, launch, pickNext, slides, type Launched } from './app'

let launched: Launched
test.afterEach(async () => {
  await launched.close()
})

const tabs = (l: Launched) => l.control.getByRole('tablist', { name: 'Service items' }).getByRole('tab')

/** Saves the open service, with one song, as `name`; then starts a new, empty one. Returns the file. */
async function savedService(name: string): Promise<string> {
  const { control } = launched
  const file = join(mkdtempSync(join(tmpdir(), 'screen-buddy-services-')), `${name}.screenbuddy`)
  await addSong(control, 'Grace', 'Amazing grace')
  await pickNext(launched, 'save', file)
  await control.keyboard.press('Meta+S')
  await expect.poll(() => existsSync(file)).toBe(true)
  await control.keyboard.press('Meta+N')
  await expect(tabs(launched)).toHaveCount(0)
  return file
}

test('a second copy with the same data folder hands its file to the first and quits', async () => {
  launched = await launch()
  const file = await savedService('Sunday')
  const { spawnfile } = launched.app.process()
  const second = spawn(spawnfile, [`--user-data-dir=${launched.userData}`, resolve(import.meta.dirname, '..'), file], {
    env: { ...process.env, SCREEN_BUDDY_E2E: '1', SCREEN_BUDDY_HEADLESS: '1' },
    stdio: 'ignore',
  })
  expect(await new Promise((done) => second.once('exit', done))).toBe(0)
  await expect(tabs(launched)).toHaveText(['Grace'])
  await expect.poll(() => launched.title()).toBe('Screen Buddy – Sunday')
})

test('a failure leaves its warn line in the log of this data folder', async () => {
  launched = await launch()
  const broken = join(mkdtempSync(join(tmpdir(), 'screen-buddy-services-')), 'Broken.screenbuddy')
  writeFileSync(broken, '{')
  await pickNext(launched, 'open', broken)
  await launched.control.keyboard.press('Meta+O')
  await launched.control.getByRole('button', { name: 'OK' }).click()
  expect(readFileSync(join(launched.userData, 'logs', 'screen-buddy.log'), 'utf8')).toMatch(/^\S+Z v\S+ service-open failed code=BAD_JSON$/m)
})

test('a service opened from Finder opens off air, and is refused while live', async () => {
  launched = await launch()
  const { control } = launched
  const file = await savedService('Sunday')
  const openFromFinder = () => launched.app.evaluate(({ app }, path) => {
    app.emit('open-file', { preventDefault: () => undefined }, path)
  }, file)
  await openFromFinder()
  await expect(tabs(launched)).toHaveText(['Grace'])
  await expect.poll(() => launched.title()).toBe('Screen Buddy – Sunday')

  await control.keyboard.press('Meta+N')
  await expect(tabs(launched)).toHaveCount(0)
  await addSong(control, 'Doxology', 'Praise God')
  await addScreen(control, 'Main', 'Projector')
  await control.getByRole('button', { name: 'Go Live' }).click()
  await control.keyboard.press('Space')
  await expect.poll(() => slides(launched)).toEqual({ '2': 'Praise God' })
  await openFromFinder()
  await expect(control.getByRole('status').filter({ hasText: 'End the show before opening another service.' })).toBeVisible()
  await expect(tabs(launched)).toHaveText(['Doxology'])
  expect(await slides(launched)).toEqual({ '2': 'Praise God' })
})
