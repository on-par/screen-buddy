import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, test, type Page } from '@playwright/test'
import { fileText } from '../src/main/service-file'
import { emptyService, songFromLyrics } from '../src/main/songs'
import { STARTER_THEMES } from '../src/shared/design'
import { fileRef } from '../src/shared/media'
import { markUnverified } from '../src/main/unverified'
import { addScreen, addSong, laptop, launch, pickNext, projector, slides, type Launched } from './app'

/** Adds a word to the dictionary from its row, with the keyboard alone. */
async function addWord(control: Page, word: string): Promise<void> {
  await control.getByRole('button', { name: `More for ${word}` }).focus()
  await control.keyboard.press('Space')
  const menu = control.getByRole('menu')
  await expect(menu).toBeFocused()
  await expect(menu.getByText('Looking…')).toHaveCount(0)
  await control.keyboard.press('ArrowUp')
  await control.keyboard.press('Enter')
  await expect(control.getByRole('button', { name: `More for ${word}` })).toHaveCount(0)
}

let launched: Launched
test.afterEach(async () => {
  await launched.close()
})

test('the count follows the service, the panel fixes and undoes, and rows go to their slide (78, 79, 80)', async () => {
  launched = await launch()
  const { control } = launched
  const button = control.getByRole('button', { name: /^Check service/ })
  const count = button.getByTestId('check-count')
  await addScreen(control, 'Main', 'Projector')
  await expect(count).toHaveCount(0)
  await addSong(control, 'Grace', 'How swet the sound\nThat saved a wrech\n\nI once was lost\nbut now am found')
  await expect(count).toHaveText('2')

  await control.keyboard.press('Meta+Shift+K')
  const panel = control.getByRole('complementary', { name: 'Side panel' })
  await expect(panel.getByRole('tab', { selected: true })).toBeVisible()
  const spelling = panel.getByRole('region', { name: 'Spelling' })
  await expect(spelling.getByRole('listitem')).toHaveCount(2)
  await expect(panel.getByRole('tab').getByTestId('check-count')).toHaveText('2')

  // A row goes to its slide in Build.
  await spelling.getByRole('button', { name: /^wrech/ }).click()
  await expect(control.getByRole('button', { name: /^Slide How swet/ })).toBeFocused()

  // One at a time, then all at once, and one Undo for the lot.
  await spelling.getByRole('button', { name: /^Fix swet/ }).click()
  await expect(spelling.getByRole('listitem')).toHaveCount(1)
  await expect(control.getByRole('button', { name: /^Slide How sweet the sound/ })).toBeVisible()
  await expect(count).toHaveText('1')
  await control.getByRole('status').getByRole('button', { name: 'Undo' }).click()
  await expect(spelling.getByRole('listitem')).toHaveCount(2)
  await panel.getByRole('button', { name: /^Fix 2/ }).click()
  await expect(count).toHaveCount(0)
  await expect(spelling).toHaveCount(0)
  await expect(control.getByRole('button', { name: /^Slide How sweet the sound/ })).toBeVisible()
  await control.getByRole('status').getByRole('button', { name: 'Undo' }).click()
  await expect(count).toHaveText('2')

  // Seen once: coming back to Build does not go to that slide again.
  await control.getByRole('button', { name: 'Show', exact: true }).click()
  await control.getByRole('button', { name: 'Build', exact: true }).click()
  await expect(control.getByRole('button', { name: /^Slide How swet/ })).toBeVisible()
  await expect(control.getByRole('button', { name: /^Slide How swet/ })).not.toBeFocused()

  // The word menu works from a row too.
  await spelling.getByRole('button', { name: 'More for swet' }).click()
  await control.getByRole('menuitem', { name: 'Ignore in this service' }).click()
  await expect(count).toHaveText('1')

  // Off air, Esc closes the panel.
  await control.keyboard.press('Escape')
  await expect(panel).toHaveCount(0)
})

