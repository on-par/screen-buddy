import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, test, type Page } from '@playwright/test'
import { addScreen, addSong, launch, pickNext, type Launched } from './app'

let launched: Launched
test.afterEach(async () => {
  await launched.close()
})

/** A quiet mono tone, written at run time: no media files live in the repo. */
function wav(seconds: number): Buffer {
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

interface Sound { src: string; time: number; volume: number; muted: boolean; paused: boolean }

/** Every toolbar button (not those in a closed dialog) and how much of it is in the window (1 is all of it), measured together in one frame. */
const toolbarButtons = (control: Page) => control.evaluate<{ text: string; visible: number }[]>(`new Promise(done => {
  const observer = new IntersectionObserver(entries => {
    observer.disconnect()
    done(entries.map(e => ({ text: e.target.textContent.trim(), visible: e.intersectionRatio })))
  })
  for (const button of document.querySelectorAll('.toolbar button:not(dialog:not([open]) *)')) observer.observe(button)
})`)

test('issue 16: a music bed plays on through slide changes, fades, and stops at once', async () => {
  test.slow() // Several animated previews without a GPU take most of the usual minute.
  const file = join(mkdtempSync(join(tmpdir(), 'screen-buddy-music-')), 'bed.wav')
  writeFileSync(file, wav(60))
  launched = await launch()
  const { app, control } = launched
  const audio = app.windows().find(page => page.url().includes('/audio/'))
  if (!audio) throw new Error('Audio window missing')
  // This machine may have no sound output: stand one in, and keep every element that plays so the test can look at it.
  await audio.evaluate(`{
    globalThis.sounds = new Set()
    const play = HTMLMediaElement.prototype.play
    HTMLMediaElement.prototype.play = function () { sounds.add(this); return play.call(this) }
    HTMLMediaElement.prototype.setSinkId = async () => undefined
    navigator.mediaDevices.enumerateDevices = async () => [{ kind: "audiooutput", deviceId: "desk", label: "Sanctuary" }]
    navigator.mediaDevices.dispatchEvent(new Event("devicechange"))
  }`)
  const sounds = () => audio.evaluate<Sound[]>(`[...sounds].filter(s => s.getAttribute("src")).map(s =>
    ({ src: s.src, time: s.currentTime, volume: s.volume, muted: s.muted, paused: s.paused }))`)

  await control.getByRole('button', { name: 'Choose a sound output' }).click()
  await control.getByRole('button', { name: 'Sanctuary' }).click()
  await control.getByRole('button', { name: 'Done', exact: true }).click()
  await addScreen(control, 'Main', 'Window on this Mac')
  await addScreen(control, 'Band', 'Lobby TV')
  await control.getByRole('button', { name: 'Band settings' }).click()
  await control.getByRole('button', { name: 'Stage', exact: true }).click()
  await control.getByRole('button', { name: 'Media', exact: true }).click()
  await pickNext(launched, 'open', file)
  await control.getByRole('button', { name: 'Add media…' }).click()
  await control.getByRole('button', { name: 'bed.wav', exact: true }).click()
  await control.getByRole('button', { name: 'Add to service', exact: true }).click()
  await control.getByRole('button', { name: 'Keep playing across slides' }).click()
  await addSong(control, 'News', 'One\n\nTwo\n\nThree')
  await control.getByRole('tab', { name: 'bed' }).click()
  await control.getByRole('button', { name: /^Cue 01 Audio/ }).click()

  // Off air it waits, silent.
  const music = control.getByRole('group', { name: 'Music' })
  await expect(music).toContainText('Queued')
  expect(await sounds()).toEqual([])
  await control.getByRole('button', { name: 'Go Live' }).click()
  await expect.poll(async () => (await sounds()).map(s => [s.volume, s.muted, s.paused])).toEqual([[1, false, false]])

  let before = (await sounds())[0]?.time ?? 0
  const drawn = async () => (await launched.outputs())[0]?.frame?.layers.find(l => l.kind === 'slide')?.text
  for (const line of ['One', 'Two', 'Three']) {
    await control.getByRole('button', { name: 'LIVE', exact: true }).press('ArrowRight')
    await expect.poll(drawn).toBe(line)
    const [bed, ...others] = await sounds()
    expect(others).toEqual([])
    expect(bed).toMatchObject({ paused: false, muted: false })
    expect(bed?.time).toBeGreaterThan(before)
    before = bed?.time ?? 0
  }
  // At its fullest, in the smallest window, the bar still shows every control through to LIVE.
  await control.getByRole('button', { name: 'Stage message' }).click()
  await control.getByLabel('Message', { exact: true }).fill('Five minutes left')
  await control.getByRole('button', { name: 'Send', exact: true }).click()
  await expect(control.getByRole('button', { name: 'Message on stage' })).toBeVisible()
  await control.setViewportSize({ width: 1200, height: 800 })
  // A fade gets quieter on its own and can be taken back; Stop is immediate, and the slides stay up.
  await music.getByRole('button', { name: 'Fade out' }).click()
  await expect.poll(async () => (await sounds())[0]?.volume).toBeLessThan(0.9)
  await expect(music.getByRole('button', { name: 'Keep playing' })).toBeVisible()
  // All at one moment: the fade ends after 5 s and takes the music buttons away, so a slow walk along the bar would lose them.
  const buttons = await toolbarButtons(control)
  expect(buttons.map(b => b.text)).toEqual(expect.arrayContaining(['Keep playing', 'Stop', 'LIVE']))
  expect(buttons.filter(b => b.visible < 1)).toEqual([])
  await music.getByRole('button', { name: 'Keep playing' }).click()
  await expect.poll(async () => (await sounds())[0]?.volume).toBe(1)
  await music.getByRole('button', { name: 'Stop music' }).click()
  await expect(music).toHaveCount(0)
  expect(await sounds()).toEqual([])
  expect(await drawn()).toBe('Three')
})
