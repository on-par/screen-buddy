import { copyFileSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { expect, test, type Page } from '@playwright/test'
import { addScreen, launch, pickNext, type Launched } from './app'

const LOGO = resolve(import.meta.dirname, '../build/icon-1024.png')
/** A picture one pixel wide. */
const PIXEL = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII='
let launched: Launched
test.afterEach(async () => {
  await launched.close()
})

/** What each output drew, by display: the slide's words, "logo" file names, or nothing at all. */
const drawn = async () => Object.fromEntries((await launched.outputs()).map((o) => [
  o.displayId ?? 'window', o.frame?.layers.map((l) => (l.kind === 'background' ? 'background' : l.text ?? l.media))]))
const words = async () => (await drawn())['2']?.at(-1)
const black = (control: Page) => control.getByRole('button', { name: 'Black' })
const logo = (control: Page) => control.getByRole('group', { name: 'Cover audience screens' }).getByRole('button', { name: 'Logo' })
const slideLayer = (control: Page) => control.getByLabel('Slide layer', { exact: true })

test('B and L cover the audience, leave the live cue alone and let go cleanly; the logo is chosen in Settings and kept', async () => {
  launched = await launch(undefined, undefined, mkdtempSync(join(tmpdir(), 'screen-buddy-fresh-')))
  const { control, userData } = launched
  await addScreen(control, 'Main', 'Projector')
  await control.getByRole('button', { name: 'Go Live' }).click()
  await expect.poll(drawn).toEqual({ '2': ['background', expect.any(String)] })
  const first = await drawn()
  const title = await launched.title()

  await control.keyboard.press('b')
  await expect.poll(drawn).toEqual({ '2': [] })
  await expect(black(control)).toHaveAttribute('aria-pressed', 'true')
  await expect(slideLayer(control)).toHaveAttribute('data-state', 'filled')
  await control.keyboard.press('b')
  await expect.poll(drawn).toEqual(first)
  expect(await launched.title()).toBe(title)

  // L without a logo says so and changes nothing.
  await expect(logo(control)).toBeDisabled()
  await control.keyboard.press('l')
  await expect(control.getByRole('status')).toHaveCount(1)
  expect(await drawn()).toEqual(first)

  // Settings refuses what is not an image, then takes one. B typed in a panel is not a shortcut.
  const settings = control.getByRole('dialog', { name: 'Settings' })
  await control.getByRole('button', { name: 'Settings', exact: true }).click()
  const broken = join(mkdtempSync(join(tmpdir(), 'screen-buddy-logo-')), 'broken.png')
  writeFileSync(broken, 'not an image')
  const picture = "document.querySelector('.settings img')?.naturalWidth ?? 0"
  await pickNext(launched, 'open', broken)
  await settings.getByRole('button', { name: /logo/i }).click()
  await expect(settings.getByRole('alert')).toBeVisible()
  await pickNext(launched, 'open', LOGO)
  await settings.getByRole('button', { name: /logo/i }).click()
  await expect(settings).toContainText('icon-1024.png')
  await expect(settings.getByRole('alert')).toHaveCount(0)
  await expect.poll(() => control.evaluate<number>(picture)).toBe(1024)

  // A new picture saved over the same file shows once it is chosen again.
  const mine = join(mkdtempSync(join(tmpdir(), 'screen-buddy-logo-')), 'mine.png')
  copyFileSync(LOGO, mine)
  await pickNext(launched, 'open', mine)
  await settings.getByRole('button', { name: /change logo/i }).click()
  await expect(settings).toContainText('mine.png')
  await expect.poll(() => control.evaluate<number>(picture)).toBe(1024)
  writeFileSync(mine, Buffer.from(PIXEL, 'base64'))
  await settings.getByRole('button', { name: /change logo/i }).click()
  await expect.poll(() => control.evaluate<number>(picture)).toBe(1)
  await pickNext(launched, 'open', LOGO)
  await settings.getByRole('button', { name: /change logo/i }).click()
  await expect(settings).toContainText('icon-1024.png')
  await control.keyboard.press('b')
  await control.keyboard.press('Escape')
  await expect(settings).toHaveCount(0)
  expect(await drawn()).toEqual(first)

  // Move on behind the logo, swap to Black and back out: the new slide is there.
  await control.keyboard.press('l')
  await expect.poll(drawn).toEqual({ '2': ['icon-1024.png'] })
  await control.keyboard.press('Space')
  await expect(control.getByRole('tab', { selected: true }).locator('small')).toHaveAttribute('data-kind', 'song')
  expect(await drawn()).toEqual({ '2': ['icon-1024.png'] })
  await black(control).click()
  await expect.poll(drawn).toEqual({ '2': [] })
  await black(control).click()
  await expect.poll(async () => (await drawn())['2']?.length).toBe(2)
  expect(await words()).not.toBe(first['2']?.at(-1))

  // The logo is this Mac's: it is still there after a relaunch.
  await launched.close()
  launched = await launch(undefined, undefined, userData)
  await expect(logo(launched.control)).toBeEnabled()
})

test('a Stage screen keeps its words while the audience sees black', async () => {
  launched = await launch(undefined, undefined, mkdtempSync(join(tmpdir(), 'screen-buddy-fresh-')))
  const { control } = launched
  await addScreen(control, 'Main', 'Projector')
  await addScreen(control, 'Stage', 'Lobby TV')
  await control.getByRole('button', { name: 'Stage settings' }).click()
  await control.getByRole('dialog').getByRole('button', { name: 'Stage', exact: true }).click()
  // The choice closes the panel. Esc here could land after that and clear the screens.
  await expect(control.getByRole('dialog')).toHaveCount(0)
  await control.getByRole('button', { name: 'Go Live' }).click()
  await expect.poll(async () => (await drawn())['3']?.length).toBeGreaterThan(0)
  const stage = (await drawn())['3']
  await control.keyboard.press('b')
  await expect.poll(async () => (await drawn())['2']).toEqual([])
  expect((await drawn())['3']).toEqual(stage)
})
