// Sections of the service, empty slots and finding slides (issue 14), as a volunteer uses them.
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, test, type Page } from '@playwright/test'
import { addScreen, addSong, launch, pickNext, slides, type Launched } from './app'

const SONG = 'Verse 1\nAmazing grace\n\nChorus\nMy chains are gone\n\nVerse 2\nThe Lord has promised\n\nChorus'

let launched: Launched
test.afterEach(async () => {
  await launched.close()
})

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })
const list = (page: Page) => page.getByRole('tablist', { name: 'Service items' })
const tab = (page: Page, name: string) => list(page).getByRole('tab', { name })
const section = (page: Page, name: string) => button(page, `${name} section`)
/** The list from top to bottom: headings and items. */
const rows = (page: Page) => list(page).locator('[data-row] > span:not(.mono, .media-still)').allTextContents()

async function addSection(page: Page, name: string, where = 'At the end, empty') {
  await button(page, 'Add item').click()
  await page.getByRole('button', { name: /^Section/ }).click()
  const form = page.getByRole('dialog', { name: 'Add section' })
  await form.getByRole('button', { name, exact: true }).click()
  if (await form.getByLabel('Where').count()) await form.getByLabel('Where').selectOption({ label: where })
  await form.getByRole('button', { name: 'Add to service' }).click()
  await expect(section(page, name)).toBeVisible()
}

async function addText(page: Page, title: string, text: string) {
  await button(page, 'Add item').click()
  await button(page, 'Text').click()
  const form = page.getByRole('dialog', { name: 'Add item' })
  await form.getByLabel('Item title').fill(title)
  await form.getByLabel('Slide blocks').fill(text)
  await form.getByRole('button', { name: 'Add to service' }).click()
  await expect(tab(page, title)).toBeVisible()
}

async function sunday(): Promise<Page> {
  launched = await launch()
  const { control } = launched
  await addSong(control, 'Grace', SONG)
  await addSection(control, 'Worship', 'Above Grace')
  await addSection(control, 'Sermon')
  await addText(control, 'Notes', 'Point one\n\nPoint two')
  return control
}

test('find and take a sermon slide while a song is live, then go straight back to its chorus', async () => {
  const control = await sunday()
  await addScreen(control, 'Main', 'Projector')
  await tab(control, 'Grace').click()
  await control.getByRole('button', { name: /^Cue 01/ }).click()
  await button(control, 'Go Live').click()
  await expect.poll(() => slides(launched)).toEqual({ '2': 'Amazing grace' })

  // Looking for a slide changes nothing on screen: not typing, not Space in the search, not Enter.
  await control.keyboard.press('Meta+f')
  await control.keyboard.type('point  TWO')
  await expect(control.getByRole('button', { name: /^Cue/ })).toHaveCount(1)
  await control.keyboard.press('Enter')
  await expect(control.getByRole('button', { name: /^Cue 02/ })).toBeFocused()
  expect(await slides(launched)).toEqual({ '2': 'Amazing grace' })
  // Esc from a result leaves the search, and clears no screen.
  await control.keyboard.press('Escape')
  await expect(control.getByLabel('Find a slide')).toHaveValue('')
  expect(await slides(launched)).toEqual({ '2': 'Amazing grace' })
  await control.getByLabel('Find a slide').fill('point two')
  // A double click takes the slide it was on, not the one that comes under the pointer when the search closes.
  await control.getByRole('button', { name: /^Cue 02/ }).dblclick()
  await expect.poll(() => slides(launched)).toEqual({ '2': 'Point two' })
  await expect(control.getByRole('button', { name: /^Cue 02/ })).toHaveAttribute('aria-current', 'true')
  expect(await slides(launched)).toEqual({ '2': 'Point two' })
  await expect(control.getByLabel('Find a slide')).toHaveValue('')
  await expect(tab(control, 'Notes')).toHaveAttribute('aria-selected', 'true')

  // Browse the song, with a way back to what is live.
  await tab(control, 'Grace').click()
  await button(control, 'Back to live').click()
  await expect(tab(control, 'Notes')).toHaveAttribute('aria-selected', 'true')
  await expect(button(control, 'Back to live')).toHaveCount(0)
  await tab(control, 'Grace').click()
  await control.getByRole('button', { name: 'Cue 04 Chorus' }).click()
  await expect.poll(() => slides(launched)).toEqual({ '2': 'My chains are gone' })

  // The next preview names the section Next goes into. Esc in the search clears the search, not the screens.
  await expect(control.getByLabel('Next', { exact: true })).toContainText('Sermon')
  await control.getByLabel('Find a slide').fill('nothing like this')
  await expect(control.getByText('No slide in this service matches')).toBeVisible()
  await control.keyboard.press('Escape')
  await expect(control.getByLabel('Find a slide')).toHaveValue('')
  expect(await slides(launched)).toEqual({ '2': 'My chains are gone' })
})

/** The same service, built through the app's own action door: the tests that use it are about moving things. */
async function builtSunday(): Promise<Page> {
  launched = await launch()
  const { control } = launched
  const actions = [
    { type: 'add_group', name: 'Worship' }, { type: 'add_song_from_lyrics', title: 'Grace', lyrics: SONG },
    { type: 'add_group', name: 'Sermon' }, { type: 'add_text_item', title: 'Notes', text: 'Point one\n\nPoint two' },
  ]
  for (const action of actions) await control.evaluate(`window.buddy.act(${JSON.stringify(action)})`)
  await expect(tab(control, 'Notes')).toBeVisible()
  return control
}

