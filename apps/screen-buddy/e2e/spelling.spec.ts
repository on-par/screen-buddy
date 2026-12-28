import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, test, type Locator, type Page } from '@playwright/test'
import { addScreen, addSong, launch, pickNext, type Launched } from './app'

let launched: Launched
test.afterEach(async () => {
  await launched.close()
})

// The browser's own list of highlighted ranges, not what the app says it did. As a script: this project has no DOM types.
const RANGES = `[...CSS.highlights.get('spelling')].filter((range) => !range.collapsed)`

/** The words underlined on the page. */
const underlined = (control: Page) => control.evaluate<string[]>(`${RANGES}.map((range) => range.toString())`)

/** The middle of an underlined word, on the screen. */
async function whereIs(control: Page, word: string): Promise<{ x: number; y: number }> {
  await expect.poll(() => underlined(control)).toContain(word)
  return control.evaluate<{ x: number; y: number }>(`(() => {
    const { x, y, width, height } = ${RANGES}.find((range) => range.toString() === ${JSON.stringify(word)}).getBoundingClientRect()
    return { x: x + width / 2, y: y + height / 2 }
  })()`)
}

/** Right-clicks an underlined word. */
async function menuOn(control: Page, word: string): Promise<void> {
  const { x, y } = await whereIs(control, word)
  await control.mouse.click(x, y, { button: 'right' })
  await expect(control.getByRole('menu')).toBeVisible()
}

interface Area { value: string; selectionStart: number; selectionEnd: number; scrollTop: number; setSelectionRange(start: number, end: number): void }
const selection = (field: Locator) => field.evaluate((el: Area) => el.value.slice(el.selectionStart, el.selectionEnd))

const build = async (control: Page) => {
  await control.getByRole('button', { name: 'Build', exact: true }).click()
  await control.getByRole('tab', { name: '+ New song' }).click()
}

test('lyrics are underlined while typing; the menu fixes a word, and names, labels, numbers and addresses stay clean (70, 71, 72, 75)', async () => {
  launched = await launch()
  const { control } = launched
  await build(control)
  const lyrics = control.getByLabel('Lyrics')
  await lyrics.fill('Verse 1\nHow swet the sound, thee and thou\nBoaz met Ruth in Bethlehem\nYHWH 2024 www.church.org\nsaved a wrech')
  await expect.poll(() => underlined(control)).toEqual(['swet', 'wrech'])

  // The underline sits on the word in the field: a double click there selects it.
  const { x, y } = await whereIs(control, 'swet')
  await control.mouse.dblclick(x, y)
  expect(await selection(lyrics)).toBe('swet')

  // The best suggestion is first, and a click puts it in. The field's own undo takes it back.
  await menuOn(control, 'swet')
  const first = control.getByRole('menuitem').first()
  await expect(first).toHaveText('sweet')
  expect(await control.getByRole('menuitem').count()).toBeLessThanOrEqual(8)
  await first.click()
  await expect(lyrics).toHaveValue(/How sweet the sound/)
  await expect(lyrics).toBeFocused()
  await expect.poll(() => underlined(control)).toEqual(['wrech'])
  await control.keyboard.press('ControlOrMeta+Z')
  await expect(lyrics).toHaveValue(/How swet the sound/)

  // Return takes the first suggestion; Esc only closes the menu.
  await menuOn(control, 'swet')
  await control.keyboard.press('Escape')
  await expect(control.getByRole('menu')).toHaveCount(0)
  await expect(lyrics).toHaveValue(/swet/)
  await menuOn(control, 'swet')
  await expect(control.getByRole('menuitem', { name: 'sweet', exact: true })).toBeVisible()
  await control.keyboard.press('Enter')
  await expect(lyrics).toHaveValue(/How sweet the sound/)

  // Nothing changes by itself.
  await lyrics.evaluate((el: Area) => el.setSelectionRange(el.value.length, el.value.length))
  await lyrics.pressSequentially(' teh ')
  await expect.poll(() => underlined(control)).toContain('teh')
  await expect(lyrics).toHaveValue(/ teh $/)
})

test('⌘; goes from one misspelled word to the next and round again (74)', async () => {
  launched = await launch()
  const { control } = launched
  await build(control)
  const lyrics = control.getByLabel('Lyrics')
  await lyrics.fill(`swet\n${'grace\n'.repeat(60)}wrech`)
  await expect.poll(() => underlined(control)).toEqual(['swet', 'wrech'])
  // The key comes right after the field scrolls, before the next frame: the jump must still see where the field is.
  await control.evaluate(`(() => {
    const field = document.querySelector('textarea[aria-label="Lyrics"]')
    field.focus()
    field.setSelectionRange(1, 1)
    field.scrollTop = 0
    field.dispatchEvent(new KeyboardEvent('keydown', { key: ';', metaKey: true, bubbles: true, cancelable: true }))
  })()`)
  expect(await selection(lyrics)).toBe('wrech')
  expect(await lyrics.evaluate((el: Area) => el.scrollTop)).toBeGreaterThan(0)
  await control.keyboard.press('Meta+;')
  expect(await selection(lyrics)).toBe('swet')
})

