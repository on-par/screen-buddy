import { expect, test } from '@playwright/test'
import { addScreen, launch, laptop, type Launched } from './app'

let launched: Launched
test.afterEach(async () => {
  await launched.close()
})

test('Screens changes the layout, and confirms moving a live output to a window (24, 38, 43)', async () => {
  launched = await launch()
  const { control } = launched
  await addScreen(control, 'Main', 'Projector')
  await control.getByRole('button', { name: 'Screens', exact: true }).click()
  await expect(control.getByRole('heading', { name: 'Screens' })).toBeVisible()
  const main = control.getByRole('article', { name: 'Main screen' })
  const settings = main.getByRole('button', { name: 'Main settings' })
  await settings.click()
  await control.getByRole('button', { name: 'Stage', exact: true }).click()
  await expect(main).toContainText('Stage')
  await control.getByRole('button', { name: 'Go Live' }).click()
  await settings.click()
  await control.getByRole('button', { name: /Window on this Mac/ }).click()
  await expect.poll(async () => (await launched.outputs()).map(o => o.displayId)).toEqual(['2'])
  await control.getByRole('button', { name: 'Apply live' }).click()
  await expect.poll(async () => (await launched.outputs()).map(o => o.displayId)).toEqual([null])
  launched.displays([laptop])
  await expect(main).toContainText('Window')
})

test('an output window closed while it is still loading says so, and nothing else breaks', async () => {
  launched = await launch()
  const { control } = launched
  await addScreen(control, 'Main', 'Projector')
  await launched.app.evaluate(({ app, BrowserWindow }) => {
    app.once('web-contents-created', (_event, contents) => {
      contents.prependOnceListener('did-finish-load', () => BrowserWindow.fromWebContents(contents)?.destroy())
    })
  })
  await control.getByRole('button', { name: 'Go Live' }).click()
  await control.getByRole('button', { name: 'Screens', exact: true }).click()
  await expect(control.getByRole('article', { name: 'Main screen' })).toContainText("Couldn't open output")
})

test('Review opens Screens for multiple lost displays, and missing displays can be replaced after restart', async () => {
  launched = await launch()
  await addScreen(launched.control, 'Main', 'Projector')
  await addScreen(launched.control, 'Lobby', 'Lobby TV')
  launched.displays([laptop])
  await launched.control.getByRole('button', { name: 'Review' }).click()
  await expect(launched.control.getByRole('heading', { name: 'Screens' })).toBeVisible()
  await launched.close()
  launched = await launch(undefined, [laptop], launched.userData)
  const { control } = launched
  await control.getByRole('button', { name: 'Screens', exact: true }).click()
  const main = control.getByRole('article', { name: 'Main screen' })
  await expect(main).toContainText('Display not found')
  await control.getByRole('button', { name: 'Choose display' }).click()
  await control.getByRole('button', { name: /Window on this Mac/ }).click()
  await expect(main).toContainText('Ready')
  await expect(main).toContainText('Window')
})

test('Rename validates the name before saving and keeps the same display', async () => {
  launched = await launch()
  const { control } = launched
  await addScreen(control, 'Main', 'Projector')
  await addScreen(control, 'Lobby', 'Lobby TV')
  await control.getByRole('button', { name: 'Main settings' }).click()
  const menu = control.getByRole('dialog', { name: 'Main settings' })
  await menu.getByLabel('Name').fill(' lobby ')
  await expect(menu.getByRole('alert')).toHaveText('That name is taken.')
  const save = menu.getByRole('button', { name: 'Save' })
  await expect(save).toBeDisabled()
  await menu.getByLabel('Name').fill('Front')
  await save.click()
  await control.getByRole('button', { name: 'Screens', exact: true }).click()
  await expect(control.getByRole('article', { name: 'Front screen' })).toContainText('Projector')
})
