// The Help menu: each item goes where it says. The browser, Finder and other apps are stubbed.
import { existsSync, rmSync } from 'node:fs'
import { expect, test } from '@playwright/test'
import { launch, type Launched } from './app'

let launched: Launched
test.afterEach(async () => {
  await launched.close()
})

/** Chooses a Help item; answers with what the app asked macOS to open. */
const choose = (label: string): Promise<string[]> => launched.app.evaluate(async ({ Menu, shell }, name) => {
  const opened: string[] = []
  shell.openExternal = async (url) => void opened.push(url)
  shell.showItemInFolder = (path) => void opened.push(path)
  shell.openPath = async (path) => {
    opened.push(path)
    return ''
  }
  const help = Menu.getApplicationMenu()?.items.find((item) => item.role === 'help')
  help?.submenu?.items.find((item) => item.label === name)?.click()
  await new Promise((done) => { setTimeout(done, 50) })
  return opened
}, label)

test('the Help menu opens the guide, the shortcuts, the log, the problem form and the acknowledgements', async () => {
  launched = await launch()
  const { control } = launched
  expect(await choose('User Guide')).toEqual(['https://github.com/on-par/screen-buddy#readme'])
  expect(await choose('Report a Problem')).toEqual(['https://github.com/on-par/screen-buddy/issues/new?template=bug.yml'])

  const [notices = ''] = await choose('Acknowledgements')
  expect(notices).toMatch(/THIRD_PARTY_NOTICES\.txt$/)
  expect(existsSync(notices)).toBe(true)

  await choose('Keyboard Shortcuts')
  const sheet = control.getByRole('dialog', { name: 'Keyboard shortcuts' })
  await expect(sheet).toBeVisible()
  await control.keyboard.press('Escape')
  await expect(sheet).toHaveCount(0)

  // A warning makes sure there is a log: a blocked link is one.
  await control.evaluate(`void window.open('https://example.com')`)
  let log = ''
  await expect.poll(async () => [log = ''] = await choose('Show Log File')).toHaveLength(1)
  expect(log).toMatch(/screen-buddy\.log$/)
  expect(existsSync(log)).toBe(true)
  rmSync(log)
  expect(await choose('Show Log File')).toEqual([])
  await expect(control.getByRole('status').filter({ hasText: 'There is no log file yet.' })).toBeVisible()
})
