import { mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, test } from '@playwright/test'
import { pdf } from '../src/main/notes.fixture'
import { addScreen, launch, pickNext, type Launched } from './app'

let launched: Launched
test.afterEach(async () => {
  await launched.close()
})

const dir = mkdtempSync(join(tmpdir(), 'screen-buddy-deck-'))
const file = (name: string, bytes: Uint8Array | string) => {
  const path = join(dir, name)
  writeFileSync(path, bytes)
  return path
}
const openPdf = async (path: string) => {
  const { control } = launched
  await pickNext(launched, 'open', path)
  await control.keyboard.press('Meta+Shift+KeyI')
  await control.getByRole('button', { name: 'Choose file…' }).click()
  await control.getByRole('button', { name: /^As finished slides/ }).click()
}

test('a finished PDF deck: pages reviewed, reordered and added, then run on screen as designed (issue 15)', async () => {
  launched = await launch()
  const { control } = launched
  await openPdf(file('Grace.pdf', pdf([['Title page'], ['Grace goes first'], ['Grace keeps going'], ['Appendix']])))

  const sheet = control.getByRole('dialog', { name: 'Review slides' })
  await expect(sheet.getByRole('button', { name: 'Add 4 slides to service' })).toBeEnabled()
  await sheet.getByRole('checkbox', { name: 'Page 4' }).uncheck()
  await sheet.getByRole('button', { name: 'Move Page 3 earlier' }).click()
  await sheet.getByRole('button', { name: 'Add 3 slides to service' }).click()
  await expect(sheet).toBeHidden()
  await expect(control.getByRole('status').filter({ hasText: 'Added Grace · 3 slides' })).toBeVisible()
  await expect(control.getByRole('button', { name: /^Cue / })).toHaveText([/Page 1/, /Page 3/, /Page 2/])

  // The pages stay out of the media bin, where they would bury everything else.
  await control.getByRole('button', { name: 'Media', exact: true }).click()
  await expect(control.getByRole('button', { name: 'Add media…' })).toBeVisible()
  await expect(control.locator('.media-tiles button')).toHaveCount(0)
  await control.getByRole('button', { name: 'Close media bin' }).click()

  // Esc on a question over the review answers the question, and keeps the review.
  await openPdf(file('Second.pdf', pdf([['Another deck']])))
  await expect(sheet.getByRole('button', { name: 'Add 1 slide to service' })).toBeEnabled()
  await control.keyboard.press('Meta+KeyN')
  const question = control.locator('dialog[open]')
  await expect(question).toBeVisible()
  await control.keyboard.press('Escape')
  await expect(question).toBeHidden()
  await expect(sheet).toBeVisible()
  await control.keyboard.press('Escape')
  await expect(sheet).toBeHidden()

  // Each page keeps its proportions (a Letter page here), drawn sharp enough for the screen.
  const folder = join(launched.userData, 'deck-pages')
  const sizes = readdirSync(folder).map((name) => {
    const png = readFileSync(join(folder, name))
    return [png.readUInt32BE(16), png.readUInt32BE(20)]
  })
  expect(sizes).toEqual([[1113, 1440], [1113, 1440], [1113, 1440]])

  await addScreen(control, 'Main', 'Projector')
  await control.getByRole('button', { name: 'Go Live' }).click()
  const onScreen = async () => (await launched.outputs())[0]?.frame?.layers.find((l) => l.kind === 'media')?.media
  for (const page of [1, 3, 2]) {
    await control.keyboard.press('Space')
    await expect.poll(onScreen).toBe(`Grace · page ${page}`)
  }
})

test('a broken PDF says so and adds nothing; the same PDF can come in as notes instead (issue 15)', async () => {
  launched = await launch()
  const { control } = launched
  await openPdf(file('Broken.pdf', '%PDF-1.4 nope'))
  const sheet = control.getByRole('dialog', { name: 'Review slides' })
  await expect(sheet.getByRole('alert')).toHaveText("This PDF can't be opened. Export it again, then retry.")
  await sheet.getByRole('button', { name: 'Cancel' }).click()
  await expect(sheet).toBeHidden()

  await pickNext(launched, 'open', file('Notes.pdf', pdf([['Grace is not earned.']])))
  await control.keyboard.press('Meta+Shift+KeyI')
  await control.getByRole('button', { name: 'Choose file…' }).click()
  await control.getByRole('button', { name: /^As notes/ }).click()
  await expect(control.getByRole('dialog', { name: 'Review notes' }).getByText('Grace is not earned.').first()).toBeVisible()
})

test('a PDF refused as notes gives way to another file, and a page with a damaged picture is pointed out (issue 15)', async () => {
  launched = await launch()
  const { control } = launched
  await pickNext(launched, 'open', file('Scan.pdf', pdf([[]])))
  await control.keyboard.press('Meta+Shift+KeyI')
  await control.getByRole('button', { name: 'Choose file…' }).click()
  await control.getByRole('button', { name: /^As notes/ }).click()
  await expect(control.getByRole('alert')).toBeVisible()
  await control.getByRole('button', { name: 'Use something else' }).click()
  await expect(control.getByRole('alert')).toBeHidden()

  // One page that is a picture, whose JPEG data is not a JPEG.
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>', '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 960 540] /Resources << /XObject << /I 5 0 R >> >> /Contents 4 0 R >>',
    '<< /Length 28 >>\nstream\nq 960 0 0 540 0 0 cm /I Do Q\nendstream',
    '<< /Type /XObject /Subtype /Image /Width 960 /Height 540 /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length 6 >>\nstream\nbroken\nendstream',
  ]
  const damaged = `%PDF-1.4\n${objects.map((o, i) => `${i + 1} 0 obj\n${o}\nendobj\n`).join('')}trailer\n<< /Size 6 /Root 1 0 R >>\n%%EOF`
  await pickNext(launched, 'open', file('Damaged.pdf', damaged))
  await control.getByRole('button', { name: 'Choose file…' }).click()
  await control.getByRole('button', { name: /^As finished slides/ }).click()
  const sheet = control.getByRole('dialog', { name: 'Review slides' })
  await expect(sheet.getByText("A picture can't be read, so check how it looks: page 1.")).toBeVisible()
  await expect(sheet.getByRole('button', { name: 'Add 1 slide to service' })).toBeEnabled()

  // Another service opening ends the review: its pages were chosen for the one before.
  await control.keyboard.press('Meta+KeyN')
  await expect(sheet).toBeHidden()
  await expect(control.getByRole('button', { name: /^Cue / })).toHaveCount(0)
})
