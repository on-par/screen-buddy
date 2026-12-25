import { expect, test } from '@playwright/test'
import { addScreen, addSong, launch, slides, type Launched } from './app'

let launched: Launched
const two = (n: number) => String(n).padStart(2, '0')
test.afterEach(async () => {
  await launched.close()
})

test('issue 21: schedule an action, rehearse it, let it run, skip the next one and stop with one switch', async () => {
  test.slow() // It waits for the real clock.
  launched = await launch()
  const { control } = launched
  const button = (name: string | RegExp) => control.getByRole('button', { name, exact: true })
  await addScreen(control, 'Main', 'Projector')
  await addSong(control, 'Announcements', 'Coffee after church')
  await addSong(control, 'Welcome', 'Good morning')
  await button('Go Live').click()

  await button('Schedule').click()
  const editor = control.getByRole('dialog', { name: 'Edit schedule' })
  const save = editor.getByRole('button', { name: 'Save', exact: true })
  const list = editor.getByRole('navigation', { name: 'Scheduled actions' })
  await save.click()
  await expect(editor.getByRole('alert')).toHaveText('Choose a time and a date.')
  await editor.getByLabel('Which').selectOption('Welcome')
  await editor.getByLabel('At', { exact: true }).fill('08:30')
  await editor.getByRole('button', { name: 'Wednesday' }).click()
  await save.click()
  await expect(list.getByRole('button', { name: /^Show Welcome.*Sun, Wed at 8:30/ })).toBeVisible()

  await list.getByRole('button', { name: /^Show Welcome/ }).click()
  await editor.getByRole('button', { name: /^Skip Show Welcome/ }).click()
  await expect(editor).toContainText(/Skipped: .* · then /)
  await editor.getByRole('button', { name: /^Put back Show Welcome/ }).click()
  await expect(editor.getByRole('button', { name: /^Skip Show Welcome/ })).toBeVisible()

  await editor.getByRole('button', { name: 'Rehearse' }).click()
  const rehearsal = editor.getByRole('region', { name: 'Rehearsal' })
  await expect(rehearsal.getByRole('listitem').first()).toContainText('Show ')
  await expect(rehearsal.getByRole('img', { name: /^Screens at/ })).toBeVisible()
  expect((await slides(launched))['2']).not.toBe('Coffee after church')

  // The one that really runs comes last, so a slow machine still has time to turn Auto on.
  await editor.getByRole('button', { name: '+ New action' }).click()
  await editor.getByLabel('Which').selectOption('Announcements')
  const at = new Date(Date.now() + 90_000)
  await editor.getByLabel('At', { exact: true }).fill(`${two(at.getHours())}:${two(at.getMinutes())}`)
  await editor.getByLabel('Repeat').selectOption('Once')
  await editor.getByLabel('On', { exact: true }).fill(`${at.getFullYear()}-${two(at.getMonth() + 1)}-${two(at.getDate())}`)
  await save.click()
  await expect(list.getByRole('button', { name: /^Show Announcements/ })).toBeVisible()
  await editor.getByRole('button', { name: 'Done' }).click()

  const strip = control.getByRole('region', { name: 'Schedule' })
  await expect(strip).toContainText('Auto is off')
  await strip.getByRole('button', { name: 'Auto off' }).click()
  await expect.poll(async () => (await slides(launched))['2'], { timeout: 120_000 }).toBe('Coffee after church')
  await strip.getByRole('button', { name: 'Auto on' }).click()
  await expect(strip.getByRole('button', { name: 'Auto off' })).toBeVisible()

  await strip.getByRole('button', { name: 'Schedule' }).click()
  await editor.getByText('History').click()
  await expect(editor.getByRole('listitem').filter({ hasText: 'Show Announcements' })).toContainText('Done')
})
