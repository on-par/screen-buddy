import { resolve } from 'node:path'
import { _electron as electron, expect, test, type ElectronApplication, type Page } from '@playwright/test'

const windowShowing = (app: ElectronApplication, page: string): Page => {
  const win = app.windows().find((w) => w.url().includes(`/${page}/`))
  if (!win) throw new Error(`no ${page} window`)
  return win
}

test('launches with a control window and an output window', async () => {
  const app = await electron.launch({ args: [resolve(import.meta.dirname, '..')] })
  try {
    await expect.poll(async () => (await Promise.all(app.windows().map((w) => w.title()))).toSorted()).toEqual([
      'Screen Buddy',
      'Screen Buddy Output',
    ])
    await expect(windowShowing(app, 'control').getByRole('heading', { name: 'Screen Buddy' })).toBeVisible()
    await expect(windowShowing(app, 'output').locator('body')).toHaveAttribute('data-renderer', 'webgl2')
  } finally {
    await app.close()
  }
})
