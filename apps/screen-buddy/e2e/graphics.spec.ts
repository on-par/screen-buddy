import { expect, test } from '@playwright/test'
import { addScreen, launch } from './app'

// Screen Buddy is a macOS app. Under xvfb's software GL the still previews sometimes paint blank (the Layers
// thumbnail too, with nothing reading it), so this pixel check runs on the Mac only, like window behaviour (AGENTS.md).
test.skip(process.platform === 'linux', 'Preview pixels are not reliable under Linux software GL.')
const DRAWN = 15_000

test('a bottom banner leaves the lower third readable above it', async () => {
  const launched = await launch()
  const { control } = launched
  try {
    await addScreen(control, 'Main', 'Projector')
    const graphic = control.getByRole('article', { name: 'Main screen' }).locator('canvas')
    const tab = (name: string) => control.getByRole('navigation', { name: 'Views' }).getByRole('button', { name }).click()
    const hasText = (x: number, y: number) => graphic.evaluate((canvas: { width: number; height: number; getContext(type: string): { getImageData(x: number, y: number, w: number, h: number): { data: Uint8ClampedArray } } | null }, [left, top]: [number, number]) => {
      const { width, height } = canvas
      const pixels = canvas.getContext('2d')?.getImageData(0, 0, width, height).data
      if (!pixels) return false
      for (let row = Math.floor(top * height); row < Math.min(height, (top + 0.1) * height); row++) {
        for (let column = Math.floor(left * width); column < Math.min(width, (left + 0.3) * width); column++) {
          const i = (row * width + column) * 4
          if ((pixels[i] ?? 0) > 235 && (pixels[i + 1] ?? 0) > 235) return true
        }
      }
      return false
    }, [x, y] as [number, number])
    await control.getByRole('button', { name: 'Edit lower third' }).click()
    const title = control.getByRole('dialog', { name: 'Lower third' })
    await title.getByRole('textbox', { name: 'Title', exact: true }).fill('Jordan Lee')
    await title.getByRole('textbox', { name: 'Subtitle' }).fill('Guest speaker')
    await title.getByRole('button', { name: 'Show', exact: true }).click()
    await tab('Screens')
    await expect.poll(() => hasText(0.05, 0.76), { timeout: DRAWN }).toBe(true)
    await tab('Show')

    await control.getByRole('button', { name: 'Edit overlay' }).click()
    const overlay = control.getByRole('dialog', { name: 'Overlay' })
    await overlay.getByRole('radio', { name: 'Message' }).click()
    await overlay.getByRole('textbox', { name: 'Message' }).fill('Welcome!')
    await overlay.getByRole('combobox', { name: 'Placement' }).selectOption('banner')
    await overlay.getByRole('button', { name: 'Show', exact: true }).click()
    await tab('Screens')
    await expect.poll(() => hasText(0.35, 0.85), { timeout: DRAWN }).toBe(true)
    await expect.poll(() => hasText(0.05, 0.63), { timeout: DRAWN }).toBe(true)
  } finally {
    await launched.close()
  }
})
