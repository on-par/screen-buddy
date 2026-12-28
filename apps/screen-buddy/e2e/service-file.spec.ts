// Save, reopen, recover (slice 2): the .screenbuddy file, the recovery file and quitting while live (13.4, 13.11, 14.6).
import { chmodSync, existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, test } from '@playwright/test'
import { addScreen, addSong, launch, pickNext, slides, type Launched } from './app'

let launched: Launched
test.afterEach(async () => {
  await launched.close()
})

const recovery = (userData: string) => join(userData, 'recovery', 'session.json')
const tabs = (l: Launched) => l.control.getByRole('tablist', { name: 'Service items' }).getByRole('tab')

test('AC 48, 49: ⌘S writes one file that reopens exactly; after a crash, Restore brings back the unsaved work; a clean quit leaves no recovery file', async () => {
  launched = await launch()
  const { control, userData } = launched
  const file = join(mkdtempSync(join(tmpdir(), 'screen-buddy-services-')), 'Sunday.screenbuddy')
  await addSong(control, 'Grace', 'Amazing grace\nHow sweet the sound\n\nThat saved a wretch')
  await expect.poll(() => launched.title()).toBe('Screen Buddy – Untitled service •')
  await pickNext(launched, 'save', file)
  await control.keyboard.press('Meta+S')
  await expect.poll(() => launched.title()).toBe('Screen Buddy – Sunday')
  expect(JSON.parse(readFileSync(file, 'utf8'))).toMatchObject({ schemaVersion: 1, items: [{ title: 'Grace' }] })

  // Unsaved work after the save, then a crash.
  await addSong(control, 'Doxology', 'Praise God')
  await expect.poll(() => launched.title()).toBe('Screen Buddy – Sunday •')
  await expect.poll(() => existsSync(recovery(userData)), { timeout: 4000 }).toBe(true)
  process.kill(launched.app.process().pid ?? 0, 'SIGKILL')
  await launched.app.waitForEvent('close')

  launched = await launch(undefined, undefined, userData)
  const ask = launched.control.getByRole('dialog', { name: 'Restore last session?' })
  await ask.getByRole('button', { name: 'Restore', exact: true }).click()
  await expect(tabs(launched)).toHaveText(['Grace', 'Doxology'])
  await expect.poll(() => launched.title()).toBe('Screen Buddy – Sunday •')
  await launched.control.keyboard.press('Meta+S')
  await expect.poll(() => launched.title()).toBe('Screen Buddy – Sunday')
  await Promise.all([launched.app.waitForEvent('close'), launched.quit()])
  expect(existsSync(recovery(userData))).toBe(false)

  // A clean relaunch opens the saved service with no question.
  launched = await launch(undefined, undefined, userData)
  await expect(tabs(launched)).toHaveText(['Grace', 'Doxology'])
  await expect(launched.control.getByRole('dialog')).toHaveCount(0)
})

test('after a crash, a saved service that is damaged offers the last autosave', async () => {
  launched = await launch()
  const { control, userData } = launched
  const file = join(mkdtempSync(join(tmpdir(), 'screen-buddy-services-')), 'Sunday.screenbuddy')
  await addSong(control, 'Grace', 'Amazing grace')
  await pickNext(launched, 'save', file)
  await control.keyboard.press('Meta+S')
  await expect.poll(() => launched.title()).toBe('Screen Buddy – Sunday')
  await addSong(control, 'Doxology', 'Praise God')
  await expect.poll(() => existsSync(recovery(userData)), { timeout: 4000 }).toBe(true)
  process.kill(launched.app.process().pid ?? 0, 'SIGKILL')
  await launched.app.waitForEvent('close')
  writeFileSync(file, '{broken')

  launched = await launch(undefined, undefined, userData)
  await launched.control.getByRole('dialog', { name: 'Restore last session?' }).getByRole('button', { name: "Don't restore" }).click()
  await launched.control.getByRole('dialog', { name: "This service can't be opened." }).getByRole('button', { name: 'Open last autosave' }).click()
  await expect(tabs(launched)).toHaveText(['Grace', 'Doxology'])
  await expect.poll(() => launched.title()).toBe('Screen Buddy – Sunday •')
})

test("AC 50, 51: a broken file or one from a newer version can't be opened and is left byte for byte", async () => {
  launched = await launch()
  const dir = mkdtempSync(join(tmpdir(), 'screen-buddy-services-'))
  const cases: [string, string, string][] = [
    ['Broken.screenbuddy', '{"schemaVersion": 1, "items": [', "This service can't be opened."],
    ['Newer.screenbuddy', JSON.stringify({ schemaVersion: 9, name: 'Later' }), 'This service was made with a newer Screen Buddy. Update the app to open it.'],
  ]
  for (const [name, text, title] of cases) {
    const path = join(dir, name)
    writeFileSync(path, text)
    await pickNext(launched, 'open', path)
    await launched.control.keyboard.press('Meta+O')
    const dialog = launched.control.getByRole('dialog', { name: title })
    await dialog.getByRole('button', { name: 'OK' }).click()
    await expect(dialog).toHaveCount(0)
    expect(readFileSync(path, 'utf8')).toBe(text)
  }
  await expect.poll(() => launched.title()).toBe('Screen Buddy – Untitled service')
})

test("AC 54: a failed save says so and the work stays open", async () => {
  launched = await launch()
  const dir = mkdtempSync(join(tmpdir(), 'screen-buddy-readonly-'))
  chmodSync(dir, 0o500)
  await addSong(launched.control, 'Grace', 'Amazing grace')
  await pickNext(launched, 'save', join(dir, 'Sunday.screenbuddy'))
  await launched.control.keyboard.press('Meta+S')
  await expect(launched.control.getByRole('status').filter({ hasText: "Couldn't save. Your work is still open." })).toBeVisible()
  await expect(tabs(launched)).toHaveText(['Grace'])
  await expect.poll(() => launched.title()).toBe('Screen Buddy – Untitled service •')
  // The toast tries the same place again, or asks for another.
  const toast = launched.control.getByRole('status').filter({ hasText: "Couldn't save." })
  await toast.getByRole('button', { name: 'Try again' }).click()
  await expect(toast).toBeVisible()
  await expect.poll(() => launched.title()).toBe('Screen Buddy – Untitled service •')
  await pickNext(launched, 'save', join(mkdtempSync(join(tmpdir(), 'screen-buddy-services-')), 'Elsewhere.screenbuddy'))
  await toast.getByRole('button', { name: 'Save As…' }).click()
  await expect.poll(() => launched.title()).toBe('Screen Buddy – Elsewhere')
  await expect(toast).toHaveCount(0)
  chmodSync(dir, 0o700)
})

test("13.4: quitting while live asks first; Stay keeps every screen live, Quit quits", async () => {
  launched = await launch()
  const { control } = launched
  await addSong(control, 'Grace', 'Amazing grace')
  await addScreen(control, 'Main', 'Projector')
  await control.getByRole('button', { name: 'Go Live' }).click()
  await control.keyboard.press('Space')
  await expect.poll(() => slides(launched)).toEqual({ '2': 'Amazing grace' })
  await launched.quit()
  const ask = control.getByRole('dialog', { name: "You're live. Quit and black out every screen?" })
  await ask.getByRole('button', { name: 'Stay' }).click()
  await expect(ask).toHaveCount(0)
  await expect.poll(() => slides(launched)).toEqual({ '2': 'Amazing grace' })
  await launched.quit()
  await Promise.all([launched.app.waitForEvent('close'), ask.getByRole('button', { name: 'Quit' }).click()])
})
