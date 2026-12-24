import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, test, type Page } from '@playwright/test'
import { sampleService } from '../src/main/sample-service'
import { addScreen, addSong, launch, slides, type Launched } from './app'

let launched: Launched
test.afterEach(async () => {
  await launched.close()
})

const cues = (control: Page) => control.getByRole('button', { name: /^Cue / })
const items = (control: Page) => control.getByRole('tablist', { name: 'Service items' }).getByRole('tab')
const sampleButton = (control: Page) => control.getByRole('complementary', { name: 'Service order' }).getByRole('button', { name: /sample/i })
const kinds = async (control: Page) => Promise.all((await items(control).locator('small').all()).map((el) => el.getAttribute('data-kind')))
const SAMPLE = ['countdown', 'text', 'song', 'text']
const FIRST = sampleService().items.flatMap((item) => (item.kind === 'text' ? item.sections.flatMap((s) => s.slides) : []))[0]?.content.lines.join('\n') ?? ''

test('first launch previews the sample Sunday and waits for Go Live', async () => {
  launched = await launch(undefined, undefined, mkdtempSync(join(tmpdir(), 'screen-buddy-fresh-')))
  const { control } = launched
  await expect.poll(() => kinds(control)).toEqual(SAMPLE)
  await expect(cues(control).first()).toHaveAttribute('aria-current', 'true')
  // Untouched, so it is not unsaved work.
  expect(await launched.title()).not.toContain('•')
  await addScreen(control, 'Practice', 'Window on this Mac')
  await expect(launched.outputs()).resolves.toEqual([])
  await control.getByRole('button', { name: 'Go Live' }).click()
  await expect.poll(() => slides(launched)).toEqual({ window: FIRST })

  // Space runs on from the welcome slide into the song.
  await control.keyboard.press('Space')
  await expect(items(control).nth(2)).toHaveAttribute('aria-selected', 'true')
  await expect.poll(async () => (await slides(launched))['window']).not.toBe(FIRST)
  await control.keyboard.press('ArrowLeft')
  await expect.poll(() => slides(launched)).toEqual({ window: FIRST })
})

test('an empty service offers the sample in one click', async () => {
  launched = await launch()
  const { control } = launched
  await sampleButton(control).click()
  await expect.poll(() => kinds(control)).toEqual(SAMPLE)
  await expect(cues(control).first()).toHaveAttribute('aria-current', 'true')
  await expect(sampleButton(control)).toHaveCount(0)
  await expect(control.getByRole('dialog')).toHaveCount(0)
})

test('File > Open Sample Service asks before it replaces unsaved work', async () => {
  launched = await launch()
  const { app, control } = launched
  await addSong(control, 'Mine', 'My own words')
  const openSample = () => app.evaluate(({ Menu }) => {
    const file = Menu.getApplicationMenu()?.items.find((item) => item.label === 'File')
    file?.submenu?.items.find((item) => /sample/i.test(item.label))?.click()
  })
  const ask = control.getByRole('dialog')
  await openSample()
  await expect(ask).toBeVisible()
  await control.keyboard.press('Escape')
  await expect(ask).toHaveCount(0)
  await expect(items(control)).toHaveCount(1)
  await openSample()
  await ask.getByRole('button').last().click()
  await expect.poll(() => kinds(control)).toEqual(SAMPLE)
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
