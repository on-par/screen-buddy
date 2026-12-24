import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { expect, test } from '@playwright/test'
import { AMAZING_GRACE } from '../src/main/amazing-grace.fixture'
import { addScreen, addSong, launch, pickNext, slides, type Launched } from './app'

const DOXOLOGY = `Praise God, from whom all blessings flow;
Praise Him, all creatures here below;

Praise Him above, ye heavenly host;
Praise Father, Son, and Holy Ghost.`

let launched: Launched
test.afterEach(async () => {
  await launched.close()
})

test('paste lyrics, see them split, add two songs, edit a slide and run them with Space (1, 2, 10, 12, 13, 31)', async () => {
  launched = await launch()
  const { control } = launched

  // Spec 14.4: the app starts with an empty service.
  await expect(control.getByText('Slides show up here')).toBeVisible()
  await control.getByRole('button', { name: 'Paste lyrics' }).click()

  // 10: whitespace and nothing else changes nothing and says why.
  const lyrics = control.getByLabel('Lyrics')
  await lyrics.fill('   \n  ')
  await expect(control.getByRole('status').filter({ hasText: 'Nothing to split yet' })).toBeVisible()
  await expect(control.getByRole('button', { name: 'Add to service' })).toBeDisabled()

  // 1, 2: the fixture splits into 4 verses of 2 slides at 2 lines, 16 slides at 1 line.
  await lyrics.fill(AMAZING_GRACE)
  await expect(control.getByText('8 slides in 4 sections')).toBeVisible()
  await expect(control.getByRole('region', { name: /section$/ })).toHaveCount(4)
  await control.getByRole('group', { name: 'Lines per slide' }).getByRole('button', { name: '1' }).click()
  await expect(control.getByText('16 slides in 4 sections')).toBeVisible()
  await control.getByRole('group', { name: 'Lines per slide' }).getByRole('button', { name: '2' }).click()
  await control.getByLabel('Song title').fill('Amazing Grace')
  await control.getByRole('button', { name: 'Add to service' }).click()

  // 13: the song is in the service and selected; its slides can now be edited.
  const strip = control.getByRole('tablist', { name: 'Service', exact: true })
  await expect(strip.getByRole('tab', { name: 'Amazing Grace', selected: true })).toBeVisible()

  // 12: editing a slide changes it in the service.
  await control.getByRole('button', { name: /^Slide Amazing grace!/ }).click()
  await control.getByLabel('Slide text').fill('Amazing grace!\nHow sweet the sound')
  await control.getByLabel('Slide text').blur()
  await control.getByRole('button', { name: 'This service only' }).click()
  await expect(control.getByRole('button', { name: 'Slide Amazing grace! / How sweet the sound' })).toBeVisible()

  await addSong(control, 'Doxology', DOXOLOGY)

  // 31: Space runs every cue across both songs, then says End of service.
  await addScreen(control, 'Main', 'Projector')
  await control.getByRole('tab', { name: 'Amazing Grace' }).click()
  await control.getByRole('button', { name: 'Go Live' }).click()
  await control.keyboard.press('Space')
  await expect.poll(() => slides(launched)).toEqual({ '2': 'Amazing grace!\nHow sweet the sound' })
  for (let i = 0; i < 7; i++) await control.keyboard.press('Space')
  await expect.poll(() => slides(launched)).toEqual({ '2': "We've no less days to sing God's praise\nThan when we'd first begun." })
  await control.keyboard.press('Space')
  await expect.poll(() => slides(launched)).toEqual({ '2': 'Praise God, from whom all blessings flow;\nPraise Him, all creatures here below;' })
  await control.keyboard.press('Space')
  await control.keyboard.press('Space')
  await expect(control.getByRole('status').filter({ hasText: 'End of service' })).toBeVisible()
  await expect.poll(() => slides(launched)).toEqual({ '2': 'Praise Him above, ye heavenly host;\nPraise Father, Son, and Holy Ghost.' })
})

