import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, expect, it, vi } from 'vitest'
import type { Action } from '../shared/model'
import { bundledDictionary } from './dictionaries'
import { FakeDisplays } from './fake-displays'
import { runShow } from './outputs'
import { SAMPLE_NAME, sampleService } from './sample-service'
import { fileText, parseFile } from './service-file'
import { readServiceFile, serviceSession } from './service-session'
import { emptyService } from './songs'
import { runSpelling } from './spelling'
import { serviceTexts } from './spelling-texts'

const laptop = { id: '1', label: 'Built-in', bounds: { x: 0, y: 0, width: 1512, height: 982 } }
const EDIT: Action = { type: 'add_text_item', title: 'Mine', text: 'My own slide' }

function launch() {
  const windows = { open: () => ({ show: () => undefined, close: () => undefined }) }
  const control = { getBounds: () => laptop.bounds, setBounds: () => undefined }
  const show = runShow(new FakeDisplays([laptop]), windows, control, emptyService(), () => 1_000, {}, [], [], readServiceFile)
  const session = serviceSession(show, mkdtempSync(join(tmpdir(), 'screen-buddy-sample-')), null, vi.fn())
  stops.push(() => session.stop())
  const titles = () => show.view().items.map((i) => i.title)
  return { show, session, titles }
}

const stops: (() => void)[] = []
afterEach(() => {
  for (const stop of stops.splice(0)) stop()
})
const sampleTitles = sampleService().items.map((i) => i.title)

it('the sample is a small Sunday: a countdown, a welcome, a song whose chorus returns, and announcements', () => {
  const { items } = sampleService()
  expect(items.map((i) => i.kind)).toEqual(['countdown', 'text', 'song', 'text'])
  const song = items.find((i) => i.kind === 'song')
  const names = song?.arrangement.map((id) => song.sections.find((s) => s.id === id)?.name)
  expect(names?.filter((name) => name === 'Chorus').length).toBeGreaterThan(1)
  expect(new Set(names?.filter((name) => name?.startsWith('Verse'))).size).toBeGreaterThan(1)
})

it.each(['en-US', 'en-GB'])('spelling (%s) finds nothing wrong in the sample, so its first Go Live asks no questions', async (locale) => {
  const settings = { enabled: true, language: null, churchWords: true, words: [] }
  const spelling = runSpelling(bundledDictionary, { load: () => settings, save: () => undefined }, locale, () => ({ documentId: 1, ignoredWords: [] }))
  const text = serviceTexts(sampleService()).map((t) => t.text).join('\n')
  expect((await spelling.misspellings(text)).map((word) => word.text)).toEqual([])
})

it('the sample saves and opens again as it was', () => {
  const text = fileText(sampleService(), null)
  const opened = parseFile(text, '/tmp/sample.screenbuddy')
  if ('code' in opened) throw new Error(opened.code)
  expect(fileText(opened.service, null)).toBe(text)
})

it('opening the sample previews its first slide off air, with nothing unsaved', () => {
  const { show, session, titles } = launch()
  session.openSample()
  expect(titles()).toEqual(sampleTitles)
  expect(show.view()).toMatchObject({ onAir: false, ask: null, selectedItemId: 'sample-welcome', live: { itemId: 'sample-welcome', cueIndex: 0 } })
  expect(session.title()).toBe(SAMPLE_NAME)
  expect(session.mayQuit()).toBe(true)
})

it('Next walks the whole sample, slide by slide, to the end', () => {
  const { show, session } = launch()
  session.openSample()
  const total = show.view().items.reduce((sum, item) => sum + item.cues.length, 0)
  let steps = 1
  while (show.act({ type: 'next' }).ok) steps++
  expect(steps).toBe(total)
  expect(show.view().live?.itemId).toBe('sample-news')
})

it('the sample never replaces unsaved work without asking', () => {
  const { show, session, titles } = launch()
  show.act(EDIT)
  session.openSample()
  expect(titles()).toEqual(['Mine'])
  session.answer(Number(show.view().ask?.id), 'stay')
  expect(titles()).toEqual(['Mine'])
  session.openSample()
  session.answer(Number(show.view().ask?.id), 'discard')
  expect(titles()).toEqual(sampleTitles)
})

it('the sample cannot replace a service that is live', () => {
  const { show, session, titles } = launch()
  show.act({ type: 'add_screen', name: 'Main', target: { type: 'window' } })
  show.act({ type: 'go_live' })
  session.openSample()
  expect(titles()).toEqual([])
  expect(show.view()).toMatchObject({ onAir: true, ask: null })
  expect(show.view().notice).not.toBeNull()
})

it('a new service is still empty, and a malformed sample request is refused', () => {
  const { show, titles } = launch()
  expect(show.act({ type: 'create_service', name: 'New', sample: 'yes' }).ok).toBe(false)
  expect(show.act({ type: 'create_service', name: 'New', sample: false }).ok).toBe(true)
  expect(titles()).toEqual([])
  expect(show.view().live).toBeNull()
})
