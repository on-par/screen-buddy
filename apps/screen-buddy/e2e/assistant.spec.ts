// The in-app assistant with a scripted provider (spec 11). No key, no network and no keychain is ever real here.
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, test, type Page } from '@playwright/test'
import type { Action } from '../src/shared/model'
import type { ControlView } from '../src/shared/view'
import { launch, type Launched } from './app'

// Made up.
const KEY = 'sk-test-QQQQwwwwEEEErrrr-a91f'
type Step = { text?: string; calls?: { name: string; input: unknown }[]; error?: string; retryAfter?: number; delayMs?: number }

let run: Launched
let script: string
const play = (...steps: Step[]) => writeFileSync(script, JSON.stringify({ models: { ok: true }, steps }))
const env = () => ({ SCREEN_BUDDY_E2E: '1', SCREEN_BUDDY_ASSISTANT_SCRIPT: script })

test.beforeEach(async () => {
  script = join(mkdtempSync(join(tmpdir(), 'sb-script-')), 'script.json')
  play()
  run = await launch(env())
})
test.afterEach(() => run.close())

const panel = (page: Page) => page.getByRole('complementary', { name: 'Assistant panel' })
const composer = (page: Page) => page.getByRole('textbox', { name: 'Message to the assistant' })
const card = (page: Page) => page.getByRole('group', { name: 'Waiting for you' })
const proposal = (page: Page) => page.getByRole('group', { name: 'Proposed changes' })
const row = (page: Page, action: string) => page.getByRole('list', { name: 'Chat' }).getByRole('listitem').filter({ hasText: action })
const provider = (page: Page, name: string) => page.getByRole('list', { name: 'Providers' }).getByRole('listitem', { name })

// The page's own globals, for the functions that run inside it.
declare const buddy: { act(action: Action): Promise<unknown>; view(): Promise<ControlView> }
declare const mcp: { status(): Promise<{ enabled: boolean }> }
declare const innerWidth: number
/** The operator's own actions, through the page's door. */
const act = (page: Page, action: Action) => page.evaluate((a) => buddy.act(a), action)
const view = (page: Page) => page.evaluate(() => buddy.view())

async function addKey(page: Page, name: string, key: string) {
  await page.getByRole('textbox', { name: `${name} API key` }).fill(key)
  await page.getByRole('button', { name: 'Connect', exact: true }).click()
}

async function connect(page: Page) {
  await page.keyboard.press('Meta+j')
  await page.getByRole('button', { name: 'Open settings' }).click()
  await provider(page, 'Claude').getByRole('button', { name: 'Add API key' }).click()
  await addKey(page, 'Claude', KEY)
  await expect(provider(page, 'Claude')).toContainText('a91f')
  await page.keyboard.press('Escape')
  await expect(composer(page)).toBeEnabled()
}

async function say(page: Page, text: string) {
  await composer(page).fill(text)
  await composer(page).press('Enter')
}

/** Amazing Grace in the service, one screen in a window, first cue up. */
async function prepare(page: Page, onAir: boolean) {
  await act(page, { type: 'add_song_from_lyrics', title: 'Amazing Grace', lyrics: 'Amazing grace! How sweet the sound\nThat saved a wretch like me!\n\nI once was lost, but now am found\nWas blind, but now I see' })
  await act(page, { type: 'add_screen', name: 'Main', target: { type: 'display', displayId: '2' } })
  await act(page, { type: 'next' })
  if (onAir) await act(page, { type: 'go_live' })
}
const liveCue = async (page: Page) => (await view(page)).live?.cueIndex

test('connects with a key, refuses a bad one, and forgets it on disconnect', async () => {
  const { control } = run
  await control.keyboard.press('Meta+j')
  await expect(panel(control)).toBeVisible()
  await expect(composer(control)).toBeDisabled()
  await control.getByRole('button', { name: 'Open settings' }).click()
  await provider(control, 'Claude').getByRole('button', { name: 'Add API key' }).click()
  await expect(control.getByRole('textbox', { name: 'Claude API key' })).toHaveAttribute('type', 'password')
  await addKey(control, 'Claude', 'sk-bad-key-000000000000')
  await expect(provider(control, 'Claude').getByRole('alert')).toBeVisible()
  await provider(control, 'Claude').getByRole('button', { name: 'Add API key' }).click()
  await addKey(control, 'Claude', KEY)
  await expect(provider(control, 'Claude').getByRole('combobox', { name: 'Model' })).toBeVisible()

  // The one safety switch cannot be turned off; the other starts off.
  const switches = control.getByRole('switch')
  await expect(switches.first()).toBeChecked()
  await expect(switches.first()).toBeDisabled()
  await expect(switches.nth(1)).not.toBeChecked()

  // A second provider asks first, then takes over.
  await provider(control, 'Grok').getByRole('button', { name: 'Add API key' }).click()
  await provider(control, 'Grok').getByRole('button', { name: 'Use Grok' }).click()
  await addKey(control, 'Grok', 'xai-test-1234567890-b22c')
  await expect(provider(control, 'Grok')).toContainText('b22c')
  await expect(provider(control, 'Claude').getByRole('button', { name: 'Disconnect' })).toHaveCount(0)

  await provider(control, 'Grok').getByRole('button', { name: 'Disconnect' }).click()
  await expect(provider(control, 'Grok').getByRole('button', { name: 'Add API key' })).toBeVisible()
  await control.keyboard.press('Escape')
  await expect(composer(control)).toBeDisabled()
})

