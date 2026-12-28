import { expect, test, type Page } from '@playwright/test'
import { AMAZING_GRACE } from '../src/main/amazing-grace.fixture'
import { addScreen, addSong, laptop, launch, projector, side, slides, tv, type Launched } from './app'

const VERSE_1B = 'I once was lost, but now am found;\nWas blind, but now I see.'
const VERSE_2 = "'Twas grace that taught my heart to fear,\nAnd grace my fears relieved;"
const VERSE_2B = 'How precious did that grace appear\nThe hour I first believed.'

const cue = (control: Page, number: string) => control.getByRole('button', { name: new RegExp(`^Cue ${number} `) })
const card = (control: Page, name: string) => control.getByRole('article', { name: `${name} screen` })
const view = (control: Page, name: string) => control.getByRole('navigation', { name: 'Views' }).getByRole('button', { name })
const outputWindows = (launched: Launched) => launched.app.windows().filter((w) => w.url().includes('/output/'))

let launched: Launched
test.afterEach(async () => {
  await launched.close()
})

test('with no screens it asks for one and cannot go live (55)', async () => {
  launched = await launch()
  const { control } = launched

  await expect(control.getByRole('group', { name: 'Screens' }).getByText('Add your first screen')).toBeVisible()
  const goLive = control.getByRole('button', { name: 'Go Live' })
  await expect(goLive).toBeDisabled()
  await expect(goLive).toHaveAttribute('title', 'Add a screen first')
  await expect(control.getByRole('button', { name: 'Clear all' })).toBeDisabled()
})