test('⌘S saves the service: songs and an edited slide come back after quitting and relaunching, and run with Space (13.11)', async () => {
  launched = await launch()
  const { control, userData } = launched
  const file = join(userData, 'Sunday.screenbuddy')
  await addSong(control, 'Amazing Grace', AMAZING_GRACE)
  await control.getByRole('button', { name: 'Build', exact: true }).click()
  await control.getByRole('button', { name: /^Slide Amazing grace!/ }).click()
  await control.getByLabel('Slide text').fill('Amazing grace!\nHow sweet the sound')
  await control.getByLabel('Slide text').blur()
  await control.getByRole('button', { name: 'This service only' }).click()
  await expect(control.getByRole('button', { name: 'Slide Amazing grace! / How sweet the sound' })).toBeVisible()
  await addSong(control, 'Doxology', DOXOLOGY)
  await pickNext(launched, 'save', file)
  await control.keyboard.press('Meta+S')
  await expect.poll(() => launched.title()).toBe('Screen Buddy – Sunday')
  expect(existsSync(file)).toBe(true)
  await Promise.all([launched.app.waitForEvent('close'), launched.quit()])

  launched = await launch(undefined, undefined, userData)
  const strip = launched.control.getByRole('tablist', { name: 'Service items' })
  await expect(strip.getByRole('tab')).toHaveText(['Amazing Grace', 'Doxology'])
  await addScreen(launched.control, 'Main', 'Projector')
  await strip.getByRole('tab', { name: 'Amazing Grace' }).click()
  await launched.control.getByRole('button', { name: 'Go Live' }).click()
  await launched.control.keyboard.press('Space')
  await expect.poll(() => slides(launched)).toEqual({ '2': 'Amazing grace!\nHow sweet the sound' })
})

test('service order adds text and countdown, renames, drags, deletes and undoes (3.1, 13.9)', async () => {
  launched = await launch()
  const { control } = launched
  const button = (name: string) => control.getByRole('button', { name, exact: true })
  const order = control.getByRole('tablist', { name: 'Service items' })
  await button('Add item').click()
  await button('Text').click()
  await control.getByLabel('Item title').fill('Reading')
  await control.getByLabel('Slide blocks').fill('First line\nSecond line\n\nNext slide')
  await button('Add to service').click()
  await expect(control.getByRole('button', { name: /^Cue/ })).toHaveCount(2)
  await button('Add item').click()
  await button('Countdown').click()
  await control.getByLabel('Item title').fill('Start')
  await button('Add to service').click()
  await button('Rename').click()
  await control.getByLabel('Item title').fill('Welcome')
  await button('Save').click()
  const tabs = order.getByRole('tab')
  await expect(tabs).toHaveText(['Reading', 'Welcome'])
  await expect(tabs.last()).toBeInViewport({ ratio: 1 })
  await tabs.last().dragTo(tabs.first())
  await expect(tabs).toHaveText(['Welcome', 'Reading'])
  await button('Delete').click()
  await expect(tabs).toHaveText(['Reading'])
  await button('Undo').click()
  await expect(tabs).toHaveText(['Welcome', 'Reading'])
  await tabs.last().click()
  await button('Edit slides').click()
  await control.getByRole('button', { name: /Slide First line/ }).click()
  await control.getByLabel('Slide text').fill('Edited')
  await control.getByLabel('Slide text').blur()
  await button('Show').click()
  await expect(control.getByRole('img', { name: 'Edited' }).first()).toBeVisible()
})

test('editing an on-air slide asks before changing the picture (12)', async () => {
  launched = await launch()
  const { control } = launched
  await addSong(control, 'Sunday', 'Welcome')
  await addScreen(control, 'Main', 'Projector')
  await control.getByRole('button', { name: /^Cue 01/ }).click()
  await control.getByRole('button', { name: 'Go Live' }).click()
  await control.getByRole('button', { name: 'Edit slides' }).click()
  await control.getByRole('button', { name: 'Slide Welcome' }).click()
  await control.getByLabel('Slide text').fill('Good morning')
  await control.getByLabel('Slide text').blur()
  await expect.poll(() => slides(launched)).toEqual({ '2': 'Welcome' })
  await control.getByRole('button', { name: 'Apply live' }).click()
  await control.getByRole('button', { name: 'This service only' }).click()
  await expect.poll(() => slides(launched)).toEqual({ '2': 'Good morning' })
})

test('library searches titles and first lines and adds a copy with one click', async () => {
  launched = await launch()
  const { control } = launched
  const button = (name: string) => control.getByRole('button', { name, exact: true })
  await addSong(control, 'Grace', 'Amazing grace\nHow sweet')
  await addSong(control, 'Praise', 'Holy holy holy')
  await button('Song library').click()
  const search = control.getByRole('searchbox')
  await search.fill('GRACE')
  await expect(button('Add Grace')).toBeVisible()
  await search.fill('amazing')
  await expect(button('Add Praise')).toHaveCount(0)
  await button('Add Grace').click()
  await expect(control.getByRole('tab', { name: 'Grace' })).toHaveCount(2)
  await button('Edit slides').click()
  await control.getByRole('button', { name: /Slide Amazing grace/ }).click()
  await control.getByLabel('Slide text').fill('New first line')
  await control.getByLabel('Slide text').blur()
  await button('Update library song').click()
  await button('Show').click()
  await button('Song library').click()
  await control.getByRole('searchbox').fill('new first')
  await expect(button('Add Grace')).toBeVisible()
})
