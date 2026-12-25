import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, test, type Page } from '@playwright/test'
import { addScreen, launch, laptop, pickNext, projector, slides, tv, type Launched } from './app'

// A 2×1 PNG, red then blue, written at run time: no media files live in the repo.
const RED_BLUE = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAIAAAABCAIAAAB7QOjdAAAADUlEQVR4nGP4zwAE/wEHAAH/4iOeWQAAAABJRU5ErkJggg==', 'base64')
/** A 4:3 projector beside the 16:9 one. */
const square = { ...tv, label: 'Old projector', bounds: { ...tv.bounds, width: 1024, height: 768 } }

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

/** The color each output shows, by its shape, at a point of the design in percent of its 16:9 area. */
const colorsAt = (x: number, y: number) => launched.app.evaluate(async ({ BrowserWindow }, [across, down]) => {
  const found: Record<string, string> = {}
  for (const output of BrowserWindow.getAllWindows().filter((w) => w.webContents.getURL().includes('/output/'))) {
    const { width, height } = output.getContentBounds()
    const area = Math.min(width, (height * 16) / 9)
    const image = await output.webContents.capturePage({
      x: Math.round((width - area) / 2 + (across / 100) * area), y: Math.round((height - (area * 9) / 16) / 2 + ((down / 100) * area * 9) / 16), width: 1, height: 1,
    })
    const [b = 0, g = 0, r = 0] = image.toBitmap()
    found[(width / height).toFixed(2)] = r > 150 && g < 90 && b < 90 ? 'red' : b > 150 && r < 90 ? 'blue' : r > 180 && g > 130 ? 'gold' : r < 60 && g < 60 && b < 60 ? 'dark' : `${r},${g},${b}`
  }
  return found
}, [x, y] as const)
const both = (color: string) => ({ '1.78': color, '1.33': color })

async function sermon(): Promise<Page> {
  launched = await launch(undefined, [laptop, projector, square])
  const { control } = launched
  await button(control, 'Add item').click()
  await button(control, 'Text').click()
  await control.getByLabel('Item title').fill('Sermon')
  await control.getByLabel('Slide blocks').fill('Hope\n\nFaith\n\nLove')
  await button(control, 'Add to service').click()
  await expect(cue(control, '03')).toBeVisible()
  return control
}

test('a theme with a photo is filled in per slide and looks the same on two screen shapes', async () => {
  const control = await sermon()
  const photo = join(mkdtempSync(join(tmpdir(), 'screen-buddy-themes-')), 'photo.png')
  writeFileSync(photo, RED_BLUE)

  await button(control, 'Themes').click()
  const themes = control.getByRole('dialog', { name: 'Themes' })
  await themes.getByLabel('Slide 3').uncheck()
  await themes.getByRole('button', { name: 'Sermon title' }).click()
  await themes.getByRole('button', { name: 'Apply to 2 slides' }).click()
  await expect(themes).toHaveCount(0)

  await choose(control, '01', 'Design slide')
  const designer = control.getByRole('dialog', { name: 'Design slide' })
  await designer.getByRole('textbox', { name: 'Speaker' }).fill('Ana Lee')
  await pickNext(launched, 'open', photo)
  await button(control, 'Add a picture…').click()
  await designer.getByRole('group', { name: 'Picture', exact: true }).getByRole('button', { name: 'photo.png' }).click()
  await designer.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(designer).toHaveCount(0)

  await addScreen(control, 'Main', 'Projector')
  await addScreen(control, 'Side', 'Old projector')
  await cue(control, '01').click()
  await button(control, 'Go Live').click()
  await expect.poll(() => slides(launched)).toEqual({ '2': 'Hope\nAna Lee', '3': 'Hope\nAna Lee' })
  // The photo is cropped to the same halves, and the line sits in the same place.
  await expect.poll(() => colorsAt(60, 50)).toEqual(both('red'))
  await expect.poll(() => colorsAt(95, 50)).toEqual(both('blue'))
  await expect.poll(() => colorsAt(10, 24.5)).toEqual(both('gold'))
  await expect.poll(() => colorsAt(3, 90)).toEqual(both('dark'))

  // The next slide has the look but not the first one's speaker; the third was left out.
  await cue(control, '02').click()
  await expect.poll(() => slides(launched)).toEqual({ '2': 'Faith', '3': 'Faith' })
  await expect.poll(() => colorsAt(60, 50)).toEqual(both('dark'))
})

