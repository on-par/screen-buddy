import { expect, test } from '@playwright/test'
import { addScreen, launch } from './app'

test('a bottom banner leaves the lower third readable above it', async () => {
  const launched = await launch()
  const { control } = launched
  try {
    // Previews draw through WebGL2; a GPU-less runner has none, so the card stays blank there.
    const webgl2 = (await control.evaluate('Boolean(document.createElement("canvas").getContext("webgl2"))')) === true
    test.skip(!webgl2, 'No WebGL2 on this machine: previews cannot draw.')
    await addScreen(control, 'Main', 'Projector')
    const graphic = control.getByRole('article', { name: 'Main screen' }).locator('canvas')
    const hasText = (x: number, y: number) => graphic.evaluate((canvas: { width: number; height: number; getContext(type: string): { getImageData(x: number, y: number, w: number, h: number): { data: Uint8ClampedArray } } | null }, [left, top]: [number, number]) => {
      const { width, height } = canvas
      const image = canvas.getContext('2d')?.getImageData(left * width, top * height, width * 0.3, height * 0.1)
      return image?.data.some((red, i, pixels) => i % 4 === 0 && red > 235 && (pixels[i + 1] ?? 0) > 235)
    }, [x, y] as [number, number])
    await control.getByRole('button', { name: 'Edit lower third' }).click()
    const title = control.getByRole('dialog', { name: 'Lower third' })
    await title.getByRole('textbox', { name: 'Title', exact: true }).fill('Jordan Lee')
    await title.getByRole('textbox', { name: 'Subtitle' }).fill('Guest speaker')
    await title.getByRole('button', { name: 'Show', exact: true }).click()
    await expect.poll(() => hasText(0.05, 0.76)).toBe(true)

    await control.getByRole('button', { name: 'Edit overlay' }).click()
    const overlay = control.getByRole('dialog', { name: 'Overlay' })
    await overlay.getByRole('radio', { name: 'Message' }).click()
    await overlay.getByRole('textbox', { name: 'Message' }).fill('Welcome!')
    await overlay.getByRole('combobox', { name: 'Placement' }).selectOption('banner')
    await overlay.getByRole('button', { name: 'Show', exact: true }).click()
    await expect.poll(() => hasText(0.35, 0.85)).toBe(true)
    await expect.poll(() => hasText(0.05, 0.63)).toBe(true)
  } finally {
    await launched.close()
  }
})