test('screens, cues, Go Live, keys, clear and End show (24-28, 30-34)', async () => {
  launched = await launch()
  const { app, control } = launched
  await addSong(control, 'Amazing Grace', AMAZING_GRACE)

  // 24, 25, 44: displays other than the operator display, used ones disabled, names unique.
  await addScreen(control, 'Main', 'Projector')
  await control.getByRole('button', { name: /Add screen/ }).click()
  const dialog = control.getByRole('dialog', { name: 'Add screen' })
  await expect(dialog.getByRole('button', { name: /Projector/ })).toBeDisabled()
  await expect(dialog.getByRole('button', { name: /Projector/ })).toContainText('Used by Main')
  await expect(dialog.getByRole('button', { name: /Built-in/ })).toHaveCount(0)
  await dialog.getByLabel('Name').fill('main')
  await dialog.getByRole('button', { name: /Lobby TV/ }).click()
  await expect(dialog.getByRole('alert')).toHaveText('That name is taken.')
  await dialog.getByLabel('Name').fill('Lobby')
  await dialog.getByRole('button', { name: /Lobby TV/ }).click()
  await addScreen(control, 'Booth', 'Window on this Mac')
  await expect(control.getByRole('group', { name: 'Screens' }).getByRole('button', { name: /settings$/ })).toHaveCount(3)

  // 26: off air a cue changes the previews, opens nothing, and its pill reads PREVIEW.
  await cue(control, '02').click()
  await view(control, 'Screens').click()
  await expect(card(control, 'Main').getByRole('img')).toHaveAttribute('aria-label', VERSE_1B)
  await view(control, 'Show').click()
  await expect(cue(control, '02')).toContainText('PREVIEW')
  expect(outputWindows(launched)).toHaveLength(0)

  // 27: Go Live opens one output per screen, on its own (fake) display, showing the current content.
  await control.getByRole('button', { name: 'Go Live' }).click()
  await expect(control.getByRole('button', { name: 'LIVE' })).toBeVisible()
  await expect(cue(control, '02')).toContainText('LIVE')
  await expect.poll(() => slides(launched)).toEqual({ '2': VERSE_1B, '3': VERSE_1B, window: VERSE_1B })
  await expect.poll(() => outputWindows(launched).length).toBe(3)
  for (const output of outputWindows(launched)) expect(await output.evaluate<number>('innerWidth / innerHeight')).toBeCloseTo(16 / 9)
  for (const output of outputWindows(launched)) await expect(output.locator('body')).toHaveAttribute('data-renderer', 'webgl2')
  expect((await launched.outputs()).map((o) => o.frame?.layers.find((l) => l.kind === 'background')?.media)).toEqual([
    'aurora',
    'aurora',
    'aurora',
  ])

  // 28: LIVE asks first; Keep live changes nothing.
  await control.getByRole('button', { name: 'LIVE' }).click()
  await expect(control.getByRole('dialog', { name: 'End show' })).toContainText('End show? Screens go black.')
  await control.getByRole('button', { name: 'Keep live' }).click()
  expect(outputWindows(launched)).toHaveLength(3)

  // 31, 32: Space and arrows drive the cues in the control window; outputs never take focus or keys.
  await control.keyboard.press('Space')
  await expect.poll(() => slides(launched)).toEqual({ '2': VERSE_2, '3': VERSE_2, window: VERSE_2 })
  await control.keyboard.press('ArrowRight')
  await expect.poll(() => slides(launched)).toEqual({ '2': VERSE_2B, '3': VERSE_2B, window: VERSE_2B })
  await control.keyboard.press('ArrowLeft')
  await expect.poll(() => slides(launched)).toEqual({ '2': VERSE_2, '3': VERSE_2, window: VERSE_2 })
  expect(
    await app.evaluate(({ BrowserWindow }) =>
      BrowserWindow.getAllWindows()
        .filter((w) => w.webContents.getURL().includes('/output/'))
        .map((w) => w.isFocusable()),
    ),
  ).toEqual([false, false, false])

  // 33: F2 clears the Slide everywhere and restores it; Esc clears all and does not restore.
  await control.keyboard.press('F2')
  await expect.poll(() => slides(launched)).toEqual({ '2': '-', '3': '-', window: '-' })
  await expect(control.getByLabel('Slide layer')).toHaveAttribute('data-state', 'cleared')
  await control.keyboard.press('F2')
  await expect.poll(() => slides(launched)).toEqual({ '2': VERSE_2, '3': VERSE_2, window: VERSE_2 })
  await control.keyboard.press('F1')
  await expect.poll(async () => (await launched.outputs())[0]?.frame?.layers.map((l) => l.kind)).toEqual(['slide'])
  await control.keyboard.press('F1')
  await control.keyboard.press('Escape')
  await expect.poll(async () => (await launched.outputs()).map((o) => o.frame?.layers.length)).toEqual([0, 0, 0])
  await control.keyboard.press('Escape')
  await expect(control.getByRole('button', { name: 'Clear all' })).toBeDisabled()

  // 34, 30: a cue brings the Slide back; the Background stays cleared within the item.
  await cue(control, '05').click()
  await expect.poll(async () => (await launched.outputs()).map((o) => o.frame?.layers.map((l) => l.kind).join())).toEqual([
    'slide',
    'slide',
    'slide',
  ])

  // 31: at the end of the service nothing changes and a toast says so.
  await cue(control, '08').click()
  await control.keyboard.press('Space')
  await expect(control.getByRole('status').filter({ hasText: 'End of service' })).toBeVisible()
  await expect(cue(control, '08')).toContainText('LIVE')

  // 28: End show closes every output and keeps the cue and the layers.
  await control.getByRole('button', { name: 'LIVE' }).click()
  await control.getByRole('button', { name: 'End show' }).click()
  await expect.poll(() => outputWindows(launched).length).toBe(0)
  await expect(control.getByRole('button', { name: 'Go Live' })).toBeEnabled()
  await expect(cue(control, '08')).toContainText('PREVIEW')
})

