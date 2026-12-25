import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, test } from '@playwright/test'
import { pdf, sermonDocx } from '../src/main/notes.fixture'
import { addScreen, launch, slides, type Launched } from './app'

let launched: Launched
test.afterEach(async () => {
  await launched.close()
})

const dir = mkdtempSync(join(tmpdir(), 'screen-buddy-notes-'))
const file = (name: string, bytes: Uint8Array | string) => {
  const path = join(dir, name)
  writeFileSync(path, bytes)
  return path
}
/** Drops a file on the control window, as Finder would. The script runs in the page (this file has no DOM types). */
const drop = (name: string, text: string) =>
  launched.control.evaluate(`(() => {
    const data = new DataTransfer()
    data.items.add(new File([${JSON.stringify(text)}], ${JSON.stringify(name)}))
    window.dispatchEvent(new DragEvent('drop', { dataTransfer: data, bubbles: true, cancelable: true }))
  })()`)
const pickNext = (path: string) =>
  launched.app.evaluate(({ dialog }, picked) => {
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [picked] })
  }, path)

test('a .docx opens the review sheet; Cancel changes nothing; Add adds the item with Undo (56, 64, 66)', async () => {
  launched = await launch()
  const { control } = launched
  const strip = control.getByRole('tablist', { name: 'Service', exact: true })
  await control.getByRole('button', { name: 'Build', exact: true }).click()

  await pickNext(file('Sunday sermon notes.docx', sermonDocx()))
  await control.getByRole('button', { name: 'Import sermon' }).click()
  await control.getByRole('button', { name: 'Choose file…' }).click()
  const sheet = control.getByRole('dialog', { name: 'Review notes' })
  await expect(sheet.getByRole('region', { name: / draft section$/ })).toHaveCount(3)
  await expect(sheet.getByRole('region', { name: '1. Grace goes first draft section' })).toBeVisible()
  await expect(sheet.getByRole('list', { name: 'Notices' })).toHaveText('1 image skipped')
  await expect(sheet.getByText('Title slide', { exact: true })).toHaveCount(3)
  await expect(sheet.getByText('7 slides in 3 sections')).toBeVisible()

  // Cancel discards the draft: the service has no items.
  await sheet.getByRole('button', { name: 'Cancel' }).click()
  await expect(sheet).toBeHidden()
  await expect(strip.getByRole('tab')).toHaveText(['+ New song'])

  // ⌘⇧I opens Import notes; Add adds one text item, selects it, and the toast's Undo removes it.
  await pickNext(file('Sunday sermon notes.docx', sermonDocx()))
  await control.keyboard.press('Meta+Shift+KeyI')
  await control.getByRole('button', { name: 'Choose file…' }).click()
  await sheet.getByRole('button', { name: 'Add 7 slides to service' }).click()
  await expect(sheet).toBeHidden()
  await expect(strip.getByRole('tab', { name: 'Grace', selected: true })).toBeVisible()
  const toast = control.getByRole('status').filter({ hasText: 'Added Grace · 7 slides' })
  await expect(toast).toBeVisible()
  await toast.getByRole('button', { name: 'Undo' }).click()
  await expect(strip.getByRole('tab')).toHaveText(['+ New song'])
})