test('text too long and a lost display are found with a way to fix them (78)', async () => {
  launched = await launch()
  const { control } = launched
  await addScreen(control, 'Main', 'Projector')
  await addSong(control, 'Grace', 'Amazing grace')
  await control.getByRole('button', { name: 'Build', exact: true }).click()
  await control.getByRole('button', { name: /^Slide Amazing grace/ }).click()
  await control.getByLabel('Slide text').fill(Array.from({ length: 30 }, () => 'Amazing grace').join('\n'))
  await control.getByLabel('Slide text').blur()
  await control.getByRole('button', { name: 'This service only' }).click()
  await control.getByRole('button', { name: /^Check service/ }).click()
  const panel = control.getByRole('complementary', { name: 'Side panel' })
  const fixes = panel.getByRole('region', { name: 'Needs a fix' })
  await expect(fixes.getByRole('button', { name: 'Open in Build' })).toBeVisible()
  // The slide's tile in Show says so too, until the words fit.
  const badge = control.getByRole('region', { name: 'Cues' }).getByRole('img', { name: 'Text too long: some words are cut off.' })
  await control.getByRole('button', { name: 'Show', exact: true }).click()
  await expect(badge).toBeVisible()
  await control.keyboard.press('Meta+Z')
  await expect(badge).toHaveCount(0)
  await control.keyboard.press('Meta+Shift+Z')
  await expect(badge).toBeVisible()

  launched.displays([laptop])
  await expect(fixes.getByRole('button', { name: 'Choose display' })).toBeVisible()
  // The panel leaves the lost display banner's buttons in reach.
  await control.getByRole('alert').getByRole('button', { name: 'Pick another display' }).click()
  await expect(control.getByRole('dialog', { name: 'Pick a display' })).toBeVisible()
  await control.keyboard.press('Escape')
  await fixes.getByRole('button', { name: 'Choose display' }).click()
  await expect(control.getByRole('dialog', { name: 'Pick a display' })).toBeVisible()
  await control.keyboard.press('Escape')
  launched.displays([laptop, projector])
  await expect(fixes.getByRole('button', { name: 'Choose display' })).toHaveCount(0)
})

test('Go Live asks once per show when something needs a look, and never when the service is clear (81)', async () => {
  launched = await launch()
  const { control } = launched
  const goLive = control.getByRole('button', { name: 'Go Live', exact: true })
  const count = control.getByRole('button', { name: /^Check service/ }).getByTestId('check-count')
  await addScreen(control, 'Main', 'Projector')
  // "No screens" counts 1 as well: wait until it is gone, so the 1 below is the misspelled word.
  await expect(goLive).toBeEnabled()
  await expect(count).toHaveCount(0)
  await addSong(control, 'Grace', 'How swet the sound')
  await expect(count).toHaveText('1')
  await control.keyboard.press('Space')
  const live = control.getByRole('button', { name: 'LIVE', exact: true })
  const reminder = control.getByRole('dialog', { name: 'Before you go live' })
  const endShow = async () => {
    await live.click()
    await control.getByRole('dialog', { name: 'End show' }).getByRole('button', { name: 'End show' }).click()
    await expect(goLive).toBeVisible()
  }

  await goLive.click()
  await expect(reminder).toBeVisible()
  await expect(live).toHaveCount(0)
  await reminder.getByRole('button', { name: 'Check service' }).click()
  const panel = control.getByRole('complementary', { name: 'Side panel' })
  await expect(panel).toBeVisible()
  // It never covers Show's slides or their buttons.
  await control.getByRole('button', { name: 'Media', exact: true }).click({ trial: true })
  await expect(reminder).toHaveCount(0)
  // Asked once: now it goes live.
  await goLive.click()
  await expect(live).toBeVisible()
  await expect.poll(() => slides(launched)).toEqual({ '2': 'How swet the sound' })
  // A key pressed in a row's word menu stays in the menu: it never clears a layer or takes a cue.
  const more = panel.getByRole('button', { name: 'More for swet' })
  await more.focus()
  await control.keyboard.press('Space')
  await expect(control.getByRole('menu')).toBeFocused()
  await control.keyboard.press('F2')
  await expect(control.getByRole('menu')).toHaveCount(0)
  await expect(more).toBeFocused()
  await expect(control.getByRole('button', { name: /^Restore/ })).toHaveCount(0)
  expect(await slides(launched)).toEqual({ '2': 'How swet the sound' })
  // On air, Esc clears the screens at once, even with the panel open.
  await control.keyboard.press('Escape')
  await expect.poll(() => slides(launched)).toEqual({ '2': '-' })
  await expect(panel).toBeVisible()
  await control.keyboard.press('F2')
  await endShow()

  // The next show asks again.
  await goLive.click()
  await reminder.getByRole('button', { name: 'Go Live anyway' }).click()
  await expect(live).toBeVisible()
  await endShow()

  await panel.getByRole('button', { name: /^Fix 1/ }).click()
  await expect(panel.getByRole('region', { name: 'Spelling' })).toHaveCount(0)
  await goLive.click()
  await expect(live).toBeVisible()
  await expect(reminder).toHaveCount(0)
})

