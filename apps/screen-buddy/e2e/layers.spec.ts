import { expect, test } from '@playwright/test'
import { launch } from './app'

test('layer buttons clear and restore the current picture independently (33)', async () => {
  const { control, app } = await launch(undefined, undefined, test.info().outputPath('profile'))
  try {
    const slide = control.getByLabel('Slide layer', { exact: true })
    await expect(slide.getByRole('button', { name: 'Clear Slide F2' })).toBeVisible({ timeout: 1500 })
    await slide.getByRole('button').click()
    await expect(slide).toHaveAttribute('data-state', 'cleared')
    await expect(control.getByLabel('Background layer', { exact: true })).toHaveAttribute('data-state', 'filled')
    await slide.getByRole('button', { name: 'Restore Slide F2' }).click()
    await expect(slide).toHaveAttribute('data-state', 'filled')
  } finally {
    await app.close()
  }
})
