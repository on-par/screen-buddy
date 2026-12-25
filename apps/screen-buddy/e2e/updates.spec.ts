// The update card (ADR-013). Test runs never reach the real updater: main's messages are sent by hand.
import { expect, test } from '@playwright/test'
import type { UpdateEvent } from '../src/shared/update'
import { launch, type Launched } from './app'

let launched: Launched
test.beforeEach(async () => {
  launched = await launch()
})
test.afterEach(() => launched.close())

const say = (event: UpdateEvent) => launched.app.evaluate(({ BrowserWindow }, update) => {
  BrowserWindow.getAllWindows().find((w) => w.webContents.getURL().includes('/control/'))?.webContents.send('update:event', update)
}, event)
const available: UpdateEvent = { type: 'available', info: { version: '9.9.9', url: 'https://example.test/v9.9.9', notes: ['Faster slides', 'Fixes'] } }

test('offers an update, follows the download, and offers the restart', async () => {
  const card = launched.control.getByRole('region', { name: 'Software update' })
  await expect(card).toHaveCount(0)
  await say(available)
  await expect(card.getByRole('heading', { name: 'Screen Buddy 9.9.9 is available' })).toBeVisible()
  await expect(card.getByRole('listitem')).toHaveText(['Faster slides', 'Fixes'])
  await expect(card.getByRole('button', { name: 'Download' })).toBeVisible()

  await say({ type: 'downloading', receivedBytes: 50_000_000, totalBytes: 100_000_000, percent: 50 })
  await expect(card.getByRole('progressbar', { name: 'Download progress' })).toHaveAttribute('value', '50')
  await expect(card).toContainText('50.0 MB of 100.0 MB')

  await card.getByRole('button', { name: 'Later' }).click()
  await expect(card).toHaveCount(0)
  await say({ type: 'ready' })
  const restart = card.getByRole('button', { name: 'Install & Restart' })
  await expect(restart).toBeVisible()
  // A click leaves it unfocused, so Space goes on taking cues.
  await restart.click()
  await expect(restart).not.toBeFocused()
})

test('the show’s keys work while the card is open', async () => {
  await say(available)
  await expect(launched.control.getByRole('region', { name: 'Software update' })).toBeVisible()
  await launched.control.keyboard.press('t')
  await expect(launched.control.locator('.style-panel')).toBeVisible()
})

test('a check with nothing to install answers in a toast', async () => {
  await say({ type: 'up-to-date', version: '0.1.0' })
  await expect(launched.control.locator('.toast')).toHaveText('Screen Buddy 0.1.0 is up to date.')
  await say({ type: 'check-failed' })
  await expect(launched.control.locator('.toast')).toHaveText("Couldn't check for updates. Check your connection and try again.")
})

test('Check for Updates… is in the app menu, off outside the packaged app', async () => {
  const item = await launched.app.evaluate(({ Menu }) => {
    const found = Menu.getApplicationMenu()?.items[0]?.submenu?.items.find(({ label }) => label === 'Check for Updates…')
    return found && { enabled: found.enabled }
  })
  expect(item).toEqual({ enabled: false })
})
