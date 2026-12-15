import { expect, test } from '@playwright/test'
import { AMAZING_GRACE } from '../src/main/amazing-grace.fixture'
import { addScreen, addSong, launch, type Launched } from './app'

let launched: Launched
test.afterEach(async () => {
  await launched.app.close()
})

// A font installed on the machine running the test: macOS has Georgia, Ubuntu (CI) has DejaVu Serif.
const LOCAL_FONT = process.platform === 'darwin' ? 'Georgia' : 'DejaVu Serif'

const drawn = async (l: Launched) => (await l.outputs())[0]?.frame?.layers.find((layer) => layer.kind === 'slide')

test('lyric style: font from this Mac, color and ALL CAPS reach the live screen without moving the cue (A1 AC 1, 2, 11, 13; Q-U)', async () => {
  launched = await launch()
  const { control } = launched
  await addSong(control, 'Amazing Grace', AMAZING_GRACE)
  await addSong(control, 'Second', 'Second song line one\nSecond song line two')
  await control.getByRole('tab', { name: 'Amazing Grace' }).click()
  await addScreen(control, 'Main', 'Projector')
  await control.getByRole('button', { name: 'Go Live' }).click()
  await control.keyboard.press('Space')
  await expect.poll(async () => (await drawn(launched))?.text).toBe('Amazing grace! How sweet the sound\nThat saved a wretch like me!')

  // T opens the panel on the selected song.
  await control.keyboard.press('t')
  const panel = control.getByRole('complementary', { name: 'Lyric style' })
  await expect(panel).toBeVisible()

  // Q-U: the control window may list this Mac's fonts (local-fonts granted to it only).
  await panel.getByRole('button', { name: /^Font, / }).click()
  const fonts = control.getByRole('dialog', { name: 'Fonts' })
  // The first listing of a Mac's fonts can take a while on a fresh machine. The dialog must be open first, or the
  // "not loading" check below would pass on a dialog that is not there.
  await expect(fonts).toBeVisible()
  await expect(fonts).not.toContainText('Finding fonts on this Mac', { timeout: 30_000 })
  await expect(fonts).not.toContainText("Couldn't list this Mac's fonts")
  await expect(fonts.getByRole('button', { name: LOCAL_FONT, exact: true })).toBeVisible()
  await fonts.getByRole('button', { name: LOCAL_FONT, exact: true }).click()
  await panel.getByRole('button', { name: 'Color #FFE27A' }).click()

  await expect.poll(async () => drawn(launched)).toMatchObject({ font: LOCAL_FONT, color: '#FFE27A' })
  await expect(control.getByRole('tab', { name: /Amazing Grace/ })).toContainText('Own style')
  await expect(control.getByRole('tab', { name: /Second/ })).not.toContainText('Own style')

  // 13: ALL CAPS is display only.
  await panel.getByRole('button', { name: 'Shadow and outline' }).click()
  await panel.getByRole('switch', { name: 'ALL CAPS' }).click()
  const CAPS = 'AMAZING GRACE! HOW SWEET THE SOUND\nTHAT SAVED A WRETCH LIKE ME!'
  await expect.poll(async () => (await drawn(launched))?.text).toBe(CAPS)
  await expect(control.getByRole('button', { name: /^Cue 01 / }).getByRole('img')).toHaveAttribute('aria-label', 'Amazing grace! How sweet the sound\nThat saved a wretch like me!')

  // 11: typing in a panel field never moves the cue.
  await panel.getByLabel('Hex color').fill('FFFBE8')
  await control.keyboard.press('Space')
  await expect.poll(async () => drawn(launched)).toMatchObject({ color: '#FFFBE8' })
  expect((await drawn(launched))?.text).toBe(CAPS)

  // Esc closes the panel and keeps the screens.
  await panel.getByRole('button', { name: 'Shadow and outline' }).focus()
  await control.keyboard.press('Escape')
  await expect(panel).toHaveCount(0)
  expect((await drawn(launched))?.text).toBe(CAPS)
})