// A limit in milliseconds measures this machine as well as the app: a busy one can miss it once. A real slowdown misses it every time.
test.describe('speed', () => {
  test.describe.configure({ retries: 2 })

  test('pasting 10,000 words underlines within a second and does not hold up typing (77)', async () => {
    launched = await launch()
    const { control } = launched
    await build(control)
    const lyrics = control.getByLabel('Lyrics')
    const paste = `${'Amazing grace how sweet the sound that saved a\n'.repeat(1110)}wrech`
    await lyrics.focus()
    // insertHTML puts the text in at once, as a paste does (and leaves this Mac's clipboard alone). insertText would type it
    // line by line, which takes the browser half a second or more by itself, in a field with no spell check too.
    const took = await control.evaluate<number>(`(async () => {
      const started = performance.now()
      document.execCommand('insertHTML', false, ${JSON.stringify(paste)})
      while (!${RANGES}.length && performance.now() - started < 10000) await new Promise((done) => setTimeout(done, 10))
      return performance.now() - started
    })()`)
    await expect(lyrics).toHaveValue(paste)
    test.info().annotations.push({ type: 'underlined after ms', description: String(Math.round(took)) })
    expect(took).toBeLessThan(1000)
  })
})

test('ignored words, the personal dictionary and the spelling settings last as long as they should (73, 74, 76)', async () => {
  launched = await launch()
  let { control } = launched
  const { userData } = launched
  await addSong(control, 'Welcome', 'Kaytlin and Brayleigh met Zorvath')
  await build(control)
  const text = 'Kaytlin and Brayleigh met Zorvath'
  await control.getByLabel('Lyrics').fill(text)
  await menuOn(control, 'Kaytlin')
  await control.getByRole('menuitem', { name: 'Ignore', exact: true }).click()
  await expect.poll(() => underlined(control)).toEqual(['Brayleigh', 'Zorvath'])
  await menuOn(control, 'Brayleigh')
  await control.getByRole('menuitem', { name: 'Ignore in this service' }).click()
  await expect.poll(() => underlined(control)).toEqual(['Zorvath'])
  await menuOn(control, 'Zorvath')
  await control.getByRole('menuitem', { name: 'Add to dictionary' }).click()
  await expect.poll(() => underlined(control)).toEqual([])

  const file = join(userData, 'Sunday.screenbuddy')
  await pickNext(launched, 'save', file)
  await control.keyboard.press('Meta+S')
  await expect.poll(() => launched.title()).toBe('Screen Buddy – Sunday')
  expect(JSON.parse(readFileSync(file, 'utf8'))).toMatchObject({ ignoredWords: ['Brayleigh'] })
  await Promise.all([launched.app.waitForEvent('close'), launched.quit()])

  // Reopened: only the word ignored for that session is underlined again.
  launched = await launch(undefined, undefined, userData)
  ;({ control } = launched)
  await build(control)
  await control.getByLabel('Lyrics').fill(text)
  await expect.poll(() => underlined(control)).toEqual(['Kaytlin'])

  // A new service forgets the word ignored in the other one, and keeps the dictionary.
  await control.keyboard.press('Meta+N')
  await expect.poll(() => underlined(control)).toEqual(['Kaytlin', 'Brayleigh'])

  await control.keyboard.press('Meta+,')
  const settings = control.getByRole('dialog', { name: 'Settings' })
  const words = settings.getByRole('list', { name: 'Personal dictionary' })
  await expect(words.getByRole('listitem')).toHaveCount(1)
  await settings.getByRole('button', { name: 'Remove Zorvath' }).click()
  await expect.poll(() => underlined(control)).toEqual(['Kaytlin', 'Brayleigh', 'Zorvath'])
  await settings.getByLabel('Add word').fill('two words')
  await control.keyboard.press('Enter')
  await expect(settings.getByRole('alert')).toBeVisible()
  await settings.getByLabel('Add word').fill('Kaytlin')
  await control.keyboard.press('Enter')
  await expect(words.getByRole('listitem')).toHaveCount(1)
  await expect.poll(() => underlined(control)).toEqual(['Brayleigh', 'Zorvath'])

  // Only bundled languages, and each spells its own way.
  await expect(settings.getByLabel('Language').getByRole('option')).toHaveCount(2)
  await settings.getByLabel('Language').selectOption('en-US')
  await settings.getByRole('switch', { name: 'Check spelling as I type' }).click()
  await expect.poll(() => underlined(control)).toEqual([])
  await settings.getByRole('switch', { name: 'Check spelling as I type' }).click()
  await settings.getByRole('button', { name: 'Done' }).click()
  await control.getByLabel('Lyrics').fill('The colour of grace')
  await expect.poll(() => underlined(control)).toEqual(['colour'])
  await control.keyboard.press('Meta+,')
  await settings.getByLabel('Language').selectOption('en-GB')
  await expect.poll(() => underlined(control)).toEqual([])
})

