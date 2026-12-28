// The packaged app: what only breaks once the files are inside Screen Buddy.app. Run it with `scripts/verify package`, or
// `scripts/verify smoke` for the app already in dist/. The test seam is off when packaged, so windows show for a few
// seconds and the displays are the real ones: a screen here is always a window, never a display.
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { _electron as electron, expect, test, type ElectronApplication, type Page } from '@playwright/test'
import { pdf } from '../src/main/notes.fixture'
import { controlWindow } from './app'
import manifest from '../package.json' with { type: 'json' }

const contents = resolve(import.meta.dirname, '../dist/mac-arm64/Screen Buddy.app/Contents')
const resources = join(contents, 'Resources')
const files = mkdtempSync(join(tmpdir(), 'screen-buddy-packaged-files-'))
const file = (name: string, bytes: Uint8Array) => {
  writeFileSync(join(files, name), bytes)
  return join(files, name)
}

let app: ElectronApplication
let control: Page
let userData: string

test.beforeEach(async () => {
  // Always a data folder of its own: without one the app would open this Mac's real service.
  userData = mkdtempSync(join(tmpdir(), 'screen-buddy-packaged-'))
  app = await electron.launch({
    executablePath: join(contents, 'MacOS/Screen Buddy'),
    args: [`--user-data-dir=${userData}`],
    // The one thing the packaged app reads from here: a test run never looks for updates (ADR-014).
    env: { ...process.env, SCREEN_BUDDY_E2E: '1' },
  })
  control = await controlWindow(app)
  await control.getByRole('heading', { name: 'Layers' }).waitFor()
})

test.afterEach(async () => {
  await Promise.all([app.waitForEvent('close'), app.evaluate(({ app: electronApp }) => {
    setTimeout(() => electronApp.exit(0), 10)
  })])
  // Every warn line goes to this file, a file missing from the package included.
  const log = join(userData, 'logs/screen-buddy.log')
  expect(existsSync(log) ? readFileSync(log, 'utf8') : '').toBe('')
  rmSync(userData, { recursive: true, force: true })
})
test.afterAll(() => rmSync(files, { recursive: true, force: true }))

const pickNext = (path: string) => app.evaluate(({ dialog }, picked) => {
  dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [picked] })
}, path)

const choosePdf = async (path: string, as: RegExp) => {
  await pickNext(path)
  await control.keyboard.press('Meta+Shift+KeyI')
  await control.getByRole('button', { name: 'Choose file…' }).click()
  await control.getByRole('button', { name: as }).click()
}

test('the first launch shows the sample service, at this version, with every file the app opens in place', async () => {
  await expect(control.getByRole('tablist', { name: 'Service items' }).getByRole('tab')).toHaveCount(4)
  expect(await app.evaluate(({ app: electronApp }) => ({
    packaged: electronApp.isPackaged, version: electronApp.getVersion(), userData: electronApp.getPath('userData'),
  }))).toMatchObject({ packaged: true, version: manifest.version, userData: expect.stringContaining('screen-buddy-packaged-') })

  const notices = await app.evaluate(async ({ Menu, shell }) => {
    let opened = ''
    shell.openPath = async (path) => {
      opened = path
      return ''
    }
    Menu.getApplicationMenu()?.items.find((item) => item.role === 'help')?.submenu?.items.find((item) => item.label === 'Acknowledgements')?.click()
    await new Promise((done) => { setTimeout(done, 50) })
    return opened
  })
  expect(notices).toBe(join(resources, 'THIRD_PARTY_NOTICES.txt'))
  // The notices say that Electron's own are next to them.
  for (const name of ['THIRD_PARTY_NOTICES.txt', 'LICENSE.electron.txt', 'LICENSES.chromium.html', 'app-update.yml']) {
    expect(existsSync(join(resources, name)), name).toBe(true)
  }
  expect(readdirSync(resources)).not.toContain('default_app.asar')
  // Vite bundles all but electron-updater into out/. A new dependency that ships twice shows up here: exclude it in package.json.
  expect(statSync(join(resources, 'app.asar')).size).toBeLessThan(25_000_000)
})

test('the Bible, the dictionaries and the fonts load', async () => {
  await control.getByRole('button', { name: 'Add item' }).click()
  await control.getByRole('button', { name: 'Scripture', exact: true }).click()
  const box = control.getByRole('dialog', { name: 'Add scripture' })
  await box.getByLabel('Reference').fill('john 3:16')
  await control.keyboard.press('Enter')
  await expect(box.getByRole('img').first()).toHaveAccessibleName(/^For God so loved the world/)
  await control.keyboard.press('Escape')
  await expect(box).toBeHidden()

  await control.getByRole('button', { name: 'Build', exact: true }).click()
  await control.getByRole('tab', { name: '+ New song' }).click()
  await control.getByLabel('Lyrics').fill('How swet the sound')
  await expect.poll(() => control.evaluate<string[]>(`[...(CSS.highlights.get('spelling') ?? [])].map(String)`)).toEqual(['swet'])

  expect(await control.evaluate(`document.fonts.ready.then((fonts) => [...fonts].filter((font) => font.status === 'error').length)`)).toBe(0)
  expect(await control.evaluate(`[...document.fonts].some((font) => font.status === 'loaded')`)).toBe(true)
})

test('a PDF opens as finished slides and as notes', async () => {
  await choosePdf(file('Grace.pdf', pdf([['Title page'], ['Grace goes first']])), /^As finished slides/)
  const slides = control.getByRole('dialog', { name: 'Review slides' })
  await slides.getByRole('button', { name: 'Add 2 slides to service' }).click()
  await expect(slides).toBeHidden()
  await expect(control.getByRole('status').filter({ hasText: 'Added Grace · 2 slides' })).toBeVisible()

  await choosePdf(file('Notes.pdf', pdf([['Grace is not earned.']])), /^As notes/)
  await expect(control.getByRole('dialog', { name: 'Review notes' }).getByText('Grace is not earned.').first()).toBeVisible()
})

test('a window screen goes live and draws', async () => {
  await control.getByRole('button', { name: 'Use a window' }).click()
  await control.getByRole('button', { name: 'Go Live' }).click()
  // Live only once the compositor has drawn a frame.
  await expect(control.locator('.status-dot.live')).toBeVisible()
  expect(app.windows().filter((page) => page.url().includes('/output/'))).toHaveLength(1)
})