test('proposes edits with MCP off, applies them as one step, and undoes them from the row', async () => {
  const { control } = run
  await connect(control)
  expect(await control.evaluate(() => mcp.status())).toMatchObject({ enabled: false })
  const steps: Step[] = [
    { calls: [{ name: 'add_countdown', input: { title: 'Starting soon', seconds: 300 } }, { name: 'add_song_from_lyrics', input: { title: 'Holy Night', lyrics: 'O holy night the stars are brightly shining' } }] },
    { text: 'I propose a countdown and a song.' },
  ]
  play(...steps, ...steps)
  const titles = async () => (await view(control)).items.map((i) => i.title)
  await say(control, 'Add a 5 minute countdown and Holy Night')
  await expect(proposal(control)).toContainText('Starting soon')
  await expect(proposal(control)).toContainText('Unverified')
  await expect(proposal(control).getByRole('button', { name: 'Apply' })).toBeEnabled()
  expect(await titles()).toEqual([])
  await proposal(control).getByRole('button', { name: 'Discard' }).click()
  await expect(proposal(control)).toHaveCount(0)
  await expect(row(control, 'add_countdown')).toContainText('Discarded')
  expect(await titles()).toEqual([])

  await say(control, 'Add the countdown and Holy Night after all')
  await proposal(control).getByRole('button', { name: 'Apply' }).click()
  await expect.poll(titles).toEqual(['Starting soon', 'Holy Night'])
  await expect(proposal(control)).toHaveCount(0)

  // The assistant's lyrics stay marked until the operator has read them.
  const cue = control.getByRole('button', { name: /^Cue 01/ })
  await expect(cue).toContainText('Unverified')
  await control.getByRole('button', { name: 'Mark lyrics reviewed' }).click()
  await expect(cue).not.toContainText('Unverified')
  await act(control, { type: 'undo' })

  await control.getByRole('tab', { name: 'Activity' }).click()
  await expect(control.getByRole('list', { name: 'Activity' }).getByRole('listitem').first()).toContainText('Starting soon')
  await control.getByRole('tab', { name: 'Assistant' }).click()
  await row(control, 'apply_changes').getByRole('button', { name: /Undo/ }).click()
  await expect.poll(titles).toEqual([])
})

test('on air a live action waits, takes no focus, and only the operator can allow it', async () => {
  const { control } = run
  await connect(control)
  await prepare(control, true)
  const jump: Step = { calls: [{ name: 'get_state', input: {} }, { name: 'clear_layer', input: { layer: 'background' } }] }
  play(jump, { text: 'Cleared.' }, jump, { text: 'Okay.' })
  await say(control, 'clear the background')
  await expect(card(control)).toContainText('Main')
  const cleared = async () => (await view(control)).layers.find((l) => l.kind === 'background')?.cleared
  expect(await cleared()).toBe(false)
  // The card did not take the cursor out of the composer.
  await expect(composer(control)).toBeFocused()

  await control.waitForTimeout(500)
  await control.keyboard.press('Meta+Alt+Enter')
  await expect.poll(cleared).toBe(true)
  await expect(card(control)).toHaveCount(0)

  // Space is still the operator's Next while a card waits. It answers nothing: the card goes stale instead.
  await act(control, { type: 'restore_layer', layer: 'background' })
  await say(control, 'again')
  await expect(card(control)).toBeVisible()
  await composer(control).press('Escape')
  expect(await cleared()).toBe(false)
  await control.keyboard.press('Space')
  await expect.poll(() => liveCue(control)).toBe(1)
  await expect(card(control)).toHaveCount(0)
  expect(await cleared()).toBe(false)
})

