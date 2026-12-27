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

async function saveTemplate(control: Page, name: string) {
  const popover = await templates(control)
  await popover.getByLabel('Save this service as a template').fill(name)
  await popover.getByRole('button', { name: 'Save template' }).click()
  return popover
}
const startFrom = async (control: Page, name: string) =>
  (await templates(control)).getByRole('button', { name: 'New service from ' + name }).click()

test('a new service from a template asks before discarding work, and editing it never changes the template', async () => {
  launched = await launch()
  const { control } = launched
  await addSong(control, 'Grace', 'Amazing grace')
  await control.getByLabel('Transition').selectOption('0.8')
  const refused = await saveTemplate(control, '9:30')
  await expect(refused.getByRole('alert')).toContainText('Use a name without')
  await refused.getByLabel('Save this service as a template').fill('Sunday worship')
  await refused.getByRole('button', { name: 'Save template' }).click()
  await expect(refused).toHaveCount(0)
  await expect(control.getByRole('status').filter({ hasText: 'Saved template Sunday worship.' })).toBeVisible()

  await startFrom(control, 'Sunday worship')
  const discard = control.getByRole('dialog', { name: 'Discard unsaved changes?' }).getByRole('button', { name: 'Discard changes' })
  await discard.click()
  await expect.poll(() => launched.title()).toBe('Screen Buddy – Sunday worship')
  await expect(tabs(control)).toHaveText(['Grace'])
  await expect(control.getByLabel('Transition')).toHaveValue('0.8')

  await control.getByRole('button', { name: 'Delete', exact: true }).click()
  await expect(tabs(control)).toHaveCount(0)
  await pickNext(launched, 'save', join(mkdtempSync(join(tmpdir(), 'screen-buddy-services-')), 'This week.screenbuddy'))
  await control.keyboard.press('Meta+S')
  await expect.poll(() => launched.title()).toBe('Screen Buddy – This week')
  await startFrom(control, 'Sunday worship')
  await expect(tabs(control)).toHaveText(['Grace'])
})

test('templates are refused while on air and are still there after a relaunch', async () => {
  launched = await launch()
  const { control, userData } = launched
  await expect(await saveTemplate(control, 'Youth')).toHaveCount(0)
  await addScreen(control, 'Main', 'Projector')
  await control.getByRole('button', { name: 'Go Live' }).click()
  await startFrom(control, 'Youth')
  await expect(control.getByRole('status').filter({ hasText: 'End the show before opening another service.' })).toBeVisible()
  await expect.poll(() => launched.title()).toBe('Screen Buddy – Untitled service')
  await control.getByRole('button', { name: 'LIVE', exact: true }).click()
  await control.getByRole('dialog', { name: 'End show' }).getByRole('button', { name: 'End show' }).click()
  await expect(control.getByRole('button', { name: 'Go Live' })).toBeVisible()
  await Promise.all([launched.app.waitForEvent('close'), launched.quit()])

  launched = await launch(undefined, undefined, userData)
  await startFrom(launched.control, 'Youth')
  await expect.poll(() => launched.title()).toBe('Screen Buddy – Youth')
})

test('a template is renamed in the list, and deleted after a question', async () => {
  launched = await launch()
  const { control } = launched
  for (const name of ['Youth', 'Easter']) await expect(await saveTemplate(control, name)).toHaveCount(0)
  const popover = await templates(control)
  await popover.getByRole('button', { name: 'Rename template Youth' }).click()
  const field = popover.getByLabel('New name for Youth')
  await expect(field).toBeFocused()
  await field.fill('Easter')
  await control.keyboard.press('Enter')
  await expect(popover.getByRole('alert')).toHaveText('There is already a template named Easter.')
  await field.fill('Friday night')
  await control.keyboard.press('Enter')
  await expect(popover.getByRole('button', { name: /^New service from/ })).toHaveText(['Easter', 'Friday night'])

  await popover.getByRole('button', { name: 'Delete template Easter' }).click()
  const ask = control.getByRole('dialog', { name: 'Delete the template Easter?' })
  await ask.getByRole('button', { name: 'Cancel' }).click()
  await (await templates(control)).getByRole('button', { name: 'Delete template Easter' }).click()
  await ask.getByRole('button', { name: 'Delete' }).click()
  await expect((await templates(control)).getByRole('button', { name: /^New service from/ })).toHaveText(['Friday night'])
})