test('on air, Space takes the next cue after a click, and stays in the panel for the keyboard', async () => {
  launched = await launch()
  const { control } = launched
  await addScreen(control, 'Main', 'Projector')
  await addSong(control, 'Grace', 'How swet the sound\n\nThat saved a wrech\n\nI once was lost\n\nWas blynd')
  await expect(control.getByRole('button', { name: /^Check service/ }).getByTestId('check-count')).toHaveText('3')
  await control.getByRole('button', { name: 'Go Live', exact: true }).click()
  await control.getByRole('dialog', { name: 'Before you go live' }).getByRole('button', { name: 'Go Live anyway' }).click()
  await control.keyboard.press('Space')
  await expect.poll(() => slides(launched)).toEqual({ '2': 'How swet the sound' })

  // A clicked button keeps the focus, but Space still belongs to the show.
  await control.getByRole('button', { name: /^Check service/ }).click()
  const panel = control.getByRole('complementary', { name: 'Side panel' })
  await expect(panel).toBeVisible()
  await control.keyboard.press('Space')
  await expect.poll(() => slides(launched)).toEqual({ '2': 'That saved a wrech' })
  await expect(panel).toBeVisible()

  // Reached with Tab, a button is pressed by Space, and the focus goes on to the next row when its own row is done.
  await addWord(control, 'swet')
  const rows = panel.getByRole('region', { name: 'Spelling' }).getByRole('listitem')
  await expect(rows).toHaveCount(2)
  await expect(rows.first().getByRole('button').first()).toBeFocused()
  await addWord(control, 'wrech')
  await addWord(control, 'blynd')
  await expect(panel.getByRole('tab')).toBeFocused()
  await control.keyboard.press('Space')
  // Looking again must not let go of the focus either.
  await panel.getByRole('button', { name: 'Check again' }).focus()
  await control.keyboard.press('Space')
  await control.keyboard.press('Space')
  await expect(panel.getByRole('button', { name: 'Check again' })).toBeEnabled()
  expect(await slides(launched)).toEqual({ '2': 'That saved a wrech' })
})

test('a missing file only the media bin holds is shown in the bin', async () => {
  launched = await launch()
  const { control } = launched
  const file = join(launched.userData, 'Bin.screenbuddy')
  const missing = join(launched.userData, 'gone.png')
  writeFileSync(file, fileText({ ...emptyService(), mediaBin: [{ file: fileRef(missing), duration: null }] }, file))
  await pickNext(launched, 'open', file)
  await control.keyboard.press('Meta+O')
  await expect.poll(() => launched.title()).toBe('Screen Buddy – Bin')
  await control.keyboard.press('Meta+Shift+K')
  await control.getByRole('region', { name: 'Needs a fix' }).getByRole('button', { name: /^Media not found/ }).click()
  await expect(control.getByRole('region', { name: 'Media bin' })).toBeVisible()
})

