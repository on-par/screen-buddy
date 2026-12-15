// Launch helpers for the e2e tests: the real app, with fake displays from a JSON file (test seam, spec 1.1 Q-F).
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { _electron as electron, type ElectronApplication, type Page } from '@playwright/test'
import { savedText } from '../src/main/saved'
import { emptyService } from '../src/main/songs'

export interface FakeDisplay {
  id: string
  label: string
  bounds: { x: number; y: number; width: number; height: number }
}

export const laptop: FakeDisplay = { id: '1', label: 'Built-in Retina Display', bounds: { x: 0, y: 0, width: 1512, height: 982 } }
export const projector: FakeDisplay = { id: '2', label: 'Projector', bounds: { x: 1512, y: 0, width: 1920, height: 1080 } }
export const tv: FakeDisplay = { id: '3', label: 'Lobby TV', bounds: { x: 3432, y: 0, width: 1920, height: 1080 } }
export const side: FakeDisplay = { id: '4', label: 'Side TV', bounds: { x: 5352, y: 0, width: 1920, height: 1080 } }

export interface Output {
  screenId: string
  displayId: string | null
  frame: { layers: { kind: string; text?: string; media?: string; font?: string; color?: string; opacity: number }[] } | null
}

export interface Launched {
  app: ElectronApplication
  /** The app's data folder for this run (its saved service); pass it to the next launch to relaunch the same app. */
  userData: string
  control: Page
  /** Rewrites the fake displays file: a plug or unplug, as the OS would report it. */
  displays(list: FakeDisplay[], operatorId?: string): void
  /** What each output drew, read through the output hook. */
  outputs(): Promise<Output[]>
}

/** The hidden audio window may open first, and a window's URL is set only once its page loads: look until the control page is there. */
async function controlWindow(app: ElectronApplication): Promise<Page> {
  for (let tries = 0; tries < 300; tries++) {
    const control = app.windows().find((page) => page.url().includes('/control/'))
    if (control) return control
    await new Promise((done) => setTimeout(done, 100))
  }
  throw new Error('The control window did not open.')
}

function emptyProfile(): string {
  const dir = mkdtempSync(join(tmpdir(), 'screen-buddy-data-'))
  writeFileSync(join(dir, 'service.json'), savedText({ service: emptyService(), appStyle: {} }))
  return dir
}

/** Default to a saved empty service. Pass a fresh folder to exercise first launch. */
export async function launch(
  env: Record<string, string> = { SCREEN_BUDDY_E2E: '1' },
  initial = [laptop, projector, tv],
  userData = emptyProfile(),
): Promise<Launched> {
  const file = join(mkdtempSync(join(tmpdir(), 'screen-buddy-e2e-')), 'displays.json')
  const displays = (list: FakeDisplay[], operatorId = laptop.id) => writeFileSync(file, JSON.stringify({ displays: list, operatorId }))
  displays(initial)
  const app = await electron.launch({
    args: [`--user-data-dir=${userData}`, resolve(import.meta.dirname, '..')],
    // Headless unless E2E_HEADED=1: windows open and draw but never show or take focus. CI runs headed.
    env: { ...process.env, SCREEN_BUDDY_FAKE_DISPLAYS: file, SCREEN_BUDDY_HEADLESS: process.env['E2E_HEADED'] === '1' ? '0' : '1', ...env },
  })
  const control = await controlWindow(app)
  // Playwright's app.close() requests an ordinary quit, including in tests that finish live.
  await app.evaluate(({ dialog }) => {
    const original = dialog.showMessageBox.bind(dialog)
    dialog.showMessageBox = async (parent, options?: Electron.MessageBoxOptions) => {
      if (options?.buttons?.includes('Quit')) return { response: options.buttons.indexOf('Quit'), checkboxChecked: false }
      if ('message' in parent) return original(parent)
      if (!options) throw new Error('Missing dialog options')
      return original(parent, options)
    }
  })
  await control.getByRole('heading', { name: 'Layers' }).waitFor()
  return {
    app,
    userData,
    control,
    displays,
    outputs: () =>
      app.evaluate(() => {
        // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- the test hook main sets up under SCREEN_BUDDY_E2E=1
        const hook = (globalThis as { screenBuddyE2E?: { outputs(): Output[] } }).screenBuddyE2E
        return hook ? hook.outputs() : []
      }),
  }
}

/** Adds a screen through the Add screen popover. */
export async function addScreen(control: Page, name: string, row: string): Promise<void> {
  await control.getByRole('button', { name: /Add screen/ }).first().click()
  const dialog = control.getByRole('dialog', { name: 'Add screen' })
  await dialog.getByLabel('Name').fill(name)
  await dialog.getByRole('button', { name: new RegExp(row) }).click()
}

/** Pastes a song in Build, adds it to the service, and goes back to Show. */
export async function addSong(control: Page, title: string, lyrics: string): Promise<void> {
  await control.getByRole('button', { name: 'Build', exact: true }).click()
  const strip = control.getByRole('tablist', { name: 'Service', exact: true })
  await strip.getByRole('tab', { name: '+ New song' }).click()
  await control.getByLabel('Song title').fill(title)
  await control.getByLabel('Lyrics').fill(lyrics)
  await control.getByRole('button', { name: 'Add to service' }).click()
  await strip.getByRole('tab', { name: title, selected: true }).waitFor()
  await control.getByRole('button', { name: 'Show', exact: true }).click()
}

/** Slide text each output drew, by display ("window" for a window screen); a cleared slide reads "-". */
export async function slides(launched: Launched): Promise<Record<string, string>> {
  const outputs = await launched.outputs()
  return Object.fromEntries(
    outputs.map((o) => [o.displayId ?? 'window', o.frame?.layers.find((l) => l.kind === 'slide')?.text ?? '-']),
  )
}