async function liveSunday(): Promise<Page> {
  const control = await builtSunday()
  await addScreen(control, 'Main', 'Projector')
  await tab(control, 'Grace').click()
  await control.getByRole('button', { name: /^Cue 01/ }).click()
  await button(control, 'Go Live').click()
  await expect.poll(() => slides(launched)).toEqual({ '2': 'Amazing grace' })
  expect(await rows(control)).toEqual(['Worship', 'Grace', 'Sermon', 'Notes'])
  return control
}

test('the keyboard moves items and sections while live, with nothing changing on screen', async () => {
  const control = await liveSunday()

  // Keyboard: the arrows walk the list, ⌥ and an arrow moves the row, and the focus stays on it.
  await tab(control, 'Notes').click()
  await control.keyboard.press('Alt+ArrowUp')
  await expect.poll(() => rows(control)).toEqual(['Worship', 'Grace', 'Notes', 'Sermon'])
  await control.keyboard.press('Alt+ArrowUp')
  await expect.poll(() => rows(control)).toEqual(['Worship', 'Notes', 'Grace', 'Sermon'])
  await expect(tab(control, 'Notes')).toBeFocused()
  await control.keyboard.press('ArrowUp')
  await expect(section(control, 'Worship')).toBeFocused()
  await control.keyboard.press('Alt+ArrowDown')
  await expect.poll(() => rows(control)).toEqual(['Sermon', 'Worship', 'Notes', 'Grace'])
  expect(await slides(launched)).toEqual({ '2': 'Amazing grace' })
})

test('dragging and collapsing while live change nothing on screen', async () => {
  const control = await liveSunday()
  await section(control, 'Sermon').dragTo(section(control, 'Worship'))
  await expect.poll(() => rows(control)).toEqual(['Sermon', 'Notes', 'Worship', 'Grace'])
  await tab(control, 'Notes').dragTo(section(control, 'Worship'))
  await expect.poll(() => rows(control)).toEqual(['Sermon', 'Worship', 'Notes', 'Grace'])
  await tab(control, 'Grace').dragTo(tab(control, 'Notes'))
  await expect.poll(() => rows(control)).toEqual(['Sermon', 'Worship', 'Grace', 'Notes'])

  // A collapsed section still shows that it holds what is live.
  await button(control, 'Collapse Worship').click()
  await expect.poll(() => rows(control)).toEqual(['Sermon', 'Worship'])
  await expect(list(control).locator('.group-row').last()).toHaveAttribute('data-live', 'true')
  expect(await slides(launched)).toEqual({ '2': 'Amazing grace' })
})

test('sections are saved and opened again, and Ungroup keeps the items', async () => {
  const control = await builtSunday()
  const file = join(mkdtempSync(join(tmpdir(), 'screen-buddy-services-')), 'Sunday.screenbuddy')
  await pickNext(launched, 'save', file)
  await control.keyboard.press('Meta+s')
  await expect.poll(() => launched.title()).toBe('Screen Buddy – Sunday')
  await section(control, 'Worship').click()
  await button(control, 'Ungroup').click()
  await expect.poll(() => rows(control)).toEqual(['Grace', 'Sermon', 'Notes'])
  await control.getByRole('status').getByRole('button', { name: 'Undo' }).click()
  await expect.poll(() => rows(control)).toEqual(['Worship', 'Grace', 'Sermon', 'Notes'])
  await pickNext(launched, 'open', file)
  await control.keyboard.press('Meta+o')
  await expect.poll(() => rows(control)).toEqual(['Worship', 'Grace', 'Sermon', 'Notes'])
})

test('a template keeps sections and empty slots, and each week fills them without changing the template', async () => {
  launched = await launch()
  const { control } = launched
  await addSection(control, 'Worship')
  await button(control, 'Add item').click()
  await control.getByRole('button', { name: /^Empty slot/ }).click()
  await control.getByLabel('What goes here').fill('Opening song')
  await button(control, 'Add to service').click()
  await expect(control.getByText('Opening song is an empty slot')).toBeVisible()
  await addSection(control, 'Sermon')
  await expect(control.getByText('Sermon is empty')).toBeVisible()

  await button(control, 'Templates').click()
  await control.getByLabel('Save this service as a template').fill('Sunday')
  await button(control, 'Save template').click()
  const start = async () => {
    await button(control, 'Templates').click()
    await button(control, 'New service from Sunday').click()
    await button(control, 'Discard changes').click()
    await expect.poll(() => rows(control)).toEqual(['Worship', 'Opening song', 'Sermon'])
  }
  await start()
  await tab(control, 'Opening song').click()
  await addSong(control, 'Grace', SONG)
  await expect.poll(() => rows(control)).toEqual(['Worship', 'Grace', 'Sermon'])
  await start()
})

test('a slide from a theme fills an empty slot, and is found by what its design says', async () => {
  const control = await builtSunday()
  await section(control, 'Sermon').click()
  await control.evaluate(`window.buddy.act({ type: 'add_slot', title: 'Title slide' })`)
  await tab(control, 'Title slide').click()
  await button(control, 'Add item').click()
  await button(control, 'Slide from a theme').click()
  const themes = control.getByRole('dialog', { name: 'Themes' })
  await themes.getByRole('button', { name: 'Sermon title' }).click()
  await themes.getByLabel('Slide words').fill('Hope')
  await themes.getByRole('button', { name: 'Add to service' }).click()
  await expect.poll(() => rows(control)).toEqual(['Worship', 'Grace', 'Sermon', 'Notes', 'Hope'])
  const designer = control.getByRole('dialog', { name: 'Design slide' })
  await designer.getByRole('textbox', { name: 'Speaker' }).fill('Ana Lee')
  await designer.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(designer).toHaveCount(0)

  await tab(control, 'Grace').click()
  await control.getByLabel('Find a slide').fill('ana lee')
  await expect(control.getByRole('button', { name: /^Cue/ })).toHaveCount(1)
})