test('pasted notes: scripture flagged, edits stay in the draft, re-parse asks first, slides run on screen (61, 63, 65, 69)', async () => {
  launched = await launch()
  const { control } = launched
  await control.getByRole('button', { name: 'Build', exact: true }).click()
  await control.getByRole('button', { name: 'Import sermon' }).click()
  const box = control.getByRole('dialog', { name: 'Import notes' })
  await box.getByRole('tab', { name: 'Paste notes' }).click()
  await box.getByLabel('Notes').fill('Grace goes first\n\nWe love because he first loved us.\nNote: pause here\n\nEphesians 2:8\n\nAs Paul wrote in Romans 8:28, all things work together.')
  await box.getByRole('button', { name: 'Review notes' }).click()

  const sheet = control.getByRole('dialog', { name: 'Review notes' })
  await expect(sheet.getByRole('list', { name: 'Notices' })).toHaveText(['2 scripture references found, 1 needs verse text', '1 speaker note kept out'].join(''))
  await expect(sheet.getByText('No verse text')).toBeVisible()

  // Typing the verse into the no-verse slide changes only the draft and clears its flag.
  await sheet.getByRole('button', { name: 'Draft slide Ephesians 2:8' }).click()
  await sheet.getByLabel('Slide text').fill('For by grace you have been saved')
  await sheet.getByLabel('Slide text').blur()
  await expect(sheet.getByText('No verse text')).toHaveCount(0)

  // Changing an option after an edit asks; Cancel keeps the edit.
  await sheet.getByRole('group', { name: 'Lines per slide' }).getByRole('button', { name: '1' }).click()
  const ask = sheet.getByRole('alertdialog', { name: 'Re-parse' })
  await expect(ask).toContainText('Re-parse and lose your edits?')
  await ask.getByRole('button', { name: 'Cancel' }).click()
  await expect(sheet.getByRole('button', { name: 'Draft slide For by grace you have been saved' })).toBeVisible()

  await sheet.getByRole('button', { name: /^Add \d+ slides to service$/ }).click()
  await expect(control.getByLabel('Speaker notes')).toHaveText('Note: pause here')

  // The added slides run as cues; the scripture caption shows under the verse.
  await control.getByRole('button', { name: 'Show', exact: true }).click()
  await addScreen(control, 'Main', 'Projector')
  await control.getByRole('button', { name: 'Go Live' }).click()
  for (let i = 0; i < 3; i++) await control.keyboard.press('Space')
  await expect.poll(() => slides(launched)).toEqual({ '2': 'For by grace you have been saved\nEphesians 2:8' })
})

test('refusals: unsupported type and scanned PDF; a dropped .md file; notes that look like a song (58, 59, 67)', async () => {
  launched = await launch()
  const { control } = launched
  await control.getByRole('button', { name: 'Build', exact: true }).click()

  await pickNext(file('old.doc', 'x'))
  await control.getByRole('button', { name: 'Import sermon' }).click()
  await control.getByRole('button', { name: 'Choose file…' }).click()
  await expect(control.getByRole('status').filter({ hasText: "That file type isn't supported. Try .docx, .pdf, .md or .txt." })).toBeVisible()

  await pickNext(file('scan.pdf', pdf([[]])))
  await control.getByRole('button', { name: 'Choose file…' }).click()
  await control.getByRole('button', { name: /^As notes/ }).click()
  await expect(control.getByRole('alert')).toHaveText("This PDF has no text we can read. Scanned pages aren't supported yet.")
  await control.getByRole('dialog', { name: 'Import notes' }).getByRole('button', { name: 'Cancel' }).click()

  // Drop a file on the window.
  await drop('Easter.md', '# Easter\n## He is risen\nChrist is risen indeed.')
  const sheet = control.getByRole('dialog', { name: 'Review notes' })
  await expect(sheet.getByRole('region', { name: 'He is risen draft section' })).toBeVisible()
  await sheet.getByRole('button', { name: 'Cancel' }).click()
  await expect(sheet).toBeHidden()

  // Song labels: import as a song gives the Build lyric split.
  await drop('Grace.txt', 'Verse 1\nAmazing grace how sweet the sound\n\nChorus\nMy chains are gone')
  await expect(sheet.getByText('This looks like a song.')).toBeVisible()
  await sheet.getByRole('button', { name: 'Import as a song instead' }).click()
  await expect(sheet).toBeHidden()
  await expect(control.getByLabel('Song title')).toHaveValue('Grace')
  await expect(control.getByText('2 slides in 2 sections')).toBeVisible()
})
