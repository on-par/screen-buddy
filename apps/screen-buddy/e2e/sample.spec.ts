import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, test } from '@playwright/test'
import { addScreen, launch, slides, type Launched } from './app'

let launched: Launched
test.afterEach(async () => {
  await launched.app.close()
})

test('first launch previews Amazing Grace and waits for Go Live', async () => {
  launched = await launch(undefined, undefined, mkdtempSync(join(tmpdir(), 'screen-buddy-fresh-')))
  const { control } = launched
  await expect(control.getByRole('button', { name: /^Cue 01 / })).toContainText('PREVIEW')
  await expect(control.getByRole('button', { name: /^Cue / })).toHaveCount(8)
  await expect(control.getByLabel('Transition')).toHaveValue('0.4', { timeout: 1500 })
  await addScreen(control, 'Practice', 'Window on this Mac')
  await expect(launched.outputs()).resolves.toEqual([])
  await control.getByRole('button', { name: 'Go Live' }).click()
  await expect.poll(() => slides(launched)).toEqual({ window: 'Amazing grace! How sweet the sound\nThat saved a wretch like me!' })
})

test('a damaged service is set aside and never replaced with the sample', async () => {
  const profile = mkdtempSync(join(tmpdir(), 'screen-buddy-broken-'))
  const path = join(profile, 'service.json')
  writeFileSync(path, '{broken')
  launched = await launch(undefined, undefined, profile)
  await expect(launched.control.getByRole('button', { name: /^Cue / })).toHaveCount(0)
  expect(readFileSync(`${path}.bad`, 'utf8')).toBe('{broken')
  expect(existsSync(path)).toBe(false)
})

test('an intentionally empty service stays empty', async () => {
  launched = await launch()
  await expect(launched.control.getByRole('button', { name: /^Cue / })).toHaveCount(0)
})
