import { expect, test, type Page } from '@playwright/test'
import { addScreen, addSong, launch, type Launched } from './app'

let launched: Launched
test.afterEach(async () => {
  await launched.close()
})

/** Another device's browser: a plain window of its own at phone size, with none of the app's preloads. */
async function openPhone({ app }: Launched, address: string): Promise<Page> {
  const opened = app.waitForEvent('window')
  await app.evaluate(({ BrowserWindow }, url) => {
    const win = new BrowserWindow({ width: 390, height: 760, show: false, webPreferences: { partition: 'phone', backgroundThrottling: false } })
    void win.loadURL(url)
  }, `http://${address}/`)
  return opened
}

/** The brightest value in the picture of `name`, 0 to 255: white words on black are well above none. */
const brightest = (page: Page, name: string): Promise<number> =>
  page.evaluate<number>(`(() => {
    const img = document.querySelector('img[alt="What ${name} is showing"]')
    if (!img || !img.naturalWidth) return -1
    const canvas = document.createElement('canvas')
    canvas.width = img.naturalWidth
    canvas.height = img.naturalHeight
    const ctx = canvas.getContext('2d')
    ctx.drawImage(img, 0, 0)
    return ctx.getImageData(0, 0, canvas.width, canvas.height).data.reduce((most, value, i) => (i % 4 ? most : Math.max(most, value)), 0)
  })()`)

test('a phone joins with the code, sees the live screen, and Stage screens only when shared', async () => {
  test.slow() // Several animated previews without a GPU take most of the usual minute.
  launched = await launch()
  const { control } = launched
  const button = (name: string) => control.getByRole('button', { name, exact: true })
  await addScreen(control, 'Main', 'Projector')
  await addScreen(control, 'Band', 'Lobby TV')
  await button('Band settings').click()
  await button('Stage').click()
  await control.keyboard.press('Escape')
  await addSong(control, 'First Song', 'Line one\n\nLine two')

  await button('Watch').click()
  await button('Turn on').click()
  await expect(control.getByRole('img', { name: 'QR code to watch from a phone' })).toBeVisible()
  const address = await control.locator('.watch-settings dd').first().innerText()
  const code = await control.locator('.watch-settings dd').nth(1).innerText()

  const phone = await openPhone(launched, address)
  const live = (name: string) => phone.getByRole('button', { name: new RegExp(name) }).getByText('LIVE', { exact: true })
  await expect(phone.getByLabel(/6-digit code/)).toBeVisible()
  await phone.getByLabel(/6-digit code/).fill('000 00')
  await phone.getByRole('button', { name: 'Watch' }).click()
  await expect(phone.getByRole('alert')).toHaveText('That code is not right.')
  await phone.getByLabel(/6-digit code/).fill(code)
  await phone.getByRole('button', { name: 'Watch' }).click()
  await expect(phone.getByRole('button', { name: /Main/ })).toContainText('Not live')
  await expect(phone.getByRole('button', { name: /Band/ })).toContainText('Kept private')
  await expect(button('Watch · 1')).toBeVisible()

  await control.keyboard.press('Escape')
  await button('Go Live').click()
  await control.keyboard.press('Space')
  await expect(live('Main')).toBeVisible({ timeout: 20_000 })
  await expect.poll(() => brightest(phone, 'Main'), { timeout: 20_000 }).toBeGreaterThan(200)
  await expect(phone.getByRole('button', { name: /Band/ })).toContainText('Kept private')

  await button('Watch · 1').click()
  await control.getByLabel('Include Stage screens').check()
  await expect(live('Band')).toBeVisible({ timeout: 20_000 })
  await phone.getByRole('button', { name: /Main/ }).click()
  await expect(phone.getByRole('button', { name: /Band/ })).toBeHidden()
  // On its side, the whole picture still fits: nothing is cut off at the bottom.
  await phone.setViewportSize({ width: 852, height: 393 })
  await expect.poll(() => phone.evaluate<boolean>(`(() => {
    const img = document.querySelector('.screen:not([hidden]) img')
    return img.getBoundingClientRect().height <= img.parentElement.getBoundingClientRect().height
  })()`)).toBe(true)
  await phone.goBack()
  await expect(phone.getByRole('button', { name: /Band/ })).toBeVisible()

  await button('Turn off').click()
  await expect(phone.getByRole('status')).toContainText('Lost contact')
  await expect(phone.getByRole('button', { name: /Main/ })).toContainText('Picture has stopped')
  await expect(live('Main')).toBeHidden()
})
