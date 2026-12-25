import { expect, test } from '@playwright/test'
import { addScreen, addSong, launch, type Launched, type Output } from './app'

let launched: Launched
test.afterEach(async () => {
  await launched.close()
})

test('the livestream shows small words over green, and stops without touching the room (issue 25)', async () => {
  test.slow() // Several animated previews without a GPU take most of the usual minute.
  launched = await launch()
  const { control } = launched
  const button = (name: string) => control.getByRole('button', { name, exact: true })
  const frame = async (displayId: string): Promise<Output['frame'] | undefined> =>
    (await launched.outputs()).find((o) => o.displayId === displayId)?.frame
  const kinds = async (displayId: string) => (await frame(displayId))?.layers.map((l) => l.kind)
  await addScreen(control, 'Main', 'Projector')
  await addScreen(control, 'Online', 'Lobby TV')
  await addSong(control, 'First Song', 'Line one\nLine two\n\nLine three')

  await button('Online settings').click()
  await button('Stream').click()
  await button('Go Live').click()
  await control.keyboard.press('Space')
  await expect.poll(() => kinds('3')).toEqual(['slide'])
  await expect.poll(() => kinds('2')).toEqual(['background', 'slide'])
  expect((await frame('3'))?.key).toBe('#00FF00')
  expect((await frame('2'))?.key).toBeUndefined()

  // What the window really shows: green above the words, and white words in the bottom third.
  const page = launched.app.windows().find((w) => w.url().includes('display=3'))
  if (!page) throw new Error('The stream window did not open.')
  const png = (await page.screenshot()).toString('base64')
  const pixels = await launched.app.evaluate(({ nativeImage }, data) => {
    const image = nativeImage.createFromDataURL('data:image/png;base64,' + data)
    const { width, height } = image.getSize()
    const bgra = image.toBitmap()
    const share = (top: number, bottom: number, match: (r: number, g: number, b: number) => boolean) => {
      let matched = 0
      let all = 0
      for (let i = Math.round(height * top) * width * 4; i < Math.round(height * bottom) * width * 4; i += 4) {
        all++
        if (match(bgra[i + 2] ?? 0, bgra[i + 1] ?? 0, bgra[i] ?? 0)) matched++
      }
      return matched / all
    }
    return {
      greenAbove: share(0, 0.6, (r, g, b) => r < 8 && g > 247 && b < 8),
      whiteBelow: share(0.62, 0.95, (r, g, b) => r > 200 && g > 200 && b > 200),
    }
  }, png)
  expect(pixels.greenAbove).toBe(1)
  expect(pixels.whiteBelow).toBeGreaterThan(0.005)

  await button('Online settings').click()
  await button('Black').click()
  await expect(control.getByText('Change what Online shows while live?')).toBeVisible()
  await button('Apply live').click()
  await expect.poll(async () => (await frame('3'))?.key).toBe('#000000')

  await button('Screens').click()
  await button('Stop Online').click()
  await expect.poll(async () => (await launched.outputs()).map((o) => o.displayId)).toEqual(['2'])
  await control.keyboard.press('Space')
  await expect.poll(async () => (await frame('2'))?.layers.at(-1)?.text).toBe('Line three')
  await button('Start Online').click()
  await expect.poll(async () => (await frame('3'))?.layers.at(-1)?.text).toBe('Line three')
})
