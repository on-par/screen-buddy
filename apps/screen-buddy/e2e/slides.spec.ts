import { expect, test, type Page } from '@playwright/test'
import { addScreen, addSong, launch, slides, type Launched } from './app'

const SONG = 'Verse 1\nFirst line\nSecond line\n\nChorus\nSing it\n\nVerse 2\nLast line\n\nChorus'

let launched: Launched
test.afterEach(async () => {
  await launched.close()
})

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })
const cue = (page: Page, number: string) => page.getByRole('button', { name: new RegExp(`^Cue ${number}`) })
const choose = async (page: Page, number: string, item: string) => {
  await cue(page, number).click({ button: 'right' })
  await page.getByRole('menuitem', { name: item }).click()
}

async function onAir(): Promise<Page> {
  launched = await launch()
  const { control } = launched
  await addSong(control, 'Sunday', SONG)
  await addScreen(control, 'Main', 'Projector')
  await cue(control, '01').click()
  await button(control, 'Go Live').click()
  await expect.poll(() => slides(launched)).toEqual({ '2': 'First line\nSecond line' })
  return control
}

test('right-click edits a slide’s text; the live slide changes on screen only on Update screen', async () => {
  const control = await onAir()

  // Right-clicking never takes the cue.
  await choose(control, '03', 'Edit text')
  await control.getByLabel('Slide text').fill('Fixed line')
  await button(control, 'Save').click()
  await expect(control.getByRole('dialog')).toHaveCount(0)
  await expect(control.getByRole('img', { name: 'Fixed line' }).first()).toBeVisible()
  expect(await slides(launched)).toEqual({ '2': 'First line\nSecond line' })

  await choose(control, '01', 'Edit text')
  await control.getByLabel('Slide text').fill('New first line')
  await expect(control.getByText('On screen now.')).toBeVisible()
  expect(await slides(launched)).toEqual({ '2': 'First line\nSecond line' })
  await button(control, 'Update screen').click()
  await expect.poll(() => slides(launched)).toEqual({ '2': 'New first line' })

  // Esc closes the menu before it can clear the screens.
  await cue(control, '02').click({ button: 'right' })
  await control.keyboard.press('Escape')
  await expect(control.getByRole('menu')).toHaveCount(0)
  expect(await slides(launched)).toEqual({ '2': 'New first line' })

  // Duplicate changes both choruses; Undo takes it back; the live slide cannot be deleted.
  await choose(control, '02', 'Duplicate')
  await expect(control.getByRole('button', { name: /^Cue/ })).toHaveCount(6)
  await control.getByRole('status').getByRole('button', { name: 'Undo' }).click()
  await expect(control.getByRole('button', { name: /^Cue/ })).toHaveCount(4)
  await cue(control, '01').click({ button: 'right' })
  await expect(control.getByRole('menuitem', { name: /^Delete/ })).toBeDisabled()
})

test('the slide editor edits several slides as a draft while the service keeps running', async () => {
  const control = await onAir()
  await button(control, 'Edit slides').click()
  const editor = control.getByRole('dialog', { name: 'Edit slides' })
  const words = editor.getByLabel('Slide text')
  await expect(words).toHaveValue('First line\nSecond line')

  // Split the live slide at the cursor, then change another one. Nothing reaches the screen yet.
  await words.press('ControlOrMeta+Home')
  await words.press('End')
  await button(control, 'Split at cursor').click()
  await expect(words).toHaveValue('Second line')
  await editor.getByRole('button', { name: 'Slide 3', exact: true }).click()
  await words.fill('Sing it loud')
  await expect(button(control, 'Save and update screen')).toBeVisible()
  expect(await slides(launched)).toEqual({ '2': 'First line\nSecond line' })

  // The service moves on from inside the editor; the split slide is no longer the one on screen.
  await editor.getByRole('group', { name: 'On screen' }).getByRole('button', { name: 'Next' }).click()
  await expect.poll(() => slides(launched)).toEqual({ '2': 'Sing it' })
  await button(control, 'Save and update screen').click()
  await expect(editor).toHaveCount(0)
  await expect.poll(() => slides(launched)).toEqual({ '2': 'Sing it loud' })
  await expect(control.getByRole('button', { name: /^Cue/ })).toHaveCount(5)
  await control.keyboard.press('Space')
  await expect.poll(() => slides(launched)).toEqual({ '2': 'Last line' })
})

test('Esc closes the slide editor after Next without clearing the screens', async () => {
  const control = await onAir()
  await button(control, 'Edit slides').click()
  await control.getByRole('group', { name: 'On screen' }).getByRole('button', { name: 'Next' }).click()
  await expect.poll(() => slides(launched)).toEqual({ '2': 'Sing it' })
  await control.keyboard.press('Escape')
  await expect(control.getByRole('dialog', { name: 'Edit slides' })).toHaveCount(0)
  // Next again proves the show took every key before it, and the slide layer is still up.
  await control.keyboard.press('Space')
  await expect.poll(() => slides(launched)).toEqual({ '2': 'Last line' })
  await expect(control.getByRole('button', { name: /^Restore/ })).toHaveCount(0)
})

test('leaving the slide editor asks before it drops changes, and an empty slide is not saved', async () => {
  const control = await onAir()
  await choose(control, '02', 'New slide after')
  const editor = control.getByRole('dialog', { name: 'Edit slides' })
  await button(control, 'Save').click()
  await expect(editor.getByRole('alert')).toHaveText('Slide 3 is empty. Type its words or delete it.')
  await editor.getByLabel('Slide text').fill('Extra')
  await control.keyboard.press('Escape')
  await expect(editor.getByText('Discard your changes?')).toBeVisible()
  await button(control, 'Keep editing').click()
  await expect(editor.getByLabel('Slide text')).toHaveValue('Extra')
  await control.keyboard.press('Escape')
  await button(control, 'Discard').click()
  await expect(editor).toHaveCount(0)
  await expect(control.getByRole('button', { name: /^Cue/ })).toHaveCount(4)
  expect(await slides(launched)).toEqual({ '2': 'First line\nSecond line' })
})

test('Lyrics and order… opens the item being edited, even after Next has moved on to another', async () => {
  const control = await onAir()
  await addSong(control, 'Closing', 'Goodbye')
  await control.getByRole('tab', { name: 'Sunday' }).click()
  await button(control, 'Edit slides').click()
  const next = control.getByRole('group', { name: 'On screen' }).getByRole('button', { name: 'Next' })
  for (const words of ['Sing it', 'Last line', 'Sing it', 'Goodbye']) {
    await next.click()
    await expect.poll(() => slides(launched)).toEqual({ '2': words })
  }
  await button(control, 'Lyrics and order…').click()
  await expect(control.getByRole('button', { name: /Slide First line/ })).toBeVisible()
})
