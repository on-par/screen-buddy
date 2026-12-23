// Service templates: save the service as a named template, then start new services from it.
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, test, type Page } from '@playwright/test'
import { addScreen, addSong, launch, pickNext, type Launched } from './app'

let launched: Launched
test.afterEach(async () => {
  await launched.close()
})

const tabs = (control: Page) => control.getByRole('tablist', { name: 'Service items' }).getByRole('tab')
async function templates(control: Page) {
  await control.getByRole('button', { name: 'Templates', exact: true }).click()
  return control.getByRole('dialog', { name: 'Templates' })
}

test('a saved template starts new services that never change it, off air only and never over unsaved work', async () => {
  launched = await launch()
  const { control, userData } = launched
  await addSong(control, 'Grace', 'Amazing grace')
  await addSong(control, 'Doxology', 'Praise God')
  await control.getByLabel('Transition').selectOption('0.8')

  let popover = await templates(control)
  await popover.getByLabel('Save this service as a template').fill('9:30')
  await popover.getByRole('button', { name: 'Save template' }).click()
  await expect(popover.getByRole('alert')).toContainText('Use a name without')
  await popover.getByLabel('Save this service as a template').fill('Sunday worship')
  await popover.getByRole('button', { name: 'Save template' }).click()
  await expect(popover).toHaveCount(0)
  await expect(control.getByRole('status').filter({ hasText: 'Saved template Sunday worship.' })).toBeVisible()

  // Unsaved work: asked first.
  popover = await templates(control)
  await popover.getByRole('button', { name: 'New service from Sunday worship' }).click()
  await control.getByRole('dialog', { name: 'Discard unsaved changes?' }).getByRole('button', { name: 'Discard changes' }).click()
  await expect.poll(() => launched.title()).toBe('Sunday worship')
  await expect(tabs(control)).toHaveText(['Grace', 'Doxology'])
  await expect(control.getByLabel('Transition')).toHaveValue('0.8')

  // Change the new service and save it to its own file.
  await tabs(control).filter({ hasText: 'Grace' }).click()
  await control.getByRole('button', { name: 'Delete', exact: true }).click()
  await expect(tabs(control)).toHaveText(['Doxology'])
  await pickNext(launched, 'save', join(mkdtempSync(join(tmpdir(), 'screen-buddy-services-')), 'This week.screenbuddy'))
  await control.keyboard.press('Meta+S')
  await expect.poll(() => launched.title()).toBe('This week')

  // On air: refused.
  await addScreen(control, 'Main', 'Projector')
  await control.getByRole('button', { name: 'Go Live' }).click()
  popover = await templates(control)
  await popover.getByRole('button', { name: 'New service from Sunday worship' }).click()
  await expect(control.getByRole('status').filter({ hasText: 'End the show before opening another service.' })).toBeVisible()
  await expect(tabs(control)).toHaveText(['Doxology'])
  await control.getByRole('button', { name: 'LIVE', exact: true }).click()
  await control.getByRole('dialog', { name: 'End show' }).getByRole('button', { name: 'End show' }).click()
  await expect(control.getByRole('button', { name: 'Go Live' })).toBeVisible()
  await Promise.all([launched.app.waitForEvent('close'), launched.quit()])

  // After a relaunch the template is still there, as it was saved.
  launched = await launch(undefined, undefined, userData)
  popover = await templates(launched.control)
  await popover.getByRole('button', { name: 'New service from Sunday worship' }).click()
  await expect(tabs(launched.control)).toHaveText(['Grace', 'Doxology'])
  await expect.poll(() => launched.title()).toBe('Sunday worship')
})
