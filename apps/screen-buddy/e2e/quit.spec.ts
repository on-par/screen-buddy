import { expect, test } from '@playwright/test'
import { addScreen, addSong, launch, slides, type Launched } from './app'

let launched: Launched
test.afterEach(async () => {
  await launched.close()
})

test('Stay preserves the live picture when closing the control window or quitting the app (29)', async () => {
  launched = await launch()
  const { app, control } = launched
  await addSong(control, 'Welcome', 'Welcome everyone')
  await addScreen(control, 'Main', 'Projector')
  await control.getByRole('button', { name: 'Go Live' }).click()
  await control.keyboard.press('Space')
  await expect.poll(() => slides(launched)).toEqual({ '2': 'Welcome everyone' })

  const ask = control.getByRole('dialog', { name: "You're live. Quit and black out every screen?" })
  for (const action of ['close', 'quit']) {
    await app.evaluate(({ app: application, BrowserWindow }, attempt) => {
      if (attempt === 'quit') application.quit()
      else BrowserWindow.getAllWindows().find(w => w.webContents.getURL().includes('/control/'))?.close()
    }, action)
    await ask.getByRole('button', { name: 'Stay' }).click()
    await expect(ask).toHaveCount(0)
    await expect(control.getByRole('button', { name: 'LIVE', exact: true })).toBeVisible()
    expect(await slides(launched)).toEqual({ '2': 'Welcome everyone' })
  }
})
