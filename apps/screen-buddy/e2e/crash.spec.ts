// A page that crashes comes back by itself, and the rest of the show does not notice.
import { expect, test } from '@playwright/test'
import { addScreen, addSong, launch, slides, type Launched } from './app'

let launched: Launched
test.afterEach(async () => {
  await launched.close()
})

/** Kills a window's page, as running out of memory would. Returns the window's id. */
const crash = ({ app }: Launched, page: string): Promise<number | undefined> =>
  app.evaluate(({ BrowserWindow }, part) => {
    const win = BrowserWindow.getAllWindows().find((w) => w.webContents.getURL().includes(part))
    win?.webContents.forcefullyCrashRenderer()
    return win?.id
  }, page)

/** The ids of the output windows open now. */
const outputIds = ({ app }: Launched): Promise<number[]> =>
  app.evaluate(({ BrowserWindow }) =>
    BrowserWindow.getAllWindows().filter((w) => w.webContents.getURL().includes('/output/')).map((w) => w.id))

async function live() {
  launched = await launch()
  const { control } = launched
  await addSong(control, 'Grace', 'Amazing grace\n\nThat saved a wretch')
  await addScreen(control, 'Main', 'Projector')
  await addScreen(control, 'Lobby', 'Lobby TV')
  await control.getByRole('button', { name: 'Go Live' }).click()
  await control.keyboard.press('Space')
  await control.keyboard.press('Space')
  await expect.poll(() => slides(launched)).toEqual({ '2': 'That saved a wretch', '3': 'That saved a wretch' })
}

test('an output whose page crashes opens again on the current cue; the other output stays open', async () => {
  await live()
  const before = await outputIds(launched)
  const crashed = await crash(launched, 'display=2')
  await expect.poll(async () => {
    const now = await outputIds(launched)
    return { open: now.length, same: now.filter((id) => before.includes(id)) }
  }).toEqual({ open: 2, same: before.filter((id) => id !== crashed) })
  await expect.poll(() => slides(launched)).toEqual({ '2': 'That saved a wretch', '3': 'That saved a wretch' })
  await expect(launched.control.getByText('Main live')).toBeVisible()
})

test('the control window comes back after its page crashes, still live, and the outputs never close', async () => {
  await live()
  const before = await outputIds(launched)
  await crash(launched, '/control/')
  // Playwright gives up on a page that crashed, so main asks the new one. Until it is there, asking fails.
  const inPage = (script: string): Promise<unknown> => launched.app.evaluate(({ BrowserWindow }, code) =>
    BrowserWindow.getAllWindows().find((w) => w.webContents.getURL().includes('/control/'))?.webContents.executeJavaScript(code), script)
  // Slides are pictures; the live one is the tile marked LIVE.
  await expect(async () => {
    expect(await inPage('document.body.innerText')).toMatch(/^Verse 2\nLIVE$/m)
  }).toPass({ timeout: 10_000 })
  expect(await outputIds(launched)).toEqual(before)
  expect(await slides(launched)).toEqual({ '2': 'That saved a wretch', '3': 'That saved a wretch' })
  expect(await inPage(`window.buddy.act({ type: 'prev' })`)).toEqual({ ok: true })
  await expect.poll(() => slides(launched)).toEqual({ '2': 'Amazing grace', '3': 'Amazing grace' })
})