test('lyrics an assistant adds are unverified until someone reviews them', async () => {
  launched = await launch()
  const { control } = launched
  // A service saved after an assistant wrote its song (the MCP door itself is covered in unverified.spec.ts).
  const song = songFromLyrics('song-1', 'Grace', 'Amazing grace\n\nHow sweet the sound', 2)
  if (typeof song === 'string') throw new Error(song)
  const file = join(launched.userData, 'Assistant.screenbuddy')
  writeFileSync(file, fileText({ ...emptyService(), items: markUnverified([], [song], 'assistant') }, file))
  await pickNext(launched, 'open', file)
  await control.keyboard.press('Meta+O')
  await expect.poll(() => launched.title()).toBe('Screen Buddy – Assistant')

  await control.keyboard.press('Meta+Shift+K')
  const look = control.getByRole('region', { name: 'Worth a look' })
  const row = look.getByRole('listitem').filter({ hasText: 'Grace' })
  await row.getByRole('button').first().click()
  await expect(control.getByRole('button', { name: /^Slide Amazing grace/ })).toBeFocused()
  const badges = control.getByLabel('Sections').getByText('Unverified')
  await expect(badges).toHaveCount(2)
  await row.getByRole('button', { name: 'Mark reviewed' }).click()
  await expect(row).toHaveCount(0)
  await expect(badges).toHaveCount(0)
})

test('a font that is not on this Mac is listed for a lyric style and for a design, and each row opens its fix', async () => {
  launched = await launch()
  const { control } = launched
  const own = songFromLyrics('song-1', 'Grace', 'Amazing grace', 2)
  const designed = songFromLyrics('song-2', 'Doxology', 'Praise God', 2)
  if (typeof own === 'string' || typeof designed === 'string') throw new Error('No song.')
  const font = { family: 'No Such Font', bold: true }
  const elements = STARTER_THEMES[0]?.elements.map((e) => (e.kind === 'text' ? { ...e, style: { ...e.style, font } } : e)) ?? []
  const items = [
    { ...own, style: { font } },
    { ...designed, sections: designed.sections.map((s) => ({ ...s, slides: s.slides.map((slide) => ({ ...slide, design: { elements } })) })) },
  ]
  const file = join(launched.userData, 'Fonts.screenbuddy')
  writeFileSync(file, fileText({ ...emptyService(), items }, file))
  await pickNext(launched, 'open', file)
  await control.keyboard.press('Meta+O')
  await expect.poll(() => launched.title()).toBe('Screen Buddy – Fonts')

  await control.keyboard.press('Meta+Shift+K')
  const rows = control.getByRole('region', { name: 'Needs a fix' }).getByRole('listitem').filter({ hasText: 'Font not on this Mac: No Such Font' })
  await expect(rows).toHaveCount(2)
  await rows.filter({ hasText: 'Doxology' }).getByRole('button', { name: 'Open design' }).click()
  const designer = control.getByRole('dialog').filter({ hasText: 'The font No Such Font is not on this Mac' })
  await expect(designer).toBeVisible()
  await control.keyboard.press('Escape')
  await expect(designer).toHaveCount(0)

  await rows.filter({ hasText: 'Grace' }).getByRole('button', { name: 'Open Lyric style' }).click()
  const style = control.getByRole('complementary', { name: 'Lyric style' })
  await expect(style.getByRole('button', { name: 'This song' })).toHaveAttribute('aria-pressed', 'true')
  await style.getByRole('button', { name: 'Font, No Such Font' }).click()
  await control.getByRole('dialog', { name: 'Fonts' }).getByRole('button', { name: /^Inter/ }).click()
  await control.keyboard.press('Meta+Shift+K')
  await expect(rows).toHaveCount(1)
})
