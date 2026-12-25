import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, test, type Locator, type Page } from '@playwright/test'
import { SHORTCUTS } from '../src/shared/shortcuts'
import { addScreen, launch, type Launched } from './app'

let launched: Launched
test.afterEach(async () => {
  await launched.close()
})

const fresh = () => launch(undefined, undefined, mkdtempSync(join(tmpdir(), 'screen-buddy-fresh-')))
const list = (control: Page) => control.locator('dialog.shortcuts')
const helpButton = (control: Page) => control.locator('.help-button')
const slideLayer = (control: Page) => control.getByLabel('Slide layer', { exact: true })
const current = (control: Page) => control.getByRole('button', { name: /^Cue / }).and(control.locator('[aria-current=true]'))

test('? and the help button open the shortcut list; Esc closes it, gives focus back and leaves the show alone', async () => {
  launched = await fresh()
  const { control } = launched
  await expect(slideLayer(control)).toHaveAttribute('data-state', 'filled')

  await control.keyboard.press('?')
  await expect(list(control)).toBeVisible()
  await expect(list(control)).toHaveAccessibleName(/./)
  await expect(list(control).locator('[data-shortcut]')).toHaveCount(SHORTCUTS.reduce((sum, group) => sum + group.items.length, 0))
  // Show keys do nothing behind it.
  const before = await current(control).getAttribute('aria-label')
  await control.keyboard.press('ArrowRight')
  await control.keyboard.press('Escape')
  await expect(list(control)).toBeHidden()
  await expect(slideLayer(control)).toHaveAttribute('data-state', 'filled')
  await expect(current(control)).toHaveAttribute('aria-label', String(before))

  // The same key closes it again.
  await control.keyboard.press('?')
  await expect(list(control)).toBeVisible()
  await control.keyboard.press('?')
  await expect(list(control)).toBeHidden()

  await helpButton(control).focus()
  await control.keyboard.press('Enter')
  await expect(list(control)).toBeVisible()
  await expect(list(control).getByRole('button')).toBeFocused()
  await control.keyboard.press('Escape')
  await expect(helpButton(control)).toBeFocused()

  // A click outside the list closes it too.
  await helpButton(control).click()
  await expect(list(control)).toBeVisible()
  await control.mouse.click(5, 5)
  await expect(list(control)).toBeHidden()
})

test('Enter after End show never starts the show again', async () => {
  launched = await fresh()
  const { control } = launched
  const goLive = control.getByRole('button', { name: 'Go Live' })
  await addScreen(control, 'Main', 'Projector')
  await goLive.click()
  await control.getByRole('button', { name: 'LIVE', exact: true }).click()
  await control.getByRole('dialog', { name: 'End show' }).getByRole('button', { name: 'End show' }).click()
  await expect(goLive).toBeVisible()
  await expect(goLive).not.toBeFocused()
  await control.keyboard.press('Enter')
  await expect(goLive).toBeVisible()
  await expect(launched.outputs()).resolves.toEqual([])
})

test('? opens the list after a slider is moved', async () => {
  launched = await fresh()
  const { control } = launched
  await control.getByRole('button', { name: /opacity/i }).first().click()
  await control.getByRole('slider').first().focus()
  await control.keyboard.press('?')
  await expect(list(control)).toBeVisible()
})

test('a question mark typed into a field is only typing', async () => {
  launched = await fresh()
  const { control } = launched
  await control.getByRole('button', { name: 'Build', exact: true }).click()
  await control.getByRole('tab', { name: '+ New song' }).click()
  for (const field of [control.getByLabel('Song title'), control.getByLabel('Lyrics')]) {
    await field.focus()
    await control.keyboard.type('Who?')
    await expect(field).toHaveValue('Who?')
    await expect(list(control)).toBeHidden()
  }
})

test('the listed service and panel keys do what the list says', async () => {
  launched = await fresh()
  const { control } = launched
  const styles = control.getByRole('complementary', { name: 'Lyric style' })
  await control.keyboard.press('t')
  await expect(styles).toBeVisible()
  // Esc from inside a field closes the panel, not the screens.
  await styles.getByRole('combobox').or(styles.locator('input')).first().focus()
  await control.keyboard.press('Escape')
  await expect(styles).toHaveCount(0)
  await expect(slideLayer(control)).toHaveAttribute('data-state', 'filled')

  await control.keyboard.press('Escape')
  await expect(slideLayer(control)).toHaveAttribute('data-state', 'cleared')
  await control.keyboard.press('Meta+z')
  await expect(slideLayer(control)).toHaveAttribute('data-state', 'filled')
  await control.keyboard.press('Shift+Meta+z')
  await expect(slideLayer(control)).toHaveAttribute('data-state', 'cleared')
  await control.keyboard.press('F2')
  await expect(slideLayer(control)).toHaveAttribute('data-state', 'filled')

  await control.keyboard.press('Shift+Meta+i')
  await expect(control.getByRole('dialog', { name: 'Import notes' })).toBeVisible()
  await control.keyboard.press('Escape')
  const settings = control.getByRole('dialog', { name: 'Settings' })
  await control.keyboard.press('Meta+,')
  await expect(settings.getByRole('region', { name: 'Logo' })).toBeVisible()
  await expect(settings.getByRole('region', { name: 'Sound output' })).toBeVisible()
  await control.keyboard.press('Escape')
  await expect(settings).toHaveCount(0)
  await control.keyboard.press('Shift+Meta+m')
  await expect(control.getByRole('searchbox', { name: 'Find media' }).or(control.getByRole('button', { name: 'Add media…' })).first()).toBeVisible()
  // The cleared layers are unsaved work, so a new service asks first.
  await control.keyboard.press('Meta+n')
  await control.getByRole('dialog').getByRole('button').last().click()
  await expect(control.getByRole('tablist', { name: 'Service items' }).getByRole('tab')).toHaveCount(0)
})