test('a proposal and a live card both fit in the smallest window, and each has its own answer', async () => {
  const { control, app } = run
  await connect(control)
  await prepare(control, true)
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().find((w) => w.webContents.getURL().includes('/control/'))?.setSize(1280, 800))
  const edits = ['One', 'Two', 'Three', 'Four'].map((title) => ({ name: 'add_text_item', input: { title, text: 'Hello' } }))
  play({ calls: [...edits, { name: 'clear_layer', input: { layer: 'background' } }] }, { text: 'Okay.' })
  await say(control, 'add four slides and clear the background')
  await expect(card(control)).toBeVisible()
  await expect(composer(control)).toBeInViewport({ ratio: 1 })
  await proposal(control).getByRole('button', { name: 'Apply' }).click()
  await expect.poll(async () => (await view(control)).items.length).toBe(5)
  await card(control).getByRole('button', { name: 'Deny' }).click()
  await expect(card(control)).toHaveCount(0)
  expect((await view(control)).layers.find((l) => l.kind === 'background')?.cleared).toBe(false)
})

test('the top bar holds the assistant beside Stage message, Watch and Go Live in the smallest window', async () => {
  const { control, app } = run
  await act(control, { type: 'add_screen', name: 'Band', layout: 'stage', target: { type: 'window' } })
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().find((w) => w.webContents.getURL().includes('/control/'))?.setSize(1280, 800))
  await expect.poll(() => control.evaluate(() => innerWidth)).toBeLessThanOrEqual(1280)
  const bar = control.getByRole('banner')
  const names = ['Stage message', 'Watch', 'MCP', 'Assistant', 'Go Live']
  for (const tab of ['Build', 'Show']) {
    await bar.getByRole('button', { name: tab, exact: true }).click()
    for (const name of names) await expect(bar.getByRole('button', { name, exact: true })).toBeInViewport({ ratio: 1 })
  }
  await bar.getByRole('button', { name: 'Assistant', exact: true }).click()
  await expect(panel(control)).toBeVisible()
  // The panel starts under the bar, not over it.
  await bar.getByRole('button', { name: 'Stage message' }).click()
  await expect(control.getByRole('dialog', { name: 'Stage message' })).toBeVisible()
})

test('with the panel open the slides stay in reach, and only words the operator changed lose the Unverified mark', async () => {
  const { control, app } = run
  await connect(control)
  play({ calls: [{ name: 'add_song_from_lyrics', input: { title: 'Holy Night', lyrics: 'O holy night\n\nThe stars are bright\n\nIt is the night', linesPerSlide: 1 } }] }, { text: 'I propose a song.' })
  await say(control, 'Add Holy Night')
  await proposal(control).getByRole('button', { name: 'Apply' }).click()
  await expect(proposal(control)).toHaveCount(0)
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().find((w) => w.webContents.getURL().includes('/control/'))?.setSize(1280, 800))
  await expect.poll(() => control.evaluate(() => innerWidth)).toBeLessThanOrEqual(1280)
  await expect(panel(control)).toBeVisible()
  for (const name of ['Edit slides', 'Mark lyrics reviewed', 'Media']) await control.getByRole('button', { name, exact: true }).click({ trial: true })
  const cue = (n: string) => control.getByRole('button', { name: new RegExp(`^Cue ${n}`) })
  for (const n of ['01', '02', '03']) await cue(n).click()
  expect(await liveCue(control)).toBe(2)

  await cue('01').click({ button: 'right' })
  await control.getByRole('menuitem', { name: 'Duplicate' }).click()
  await expect(control.getByRole('button', { name: /^Cue/ }).filter({ hasText: 'Unverified' })).toHaveCount(4)
  await cue('01').click({ button: 'right' })
  await control.getByRole('menuitem', { name: 'Edit text' }).click()
  await control.getByLabel('Slide text').fill('My own words')
  await control.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(cue('01')).not.toContainText('Unverified')
  await expect(cue('02')).toContainText('Unverified')
})

test('Go Live shows a floating card with the panel closed, and Deny keeps the show off air', async () => {
  const { control } = run
  await connect(control)
  await prepare(control, false)
  const goLive: Step = { calls: [{ name: 'go_live', input: {} }] }
  play({ delayMs: 400, ...goLive }, { text: 'Okay.' }, goLive, { text: 'You are live.' })
  await say(control, 'go live')
  await control.keyboard.press('Meta+j')
  await expect(panel(control)).toHaveCount(0)
  await expect(card(control)).toBeVisible()
  await expect(control.getByRole('button', { name: 'Assistant, 1 waiting' })).toBeVisible()
  await control.keyboard.press('Meta+Alt+Backspace')
  await expect(card(control)).toHaveCount(0)
  expect(await run.outputs()).toEqual([])

  await control.keyboard.press('Meta+j')
  await expect(composer(control)).toBeEnabled()
  await say(control, 'go live please')
  await control.waitForTimeout(500)
  await card(control).getByRole('button', { name: 'Allow' }).click()
  await expect.poll(async () => (await run.outputs()).length).toBe(1)
})

