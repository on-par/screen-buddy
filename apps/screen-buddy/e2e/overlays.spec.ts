import { expect, test } from '@playwright/test'
import { addScreen, launch, type Launched } from './app'

let launched: Launched
test.afterEach(async () => {
  await launched.close()
})

/** What each output drew on a layer, by display. */
async function drawn(kind: string): Promise<Record<string, string>> {
  const outputs = await launched.outputs()
  return Object.fromEntries(outputs.map(o => [o.displayId ?? 'window', o.frame?.layers.find(l => l.kind === kind)?.text ?? '-']))
}

test('countdown Start, lower third with F3, and a message reach the screens that carry them (13.7, AC 17, 37)', async () => {
  launched = await launch()
  const { control } = launched
  const button = (name: string) => control.getByRole('button', { name, exact: true })
  await addScreen(control, 'Main', 'Projector')
  await addScreen(control, 'Stage', 'Lobby TV')
  await control.getByRole('button', { name: 'Stage settings' }).click()
  await button('Stage').click()
  await control.keyboard.press('Escape')

  await button('Add item').click()
  await button('Countdown').click()
  await control.getByLabel('Item title').fill('Service starts')
  await button('Add to service').click()
  await button('Go Live').click()
  await button('Start').click()
  await expect.poll(async () => Object.values(await drawn('overlay')).every(t => /^[45]:\d\d$/.test(t))).toBe(true)
  expect(Object.keys(await drawn('overlay')).toSorted()).toEqual(['2', '3'])

  await button('Edit Lower third').click()
  const editor = control.getByRole('dialog', { name: 'Lower third' })
  await editor.getByLabel('Title', { exact: true }).fill('Pastor Ana Lee')
  await editor.getByLabel('Subtitle').fill('Lead pastor')
  await editor.getByRole('button', { name: 'Show' }).click()
  await expect.poll(() => drawn('lowerThird')).toEqual({ '2': 'Pastor Ana Lee\nLead pastor', '3': '-' })
  await control.keyboard.press('F3')
  await expect.poll(() => drawn('lowerThird')).toEqual({ '2': '-', '3': '-' })

  await button('Edit Overlay').click()
  const overlay = control.getByRole('dialog', { name: 'Overlay' })
  await overlay.getByRole('radio', { name: 'Message' }).click()
  await overlay.getByLabel('Message').fill('Welcome! Grab a coffee')
  await overlay.getByRole('button', { name: 'Show' }).click()
  await expect.poll(() => drawn('overlay')).toEqual({ '2': 'Welcome! Grab a coffee', '3': 'Welcome! Grab a coffee' })
  await control.keyboard.press('F4')
  await expect.poll(() => drawn('overlay')).toEqual({ '2': '-', '3': '-' })
})

test('a saved lower third is prepared off screen, shown with one click, and hides itself (#19)', async () => {
  launched = await launch()
  const { control } = launched
  const button = (name: string) => control.getByRole('button', { name, exact: true })
  const editor = control.getByRole('dialog', { name: 'Lower third' })
  await addScreen(control, 'Main', 'Projector')
  await button('Go Live').click()

  await button('Edit Lower third').click()
  await editor.getByLabel('Title', { exact: true }).fill('Pastor Ana Lee')
  await editor.getByRole('button', { name: 'Show', exact: true }).click()
  await expect.poll(() => drawn('lowerThird')).toEqual({ '2': 'Pastor Ana Lee' })

  await button('Edit Lower third').click()
  await editor.getByLabel('Title', { exact: true }).fill('Jordan Kim')
  await editor.getByLabel('Subtitle').fill('Guest speaker')
  await editor.getByLabel('Hide after (seconds)').fill('3')
  await editor.getByRole('button', { name: 'Save for later' }).click()
  await expect(editor.getByRole('button', { name: 'Show Jordan Kim' })).toBeVisible()
  await expect(editor.getByLabel('Title', { exact: true })).toHaveValue('')
  expect(await drawn('lowerThird')).toEqual({ '2': 'Pastor Ana Lee' })

  await editor.getByRole('button', { name: 'Edit Jordan Kim' }).click()
  await editor.getByLabel('Subtitle').fill('Guest pastor')
  await editor.getByLabel('Subtitle').press('Enter')
  await expect(editor.getByRole('button', { name: 'Show Jordan Kim' })).toContainText('Guest pastor')
  expect(await drawn('lowerThird')).toEqual({ '2': 'Pastor Ana Lee' })

  await editor.getByRole('button', { name: 'Show Jordan Kim' }).click()
  await expect(editor).toBeHidden()
  await expect.poll(() => drawn('lowerThird')).toEqual({ '2': 'Jordan Kim\nGuest pastor' })
  await expect.poll(() => drawn('lowerThird'), { timeout: 8_000 }).toEqual({ '2': '-' })
})