test('F2 pressed the moment the slide is cleared brings it back', async () => {
  launched = await fresh()
  const { control } = launched
  await expect(slideLayer(control)).toHaveAttribute('data-state', 'filled')
  // Pressed from inside the page, as soon as the layer is drawn cleared: faster than Playwright can.
  await control.evaluate(`{
    const layer = document.querySelector('[aria-label="Slide layer"]')
    window.states = []
    new MutationObserver(() => {
      states.push(layer.dataset.state)
      if (states.length === 1) window.dispatchEvent(new KeyboardEvent('keydown', { key: 'F2', code: 'F2' }))
    }).observe(layer, { attributes: true, attributeFilter: ['data-state'] })
  }`)
  await control.keyboard.press('Escape')
  await expect.poll(() => control.evaluate<string[]>('states')).toEqual(['cleared', 'filled'])
})

test('Space and the arrows keep moving slides after the transition is changed, and a closed panel gives focus back', async () => {
  launched = await fresh()
  const { control } = launched
  const transition = control.getByLabel('Transition')
  const before = String(await current(control).getAttribute('aria-label'))
  await transition.focus()
  await transition.selectOption('1')
  await control.keyboard.press('ArrowRight')
  await expect(transition).toHaveValue('1')
  await expect(control.getByRole('tab', { selected: true }).locator('small')).toHaveAttribute('data-kind', 'song')
  await control.keyboard.press('ArrowLeft')
  await expect(current(control)).toHaveAttribute('aria-label', before)

  const add = control.getByRole('button', { name: 'Add item' })
  await add.focus()
  await control.keyboard.press('Enter')
  const panel = control.getByRole('dialog', { name: 'Add item' })
  await panel.getByRole('button', { name: 'Text' }).click()
  await control.keyboard.press('Escape')
  await expect(panel).toHaveCount(0)
  await expect(add).toBeFocused()
})

const windowSize = (control: Page) => control.evaluate<number[]>('[innerWidth, innerHeight]')

/** How far `inner` sticks out of the window, in pixels. */
async function overflow(control: Page, inner: Locator): Promise<number> {
  const box = await inner.boundingBox()
  const [width = 0, height = 0] = await windowSize(control)
  if (!box) throw new Error('Not on screen.')
  return Math.max(-box.x, -box.y, box.x + box.width - width, box.y + box.height - height)
}

for (const [width, height] of [[1200, 800], [1440, 900]] as const) {
  test(`the whole toolbar and the shortcut list fit a ${width}x${height} window`, async () => {
    launched = await fresh()
    const { app, control } = launched
    await app.evaluate(({ BrowserWindow }, [w, h]) => {
      BrowserWindow.getAllWindows().find((win) => win.webContents.getURL().includes('/control/'))?.setContentSize(w, h)
    }, [width, height] as const)
    await expect.poll(() => windowSize(control)).toEqual([width, height])
    // Set SCREENSHOT_DIR to keep a picture of each view.
    const shoot = async (name: string) => {
      const dir = process.env['SCREENSHOT_DIR']
      if (dir) await control.screenshot({ path: join(dir, `${name}-${width}x${height}.png`) })
    }
    await control.getByRole('button', { name: 'Use a window' }).click()
    await expect(control.getByRole('group', { name: 'Screens' }).getByRole('button', { name: /settings$/ })).toHaveCount(1)
    for (const button of await control.getByRole('banner').getByRole('button').all()) expect(await overflow(control, button)).toBeLessThanOrEqual(0)
    await shoot('show-sample')
    await control.keyboard.press('b')
    await expect(control.getByRole('button', { name: 'Black' })).toHaveAttribute('aria-pressed', 'true')
    expect(await overflow(control, control.getByRole('complementary', { name: 'Layers' }))).toBeLessThanOrEqual(0)
    await shoot('hold-black')
    await control.keyboard.press('b')
    await helpButton(control).click()
    await expect(list(control)).toBeVisible()
    expect(await overflow(control, list(control))).toBeLessThanOrEqual(0)
    expect(await control.evaluate<number>("(({ scrollHeight, clientHeight }) => scrollHeight - clientHeight)(document.querySelector('dialog.shortcuts'))")).toBeLessThanOrEqual(0)
    await shoot('shortcuts')
    await control.keyboard.press('Escape')
    await control.keyboard.press('Meta+n')
    await expect(control.getByRole('tablist', { name: 'Service items' }).getByRole('tab')).toHaveCount(0)
    await shoot('empty')

    // A message on a Stage screen makes the toolbar its widest.
    await control.getByRole('group', { name: 'Screens' }).getByRole('button', { name: / settings$/ }).click()
    await control.getByRole('dialog').getByRole('button', { name: 'Stage', exact: true }).click()
    await control.getByRole('button', { name: 'Stage message' }).click()
    await control.getByLabel('Message', { exact: true }).fill('Five minutes left')
    await control.getByRole('button', { name: 'Send', exact: true }).click()
    await expect(control.getByRole('button', { name: 'Message on stage' })).toBeVisible()
    for (const button of await control.getByRole('banner').getByRole('button').all()) expect(await overflow(control, button)).toBeLessThanOrEqual(0)
    await shoot('stage-message')
  })
}
