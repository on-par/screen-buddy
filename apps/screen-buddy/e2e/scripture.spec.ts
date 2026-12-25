import { expect, test } from '@playwright/test'
import { addScreen, addSong, launch, slides, type Launched } from './app'

let launched: Launched
test.afterEach(async () => {
  await launched.close()
})

test('type a reference, correct it, preview the slides and add them while another cue is live; then run them', async () => {
  launched = await launch()
  const { control } = launched
  await addSong(control, 'Doxology', 'Praise God, from whom all blessings flow')
  await addScreen(control, 'Main', 'Projector')
  await control.getByRole('button', { name: 'Go Live' }).click()
  await control.keyboard.press('Space')
  const live = { '2': 'Praise God, from whom all blessings flow' }
  await expect.poll(() => slides(launched)).toEqual(live)

  await control.getByRole('button', { name: 'Add item' }).click()
  await control.getByRole('button', { name: 'Scripture', exact: true }).click()
  const box = control.getByRole('dialog', { name: 'Add scripture' })
  await expect(box.getByRole('button', { name: 'Add to service' })).toBeDisabled()
  await box.getByLabel('Reference').fill('John 3:99')
  await control.keyboard.press('Enter')
  await expect(box.getByRole('alert')).toHaveText('John 3 has 36 verses.')

  await box.getByLabel('Reference').fill('john 3:16-18')
  await expect(box.getByRole('alert')).toHaveCount(0)
  await control.keyboard.press('Enter')
  const preview = box.getByRole('list', { name: 'John 3:16–18 (BSB)' }).getByRole('img')
  await expect(preview.first()).toHaveAccessibleName(/^For God so loved the world[^]*John 3:16 \(BSB\)$/)
  await expect(preview.last()).toHaveAccessibleName(/John 3:18 \(BSB\)$/)
  await box.getByRole('button', { name: /^Add \d slides to service$/ }).click()

  await expect(box).toBeHidden()
  await expect(control.getByRole('tab', { name: 'John 3:16–18 (BSB)', selected: true })).toBeVisible()
  expect(await slides(launched)).toEqual(live)

  await control.keyboard.press('Space')
  await expect.poll(async () => (await slides(launched))['2']).toMatch(/^For God so loved the world[^]*John 3:16 \(BSB\)$/)
})
