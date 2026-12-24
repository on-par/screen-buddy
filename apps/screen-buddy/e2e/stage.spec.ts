import { expect, test } from '@playwright/test'
import { addScreen, addSong, launch, type Launched } from './app'

let launched: Launched
test.afterEach(async () => {
  await launched.close()
})

/** The text of the private parts each output drew, by display. */
async function stageParts(): Promise<Record<string, string>> {
  const outputs = await launched.outputs()
  return Object.fromEntries(outputs.map((o) => [String(o.displayId), JSON.stringify(o.frame?.stage ?? null)]))
}

test('a Stage screen changes view and takes a private message while live, and the audience output does not (issue 17)', async () => {
  test.slow() // Several animated previews without a GPU take most of the usual minute.
  launched = await launch()
  const { control } = launched
  const button = (name: string) => control.getByRole('button', { name, exact: true })
  await addScreen(control, 'Main', 'Projector')
  await expect(button('Stage message')).toHaveCount(0)
  await addScreen(control, 'Band', 'Lobby TV')
  await addSong(control, 'First Song', 'Line one\n\nLine two')
  await addSong(control, 'Second Song', 'Another line')
  await control.getByRole('tab', { name: /First Song/ }).click()

  await button('Band settings').click()
  await button('Stage').click()
  await button('Go Live').click()
  await control.keyboard.press('Space')
  await expect.poll(async () => (await stageParts())['3']).toContain('"nextItem":"Second Song"')

  await button('Band settings').click()
  await expect(button('Worship')).toHaveAttribute('aria-pressed', 'true')
  await button('Sermon').click()
  await expect(button('Sermon')).toHaveAttribute('aria-pressed', 'true')
  await control.getByLabel('Next slide').click()
  await expect(control.getByLabel('Next slide')).not.toBeChecked()
  await control.keyboard.press('Escape')
  await expect.poll(async () => (await stageParts())['3']).toBe('{"next":null}')

  await button('Stage message').click()
  await control.getByLabel('Message', { exact: true }).fill('Five minutes left')
  await button('Send').click()
  await expect.poll(async () => (await stageParts())['3']).toContain('Five minutes left')
  expect((await stageParts())['2']).toBe('null')
  await button('Message on stage').click()
  await button('Dismiss').click()
  await expect.poll(async () => (await stageParts())['3']).toBe('{"next":null}')
})
