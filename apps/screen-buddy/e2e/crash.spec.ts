// A page that crashes comes back by itself, and the rest of the show does not notice.
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, test } from '@playwright/test'
import { addScreen, addSong, launch, pickNext, slides, wav, type Launched } from './app'

/** Keeps every sound element that plays, so a test can look at it. */
const KEEP_SOUNDS = `if (!globalThis.sounds) {
  globalThis.sounds = new Set()
  const play = HTMLMediaElement.prototype.play
  HTMLMediaElement.prototype.play = function () { sounds.add(this); return play.call(this) }
} void 0`

let launched: Launched
test.afterEach(async () => {
  await launched.close()
})

/** Kills a window's page, as running out of memory would. Returns the window's id. */
const crash = ({ app }: Launched, page: string): Promise<number | undefined> =>
  app.evaluate(({ BrowserWindow }, part) => {
    const win = BrowserWindow.getAllWindows().find((w) => w.webContents.getURL().includes(part))
    win?.webContents.forcefullyCrashRenderer()
    return win?.id
  }, page)

/** Playwright gives up on a page that crashed, so main asks the new one. Until it is there, asking fails. */
const askPage = (page: string) => (script: string): Promise<unknown> =>
  launched.app.evaluate(({ BrowserWindow }, [part, code]) =>
    BrowserWindow.getAllWindows().find((w) => w.webContents.getURL().includes(part))?.webContents.executeJavaScript(code), [page, script] as const)

/** The ids of the output windows open now. */
const outputIds = ({ app }: Launched): Promise<number[]> =>
  app.evaluate(({ BrowserWindow }) =>
    BrowserWindow.getAllWindows().filter((w) => w.webContents.getURL().includes('/output/')).map((w) => w.id))

async function live() {
  launched = await launch()
  const { control } = launched
  await addSong(control, 'Grace', 'Amazing grace\n\nThat saved a wretch')
  await addScreen(control, 'Main', 'Projector')
  await addScreen(control, 'Lobby', 'Lobby TV')
  await control.getByRole('button', { name: 'Go Live' }).click()
  await control.keyboard.press('Space')
  await control.keyboard.press('Space')
  await expect.poll(() => slides(launched)).toEqual({ '2': 'That saved a wretch', '3': 'That saved a wretch' })
}

test('an output whose page crashes opens again on the current cue; the other output stays open', async () => {
  await live()
  const before = await outputIds(launched)
  // When the dead window goes, its replacement is already there: the projector never shows the desktop.
  await launched.app.evaluate(({ BrowserWindow }) => {
    const onProjector = () => BrowserWindow.getAllWindows().filter((w) => !w.isDestroyed() && w.webContents.getURL().includes('display=2'))
    onProjector()[0]?.once('closed', () => Object.assign(globalThis, { leftOnProjector: onProjector().length }))
  })
  const crashed = await crash(launched, 'display=2')
  await expect.poll(async () => {
    const now = await outputIds(launched)
    return { open: now.length, same: now.filter((id) => before.includes(id)) }
  }).toEqual({ open: 2, same: before.filter((id) => id !== crashed) })
  expect(await launched.app.evaluate(() => Reflect.get(globalThis, 'leftOnProjector') === 1)).toBe(true)
  await expect.poll(() => slides(launched)).toEqual({ '2': 'That saved a wretch', '3': 'That saved a wretch' })
  await expect(launched.control.getByText('Main live')).toBeVisible()
})

test('the control window comes back after its page crashes, still live, and the outputs never close', async () => {
  await live()
  const before = await outputIds(launched)
  await crash(launched, '/control/')
  const inPage = askPage('/control/')
  // Slides are pictures; the live one is the tile marked LIVE.
  await expect(async () => {
    expect(await inPage('document.body.innerText')).toMatch(/^Verse 2\nLIVE$/m)
  }).toPass({ timeout: 10_000 })
  expect(await outputIds(launched)).toEqual(before)
  expect(await slides(launched)).toEqual({ '2': 'That saved a wretch', '3': 'That saved a wretch' })
  expect(await inPage(`window.buddy.act({ type: 'prev' })`)).toEqual({ ok: true })
  await expect.poll(() => slides(launched)).toEqual({ '2': 'Amazing grace', '3': 'Amazing grace' })
})