test('titles, slides, text items, lower thirds, messages and notes are checked; names and searches are not (12.1)', async () => {
  launched = await launch()
  const { control } = launched
  const expectOnly = async (...words: string[]) => expect.poll(() => underlined(control)).toEqual(words)

  await addScreen(control, 'Projecter', 'Projector')
  await addSong(control, 'Grace', 'How swet the sound')
  await expectOnly()
  await control.getByRole('button', { name: 'Build', exact: true }).click()
  await control.getByRole('button', { name: /^Slide How swet/ }).click()
  await expectOnly('swet')
  // Choosing from the menu keeps the slide open: it is saved when the field is left.
  await menuOn(control, 'swet')
  await control.getByRole('menuitem', { name: 'sweet', exact: true }).click()
  await expect(control.getByLabel('Slide text')).toHaveValue('How sweet the sound')
  await control.keyboard.press('Escape')

  await control.getByRole('tab', { name: '+ New song' }).click()
  await control.getByLabel('Song title').fill('Amazng Grace')
  await expectOnly('Amazng')
  await control.getByRole('button', { name: 'Show', exact: true }).click()

  await control.getByRole('button', { name: 'Edit Lower third' }).click()
  const lowerThird = control.getByRole('dialog', { name: 'Lower third' })
  await lowerThird.getByLabel('Title', { exact: true }).fill('Pastr Ruth')
  await lowerThird.getByLabel('Subtitle').fill('Leed pastor')
  await expectOnly('Pastr', 'Leed')
  // The menu's Esc is its own: the editor stays open.
  await menuOn(control, 'Pastr')
  await control.keyboard.press('Escape')
  await expect(lowerThird).toBeVisible()
  await menuOn(control, 'Pastr')
  await control.getByRole('menuitem', { name: 'Pastor', exact: true }).click()
  await expect(lowerThird.getByLabel('Title', { exact: true })).toHaveValue('Pastor Ruth')
  await lowerThird.getByRole('button', { name: 'Cancel' }).click()

  await control.getByRole('button', { name: 'Edit Overlay' }).click()
  const overlay = control.getByRole('dialog', { name: 'Overlay' })
  await overlay.getByRole('radio').last().click()
  await overlay.getByLabel('Message').last().fill('Welcom')
  await expectOnly('Welcom')
  await overlay.getByRole('button', { name: 'Cancel' }).click()

  await control.getByRole('button', { name: 'Song library' }).click()
  await control.getByRole('searchbox', { name: 'Search songs' }).fill('swet')
  await expectOnly()
  await control.getByRole('button', { name: 'Cancel' }).click()

  await control.keyboard.press('Meta+Shift+I')
  const notes = control.getByRole('dialog', { name: 'Import notes' })
  await notes.getByRole('tab').last().click()
  await notes.getByLabel('Notes').fill('Forgivness is free')
  await expectOnly('Forgivness')
})

test('the word menu corrects a draft in both slide editors before the operator saves it', async () => {
  launched = await launch()
  const { control } = launched
  await addSong(control, 'Grace', 'How swet the sound')
  for (const name of ['Edit text', 'Edit slides…']) {
    await control.getByRole('button', { name: /^Cue 01/ }).click({ button: 'right' })
    await control.getByRole('menuitem', { name }).click()
    await menuOn(control, 'swet')
    await control.getByRole('menuitem', { name: 'sweet', exact: true }).click()
    await expect(control.getByLabel('Slide text')).toHaveValue('How sweet the sound')
    await control.getByRole('button', { name: name === 'Edit text' ? 'Cancel' : 'Save', exact: true }).click()
    await expect(control.getByRole('dialog')).toHaveCount(0)
  }
  await expect(control.getByRole('img', { name: 'How sweet the sound' }).first()).toBeVisible()
})
