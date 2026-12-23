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