test('designing the slide on screen changes nothing until Save and update screen; undo brings the old layout back', async () => {
  const control = await sermon()
  await addScreen(control, 'Main', 'Projector')
  await cue(control, '01').click()
  await button(control, 'Go Live').click()
  await expect.poll(() => slides(launched)).toEqual({ '2': 'Hope' })

  await choose(control, '01', 'Design slide')
  const designer = control.getByRole('dialog', { name: 'Design slide' })
  await button(control, 'Box').click()
  const box = designer.getByRole('button', { name: 'Box', exact: true }).last()
  const before = await box.boundingBox()
  if (!before) throw new Error('No box')
  // Drag it to the top left: it stops at the edge of the slide.
  await control.mouse.move(before.x + 20, before.y + 20)
  await control.mouse.down()
  await control.mouse.move(before.x - 300, before.y - 200, { steps: 4 })
  await control.mouse.move(before.x - 2000, before.y - 2000, { steps: 4 })
  await control.mouse.up()
  await expect.poll(async () => (await box.boundingBox())?.x ?? 0).toBeLessThan(before.x - 100)
  // One drag is one step back.
  await button(control, 'Undo').last().click()
  await expect.poll(async () => Math.round((await box.boundingBox())?.x ?? 0)).toBe(Math.round(before.x))
  await button(control, 'Redo').last().click()

  // Words too long for their box say so while preparing.
  await designer.getByRole('button', { name: 'Words', exact: true }).focus()
  await designer.getByLabel('Text', { exact: true }).fill('word '.repeat(400))
  await expect(designer.getByText('Words is too long for its box, so some words are cut off.')).toBeVisible()
  await designer.getByLabel('Text', { exact: true }).fill('Hope wins')
  await expect(designer.getByText(/is too long/)).toHaveCount(0)
  expect(await slides(launched)).toEqual({ '2': 'Hope' })
  await expect.poll(() => colorsAt(2, 2)).not.toEqual({ '1.78': 'gold' })

  await designer.getByRole('button', { name: 'Save and update screen' }).click()
  await expect(designer).toHaveCount(0)
  await expect.poll(() => slides(launched)).toEqual({ '2': 'Hope wins' })
  await expect.poll(() => colorsAt(2, 2)).toEqual({ '1.78': 'gold' })
  // The slide on screen never changes behind the operator's back, so undo waits until another one is up.
  await cue(control, '02').click()
  await button(control, 'Undo').first().click()
  await cue(control, '01').click()
  await expect.poll(() => slides(launched)).toEqual({ '2': 'Hope' })
  await expect.poll(() => colorsAt(2, 2)).not.toEqual({ '1.78': 'gold' })
})

test('a new slide from a theme, saved as a theme of its own that updates the slides using it', async () => {
  launched = await launch()
  const { control } = launched
  await button(control, 'Add item').click()
  await button(control, 'Slide from a theme').click()
  const picker = control.getByRole('dialog', { name: 'Themes' })
  await picker.getByRole('button', { name: 'Announcement' }).click()
  await picker.getByLabel('Slide words').fill('Church picnic')
  await button(control, 'Add to service').click()

  // It opens in the designer to fill in the rest.
  const designer = control.getByRole('dialog', { name: 'Design slide' })
  await designer.getByRole('textbox', { name: 'Details' }).fill('Sunday at noon')
  await designer.getByRole('button', { name: 'Save as a theme…' }).click()
  await designer.getByLabel('Theme name').fill('Picnic')
  await button(control, 'Save theme').click()
  await expect(designer.getByLabel('Theme', { exact: true })).toHaveValue('theme-4')
  await button(control, 'Save').click()
  await expect(designer).toHaveCount(0)

  // Changing the theme changes the slide that follows it, not its words.
  await button(control, 'Themes').click()
  await picker.getByRole('button', { name: 'Picnic' }).click()
  await button(control, 'Change theme…').click()
  const editor = control.getByRole('dialog', { name: 'Edit theme' })
  await expect(editor.getByText('Also update the slide that uses it')).toBeVisible()
  await editor.getByRole('button', { name: 'Headline', exact: true }).focus()
  await editor.getByLabel('ALL CAPS').check()
  // A new name is kept when the next click is on the slide.
  await editor.getByLabel('Name', { exact: true }).fill('Main line')
  await editor.getByRole('button', { name: 'Details', exact: true }).click()
  await expect(editor.getByRole('button', { name: 'Main line', exact: true })).toBeVisible()
  await button(control, 'Save').click()
  await expect(editor).toHaveCount(0)
  await expect(control.getByText('Saved Picnic · 1 slide updated')).toBeVisible()

  // Esc leaves the themes without clearing any screen, and the theme can be deleted while its slide stays.
  await button(control, 'Delete…').click()
  await button(control, 'Delete theme').click()
  await expect(picker.getByRole('button', { name: 'Picnic' })).toHaveCount(0)
  await control.keyboard.press('Escape')
  await expect(picker).toHaveCount(0)
  await addScreen(control, 'Main', 'Projector')
  await cue(control, '01').click()
  await button(control, 'Go Live').click()
  await expect.poll(() => slides(launched)).toEqual({ '2': 'CHURCH PICNIC\nSunday at noon' })
})
