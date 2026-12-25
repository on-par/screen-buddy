import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, test } from '@playwright/test'
import { PROPRESENTER_TXT, SONGSELECT_USR } from '../src/main/songs-import.fixture'
import { launch, type Launched } from './app'

let launched: Launched
test.afterEach(async () => {
  await launched.close()
})

test('songs from ProPresenter and SongSelect files are reviewed, saved to the library, and added to the service', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'screen-buddy-songs-'))
  const paths = Object.entries({ 'export.txt': PROPRESENTER_TXT, 'holy.usr': SONGSELECT_USR, 'old.pro': 'x' }).map(([name, text]) => {
    writeFileSync(join(dir, name), text)
    return join(dir, name)
  })
  launched = await launch()
  const { app, control } = launched
  await app.evaluate(({ dialog }, filePaths) => {
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths })
  }, paths)

  await control.getByRole('button', { name: 'Build', exact: true }).click()
  await control.getByRole('button', { name: 'Import songs' }).click()
  const review = control.getByRole('dialog', { name: 'Import songs' })
  await expect(review.getByRole('list', { name: 'Not imported' })).toContainText('old.pro')
  const doxology = review.getByRole('listitem', { name: 'Doxology' })
  await expect(doxology).toContainText('Thomas Ken · Public Domain')
  await expect(doxology).toContainText('2 sections, 3 slides')
  await review.getByLabel('Lines per slide').selectOption('1')
  await expect(doxology).toContainText('2 sections, 6 slides')
  await review.getByLabel('Lines per slide').selectOption('')
  await review.getByRole('checkbox', { name: 'Import Blest Be the Tie' }).uncheck()
  await review.getByRole('button', { name: 'Add 2 songs to library' }).click()
  await expect(review).toBeHidden()
  await expect(control.getByRole('status').filter({ hasText: 'Added 2 songs to the song library.' })).toBeVisible()

  // The library has them; picking the same files again offers only the song left out before.
  await control.getByRole('button', { name: 'Show', exact: true }).click()
  await control.getByRole('button', { name: 'Song library' }).click()
  await control.getByRole('button', { name: 'Import songs…' }).click()
  await expect(doxology).toContainText('Already in your library')
  await expect(review.getByRole('button', { name: 'Add 1 song to library' })).toBeEnabled()
  await control.keyboard.press('Escape')
  await expect(review).toBeHidden()

  await control.getByRole('button', { name: 'Song library' }).click()
  await control.getByRole('button', { name: 'Add Holy Holy Holy' }).click()
  await expect(control.getByRole('tablist', { name: 'Service items' }).getByRole('tab', { name: 'Holy Holy Holy' })).toBeVisible()
})