// A limit in milliseconds measures this machine as well as the app: a busy one can miss it once. A real slowdown misses it every time.
test.describe('speed', () => {
  test.describe.configure({ retries: 2 })

  test('a display unplugged mid-show, Reconnect, return and Pick another display (39-44, 47)', async () => {
    launched = await launch(undefined, [laptop, projector, tv, side])
    const { control } = launched
    await addSong(control, 'Amazing Grace', AMAZING_GRACE)
    await addScreen(control, 'Main', 'Projector')
    await addScreen(control, 'Lobby', 'Lobby TV')
    await addScreen(control, 'Booth', 'Window on this Mac')
    await cue(control, '02').click()
    await control.getByRole('button', { name: 'Go Live' }).click()
    await expect.poll(() => outputWindows(launched).length).toBe(3)
    await view(control, 'Screens').click()
    const mainOutput = outputWindows(launched).find((w) => w.url().includes('display=2'))

    // 39: the output closes within 500 ms; the card, banner and chip say so; the others stay as they were.
    const unplugged = Date.now()
    launched.displays([laptop, projector, side])
    await expect.poll(() => outputWindows(launched).length, { timeout: 500, intervals: [25] }).toBe(2)
    expect(Date.now() - unplugged).toBeLessThan(500)
    await expect(card(control, 'Lobby')).toContainText('Display unplugged')
    await expect(control.getByRole('alert')).toContainText('Lobby lost its display.')
    await expect(control.getByRole('alert')).toContainText('Main and Booth are still live. Nothing else changed.')
    await expect(control.getByRole('status').filter({ hasText: '1 screen lost' })).toBeVisible()
    expect(outputWindows(launched)).toContain(mainOutput)
    expect(await slides(launched)).toEqual({ '2': VERSE_1B, window: VERSE_1B })

    // 40: Next keeps working for the others while Lobby is lost.
    await control.keyboard.press('Space')
    await expect.poll(() => slides(launched)).toEqual({ '2': VERSE_2, window: VERSE_2 })

    // 42, 44: two identical candidates cannot be safely matched.
    launched.displays([laptop, projector, side, { ...tv, id: '7' }, { ...tv, id: '8' }])
    await expect(card(control, 'Lobby')).toContainText('Display unplugged')
    await control.getByRole('button', { name: 'Reconnect' }).click()
    await expect(control.getByRole('alert')).toContainText("Still can't find Lobby's display.")
    expect(outputWindows(launched)).toHaveLength(2)

    // 41: the same display returns within 2 s with the current content; the banner closes and a toast says so.
    launched.displays([laptop, projector, side, tv])
    await expect.poll(() => slides(launched), { timeout: 2000 }).toEqual({ '2': VERSE_2, '3': VERSE_2, window: VERSE_2 })
    await expect(control.getByText('Lobby is back.')).toBeVisible()
    await expect(control.getByRole('alert')).toHaveCount(0)

    // 43: Pick another display rebinds the screen and opens its output there at once.
    launched.displays([laptop, projector, side])
    await expect(card(control, 'Lobby')).toContainText('Display unplugged')
    await control.getByRole('button', { name: 'Pick another display' }).click()
    const picker = control.getByRole('dialog', { name: 'Pick a display' })
    await expect(picker.getByRole('button', { name: /Projector/ })).toBeDisabled()
    await picker.getByRole('button', { name: /Side TV/ }).click()
    await picker.getByRole('button', { name: 'Apply live' }).click()
    await expect.poll(() => slides(launched)).toEqual({ '2': VERSE_2, '4': VERSE_2, window: VERSE_2 })
    await expect(card(control, 'Lobby')).toContainText('Side TV')

    // 44, 47: when the control window ends up on Main's display (the OS moved it), Main goes lost; the window screen never does.
    launched.displays([laptop, projector, side], projector.id)
    await expect.poll(() => slides(launched)).toEqual({ '4': VERSE_2, window: VERSE_2 })
    await expect(card(control, 'Main')).toContainText('Display unplugged')
    launched.displays([laptop])
    await expect(control.getByRole('alert')).toContainText('2 screens lost.')
    await expect(card(control, 'Booth')).not.toContainText('Display unplugged')
    expect(await slides(launched)).toEqual({ window: VERSE_2 })
  })
})

test('without SCREEN_BUDDY_E2E=1 the fake displays and the output hook are ignored (124)', async () => {
  launched = await launch({ SCREEN_BUDDY_E2E: '' })
  const { app, control } = launched

  await control.getByRole('button', { name: 'Add screen' }).click()
  await expect(control.getByRole('dialog', { name: 'Add screen' }).getByRole('button', { name: /Projector|Lobby TV/ })).toHaveCount(0)
  expect(await app.evaluate(() => 'screenBuddyE2E' in globalThis)).toBe(false)
})
