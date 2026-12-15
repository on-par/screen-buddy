import { expect, test } from '@playwright/test'
import { addScreen, addSong, launch, slides } from './app'

test('Stay preserves the live picture when closing the control window or quitting the app (29)', async () => {
  const launched = await launch()
  const { app, control } = launched
  try {
    await addSong(control, 'Welcome', 'Welcome everyone')
    await addScreen(control, 'Main', 'Projector')
    await control.getByRole('button', { name: 'Go Live' }).click()
    await control.keyboard.press('Space')
    await expect.poll(() => slides(launched)).toEqual({ '2': 'Welcome everyone' })

    for (const action of ['close', 'quit']) {
      const prompt = await app.evaluate(({ app: application, BrowserWindow, dialog }, attempt) => {
        const previous = dialog.showMessageBox.bind(dialog)
        let message = ''
        dialog.showMessageBox = async (_parent, options?: Electron.MessageBoxOptions) => {
          message = options?.message ?? ''
          return { response: options?.buttons?.indexOf('Stay') ?? -1, checkboxChecked: false }
        }
        if (attempt === 'quit') application.quit()
        else BrowserWindow.getAllWindows().find(w => w.webContents.getURL().includes('/control/'))?.close()
        dialog.showMessageBox = previous
        return message
      }, action)
      expect(prompt).toBe("You're live. Quit and black out every screen?")
      await expect(control.getByRole('button', { name: 'LIVE', exact: true })).toBeVisible()
      expect(await slides(launched)).toEqual({ '2': 'Welcome everyone' })
    }
  } finally {
    await app.close()
  }
})