test('after the control window comes back it says that MCP and Watch are off', async () => {
  launched = await launch()
  await launched.control.evaluate('Promise.all([window.mcp.enable(true), window.watch.enable(true)])')
  await crash(launched, '/control/')
  const inPage = askPage('/control/')
  await expect(async () => {
    expect(await inPage('document.body.innerText')).toContain('This window restarted. Now off: MCP and Watch. Turn on again what you need.')
  }).toPass({ timeout: 10_000 })
  expect(await inPage('Promise.all([window.mcp.status(), window.watch.status()]).then((all) => all.map((s) => s.enabled))')).toEqual([false, false])
})

/** A service with one sound cue, taken but off air, and a way to see which sounds play. */
async function soundCue() {
  const file = join(mkdtempSync(join(tmpdir(), 'screen-buddy-crash-')), 'bed.wav')
  writeFileSync(file, wav(60))
  launched = await launch()
  const { app, control } = launched
  await app.evaluate(({ BrowserWindow }, code) => {
    const page = BrowserWindow.getAllWindows().find((w) => w.webContents.getURL().includes('/audio/'))?.webContents
    page?.on('dom-ready', () => void page.executeJavaScript(code))
  }, KEEP_SOUNDS)
  const inAudio = askPage('/audio/')
  await inAudio(KEEP_SOUNDS)
  const playing = () => inAudio('[...globalThis.sounds].filter((s) => !s.paused).map((s) => s.currentTime)').catch(() => null)

  await addScreen(control, 'Main', 'Projector')
  await pickNext(launched, 'open', file)
  expect(await control.evaluate('window.media.add()')).toEqual({ ok: true })
  await control.getByRole('button', { name: /^Cue 01 / }).click()
  /** Whether one sound plays, where the show's clock says it should be: not from the start. */
  const onClock = async (started: number) => {
    const at = await playing()
    return Array.isArray(at) && at.length === 1 && Math.abs(Number(at[0]) - (Date.now() - started) / 1000) < 1
  }
  return { control, inAudio, playing, onClock }
}

test('the sound comes back after its page crashes: a playing track goes on, and off air nothing starts', async () => {
  const { control, inAudio, playing, onClock } = await soundCue()
  // Off air: the page comes back and stays silent.
  const crashAudio = async () => {
    await inAudio('globalThis.old = true')
    await crash(launched, '/audio/')
    await expect.poll(() => inAudio('globalThis.old !== true && globalThis.sounds !== undefined').catch(() => false), { timeout: 10_000 }).toBe(true)
  }
  await crashAudio()
  await new Promise((done) => { setTimeout(done, 500) })
  expect(await playing()).toEqual([])

  await control.getByRole('button', { name: 'Go Live' }).click()
  await expect.poll(playing).toEqual([expect.any(Number)])
  const started = Date.now()
  await new Promise((done) => { setTimeout(done, 1500) })
  await crashAudio()
  await expect.poll(() => onClock(started)).toBe(true)
})

test('sound that keeps crashing says it stopped working, and Restart sound brings back only what is playing', async () => {
  const { control, inAudio, playing, onClock } = await soundCue()
  const banner = control.getByRole('status').filter({ hasText: 'Sound stopped working' }).filter({ has: control.getByRole('button') })
  const crashForGood = () => expect(async () => {
    await crash(launched, '/audio/')
    await expect(banner).toBeVisible({ timeout: 200 })
  }).toPass({ timeout: 20_000 })
  const restart = async () => {
    await banner.getByRole('button', { name: 'Restart sound' }).click()
    await expect(banner).toBeHidden()
    await expect.poll(() => inAudio('globalThis.sounds !== undefined').catch(() => false)).toBe(true)
  }

  await control.getByRole('button', { name: 'Go Live' }).click()
  await expect.poll(playing).toEqual([expect.any(Number)])
  const started = Date.now()
  await crashForGood()
  await expect(control.getByText('Sound output not found')).toHaveCount(0)
  await restart()
  await expect.poll(() => onClock(started)).toBe(true)

  // The show ends while the sound is down: Restart sound starts nothing.
  await crashForGood()
  await control.evaluate(`window.buddy.act({ type: 'end_show' })`)
  await restart()
  await new Promise((done) => { setTimeout(done, 500) })
  expect(await playing()).toEqual([])
})
