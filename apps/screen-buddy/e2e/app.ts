// Launch helpers for the e2e tests: the real app, with fake displays from a JSON file (test seam, spec 1.1 Q-F).
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { _electron as electron, type ElectronApplication, type Page } from '@playwright/test'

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
  frame: { layers: { kind: string; text?: string; media?: string; font?: string; color?: string; opacity: number }[]; key?: string; stage?: { next: string[] | null; notes?: string[]; nextItem?: string; message?: string } } | null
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
  /** Ends the app at once, asking nothing and tidying nothing (test teardown; a crash, as far as the app knows). */
  close(): Promise<void>
  /** Asks the app to quit, as ⌘Q does: a clean quit, or a question first (live, unsaved work). */
  quit(): Promise<void>
  /** The control window's title. */
  title(): Promise<string | undefined>
}

/** The hidden audio window may open first, and a window's URL is set only once its page loads: look until the control page is there. */
export async function controlWindow(app: ElectronApplication): Promise<Page> {
  for (let tries = 0; tries < 300; tries++) {
    const control = app.windows().find((page) => page.url().includes('/control/'))
    if (control) return control
    await new Promise((done) => setTimeout(done, 100))
  }
  throw new Error('The control window did not open.')
}

/** Every app still open. One left when the tests end (a test that never closed it) is killed, so it cannot slow the next run. */
const running = new Set<ElectronApplication>()
process.on('exit', () => {
  for (const app of running) app.process().kill('SIGKILL')
})

function emptyProfile(): string {
  const dir = mkdtempSync(join(tmpdir(), 'screen-buddy-data-'))
  writeFileSync(join(dir, 'workspace.json'), '{}')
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
  // Headless unless E2E_HEADED=1: windows open and draw but never show or take focus. CI runs headed.
  const options = {
    args: [`--user-data-dir=${userData}`, resolve(import.meta.dirname, '..')],
    env: { ...process.env, SCREEN_BUDDY_FAKE_DISPLAYS: file, SCREEN_BUDDY_HEADLESS: process.env['E2E_HEADED'] === '1' ? '0' : '1', ...env },
    timeout: 45_000,
  }
  // The app starts in a second or two. On a busy machine a start can stall for minutes, and the next one is quick: try again.
  const app = await electron.launch(options).catch(() => electron.launch(options)).catch(() => electron.launch(options))
  let closed = false
  running.add(app)
  app.on('close', () => {
    closed = true
    running.delete(app)
  })
  // Headless runs log an uncaught main-process error instead of showing a dialog; a test must not leave one.
  const uncaught: string[] = []
  app.process().stderr?.on('data', (chunk: Buffer) => {
    for (const line of chunk.toString().split('\n')) if (/main-(uncaught|rejection)/.test(line)) uncaught.push(line)
  })
  // A launch that fails leaves no app behind: nothing would close it, and it would slow every test after it.
  const control = await controlWindow(app).then(async (page) => {
    await page.getByRole('heading', { name: 'Layers' }).waitFor()
    return page
  }).catch((error: unknown) => {
    app.process().kill('SIGKILL')
    throw error
  })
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
    close: async () => {
      if (!closed) {
        // An app that does not answer is killed, so a stuck one never outlives its test.
        const asked = Promise.all([app.waitForEvent('close'), app.evaluate(({ app: electronApp }) => {
          setTimeout(() => electronApp.exit(0), 10)
        })]).catch(() => undefined)
        const stuck = new Promise<'stuck'>((done) => setTimeout(() => done('stuck'), 10_000))
        if ((await Promise.race([asked, stuck])) === 'stuck') app.process().kill('SIGKILL')
      }
      if (uncaught.length) throw new Error(`The main process threw: ${uncaught.join(' | ')}`)
    },
    quit: () => app.evaluate(({ app: electronApp }) => {
      setTimeout(() => electronApp.quit(), 10)
    }),
    title: () => app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().find((w) => w.webContents.getURL().includes('/control/'))?.getTitle()),
  }
}

/** The next native Save or Open dialog answers with `path` (main's dialogs cannot be clicked from a test). */
export const pickNext = (launched: Launched, kind: 'save' | 'open', path: string): Promise<void> =>
  launched.app.evaluate(({ dialog }, [which, picked]) => {
    if (which === 'save') dialog.showSaveDialog = async () => ({ canceled: false, filePath: picked })
    else dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [picked] })
  }, [kind, path] as const)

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

/** A quiet mono tone, written at run time: no media files live in the repo. */
export function wav(seconds: number): Buffer {
  const rate = 8000
  const samples = rate * seconds
  const file = Buffer.alloc(44 + samples * 2)
  file.write('RIFF    WAVEfmt ')
  file.writeUInt32LE(file.length - 8, 4)
  for (const [at, value] of [[16, 16], [24, rate], [28, rate * 2], [40, samples * 2]] as const) file.writeUInt32LE(value, at)
  for (const [at, value] of [[20, 1], [22, 1], [32, 2], [34, 16]] as const) file.writeUInt16LE(value, at)
  file.write('data', 36)
  for (let i = 0; i < samples; i++) file.writeInt16LE(Math.round(1000 * Math.sin(i / 3)), 44 + i * 2)
  return file
}