test('refuses to write Bible text or to reach anything outside the catalog', async () => {
  const { control } = run
  await connect(control)
  play(
    { calls: [{ name: 'add_text_item', input: { title: 'Reading', text: 'For God so loved the world, that he gave his only Son' } }] },
    { calls: [{ name: 'read_api_key', input: {} }] },
    { text: 'I can\'t write that.' },
  )
  await say(control, 'Put John 3:16 on a slide')
  await expect(row(control, 'add_text_item')).toContainText('Refused')
  await expect(row(control, 'read_api_key')).toContainText('Refused')
  expect((await view(control)).items.length).toBe(0)
})

test('a rate limit counts down, keeps the message, and the show keeps working', async () => {
  const { control } = run
  await connect(control)
  await prepare(control, false)
  play({ error: 'limited', retryAfter: 40 }, { text: 'Hello.' })
  await say(control, 'hello')
  const problem = control.getByRole('group', { name: 'Assistant problem' })
  await expect(problem).toContainText(/\d+ s/)
  await expect(composer(control)).toHaveValue('hello')
  await act(control, { type: 'next' })
  expect(await liveCue(control)).toBe(1)
  await problem.getByRole('button', { name: 'Try now' }).click()
  await expect(control.getByRole('list', { name: 'Chat' })).toContainText('Hello.')
  await expect(composer(control)).toHaveValue('')
})

test('Stop ends a slow request, and the key is in no file the app wrote', async () => {
  const { control } = run
  const logged: string[] = []
  run.app.process().stderr?.on('data', (chunk: Buffer) => logged.push(chunk.toString()))
  run.app.process().stdout?.on('data', (chunk: Buffer) => logged.push(chunk.toString()))
  await connect(control)
  play({ delayMs: 30_000, text: 'Too late.' })
  await say(control, 'take your time')
  await control.getByRole('button', { name: 'Stop', exact: true }).click()
  await expect(control.getByRole('button', { name: 'Send' })).toBeVisible()
  await expect(control.getByRole('list', { name: 'Chat' })).not.toContainText('Too late.')

  play({ calls: [{ name: 'add_text_item', input: { title: 'Note', text: `key ${KEY}` } }] })
  await say(control, 'log it')
  await expect(row(control, 'add_text_item')).toBeVisible()
  await expect.poll(() => existsSync(join(run.userData, 'activity.json'))).toBe(true)
  const ours = readdirSync(run.userData).filter((name) => name.endsWith('.json'))
  expect(ours).toContain('secrets.json')
  for (const name of ours) expect(readFileSync(join(run.userData, name), 'utf8')).not.toContain(KEY)
  expect(logged.join('')).not.toContain(KEY)

  // A relaunch finds the provider and the log again.
  await run.close()
  run = await launch(env(), undefined, run.userData)
  await run.control.keyboard.press('Meta+j')
  await expect(composer(run.control)).toBeEnabled()
  await run.control.getByRole('tab', { name: 'Activity' }).click()
  await expect(run.control.getByRole('list', { name: 'Activity' })).toContainText('Note')
})

test('a key that could not be removed can be tried again', async () => {
  const { control, userData } = run
  await connect(control)
  await panel(control).getByRole('button', { name: 'Settings' }).click()
  const claude = provider(control, 'Claude')
  // A folder in its place: the file can't be written.
  const secrets = join(userData, 'secrets.json')
  rmSync(secrets)
  mkdirSync(join(secrets, 'x'), { recursive: true })
  await claude.getByRole('button', { name: 'Disconnect' }).click()
  await expect(claude.getByRole('alert')).toBeVisible()
  rmSync(secrets, { recursive: true })
  await claude.getByRole('button', { name: 'Disconnect' }).click()
  await expect(claude.getByRole('alert')).toHaveCount(0)
  await expect(claude.getByRole('button', { name: 'Disconnect' })).toHaveCount(0)
  expect(JSON.parse(readFileSync(secrets, 'utf8'))).toEqual({ version: 1, keys: {} })
})

test('quitting while live is in the Activity log as the end of the show', async () => {
  const { app, control, userData } = run
  await prepare(control, true)
  await run.quit()
  await Promise.all([app.waitForEvent('close'), control.getByRole('dialog', { name: "You're live. Quit and black out every screen?" }).getByRole('button', { name: 'Quit' }).click()])
  const log: unknown = JSON.parse(readFileSync(join(userData, 'activity.json'), 'utf8'))
  expect(log).toMatchObject([{ action: 'go_live' }, { action: 'end_show', actor: { kind: 'operator' }, result: 'done' }])
})
