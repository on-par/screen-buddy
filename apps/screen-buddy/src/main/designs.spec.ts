// Designed slides and themes through the show (issue 18): what each action changes, and what it must never change.
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, expect, it, vi } from 'vitest'
import { STARTER_THEMES, type DesignElement, type SlideDesign } from '../shared/design'
import type { FileRef } from '../shared/media'
import type { DisplayInfo, Snapshot } from '../shared/model'
import { BUILT_IN_STYLE } from '../shared/style'
import { LIVE_SLIDE, pageMayDesign } from './designs'
import { FakeDisplays } from './fake-displays'
import { callTool } from './mcp-tools'
import { checkMedia, RelinkMedia } from './media/check-service'
import { runShow } from './outputs'
import { workspaceFiles } from './saved'
import { fileText, parseFile } from './service-file'
import { readServiceFile } from './service-session'
import { emptyService } from './songs'

const laptop: DisplayInfo = { id: '1', label: 'Built-in', bounds: { x: 0, y: 0, width: 1512, height: 982 } }
const photo: FileRef = { type: 'file', path: '/m/photo.png', kind: 'image', name: 'photo.png' }
const DARK = { media: { type: 'color' as const, value: '#14161D' }, dim: 0 }

afterEach(() => vi.restoreAllMocks())
const folder = () => mkdtempSync(join(tmpdir(), 'screen-buddy-themes-'))

/** The app on data folder `dir` with one window screen and a sermon of three slides. */
function start(dir = folder()) {
  const files = workspaceFiles(dir)
  const sent: Snapshot[] = []
  const windows = { open: () => ({ show: (snapshot: Snapshot) => void sent.push(snapshot), close: () => undefined }) }
  const control = { getBounds: () => ({ x: 10, y: 10, width: 1440, height: 900 }), setBounds: () => undefined }
  const show = runShow(new FakeDisplays([laptop]), windows, control, emptyService(), () => 1_000, files.appStyle, files.screens, files.library, readServiceFile, files.lowerThirds, files.themes)
  show.onChange(() => files.save(show.state()))
  const ok = (...actions: unknown[]) => {
    for (const action of actions) expect(show.act(action)).toEqual({ ok: true })
  }
  ok({ type: 'add_text_item', title: 'Sermon', text: 'Hope\n\nFaith\n\nLove' })
  const slides = () => show.view().items.flatMap((i) => i.sections.flatMap((s) => s.slides))
  const itemId = show.view().items[0]?.id ?? ''
  const ids = slides().map((s) => s.id)
  /** The design on each slide as [theme, speaker], or null. */
  const looks = () => slides().map((s) => s.design && [s.design.themeId, speaker(s.design)])
  const goLive = () => ok({ type: 'add_screen', name: 'Main', target: { type: 'window' } }, { type: 'go_to_cue', itemId, cueIndex: 0 }, { type: 'go_live' })
  /** What the screen shows on its Slide layer. */
  const onScreen = () => sent.at(-1)?.layers.find((l) => l.kind === 'slide')
  return { show, ok, slides, itemId, ids, looks, goLive, onScreen }
}
const speaker = (design: SlideDesign | undefined) => design?.elements.flatMap((e) => (e.name === 'Speaker' && e.kind === 'text' ? [e.text] : []))[0]
const fill = (elements: DesignElement[], name: string, text: string) => elements.map((e) => (e.name === name && e.kind === 'text' ? { ...e, text } : e))
const sermon = STARTER_THEMES[0]?.elements ?? []

it('puts a theme on the chosen slides only; each fills in its own words, and the theme stays as it was', () => {
  const { show, ok, slides, itemId, ids, looks } = start()
  ok({ type: 'apply_theme', itemId, slideIds: ids.slice(0, 2), themeId: 'theme-1' })
  expect(looks()).toEqual([['theme-1', ''], ['theme-1', ''], undefined])
  expect(slides().map((s) => s.lines)).toEqual([['Hope'], ['Faith'], ['Love']])
  expect(slides()[0]?.background).toEqual(DARK)

  const elements = fill(slides()[0]?.design?.elements ?? [], 'Speaker', 'Ana Lee').map((e) => (e.kind === 'picture' ? { ...e, file: photo } : e))
  ok({ type: 'set_slide_design', itemId, slideId: ids[0], lines: ['Hope', 'again '], design: { themeId: 'theme-1', elements }, background: DARK })
  expect(looks()).toEqual([['theme-1', 'Ana Lee'], ['theme-1', ''], undefined])
  expect(slides()[0]?.lines).toEqual(['Hope', 'again'])
  expect(show.view().themes).toEqual(STARTER_THEMES)
  expect(show.view().media.map((m) => [m.file.name, m.used])).toEqual([['photo.png', true]])

  // Another theme keeps the speaker's name away until a field asks for it; going back brings an empty one.
  ok({ type: 'undo' })
  expect(looks()[0]).toEqual(['theme-1', ''])
  ok({ type: 'redo' }, { type: 'apply_theme', itemId, slideIds: ids, themeId: null })
  expect(looks()).toEqual([undefined, undefined, undefined])
  expect(slides().map((s) => s.background)).toEqual([null, null, null])
  ok({ type: 'undo' })
  expect(looks()[0]).toEqual(['theme-1', 'Ana Lee'])
})

it('never changes the slide on a live screen unless told to, and changes it at once when told', () => {
  const { show, ok, itemId, ids, looks, goLive, onScreen } = start()
  goLive()
  expect(onScreen()).toMatchObject({ lines: ['Hope'] })
  expect(onScreen()).not.toHaveProperty('design')
  const design = { elements: fill(sermon, 'Speaker', 'Ana') }
  const edit = { type: 'set_slide_design', itemId, slideId: ids[0], lines: ['Hope'], design, background: null }
  const refused = { ok: false, error: LIVE_SLIDE }
  expect(show.act({ type: 'apply_theme', itemId, slideIds: ids, themeId: 'theme-2' })).toEqual(refused)
  expect(show.act(edit)).toEqual(refused)
  expect(looks()).toEqual([undefined, undefined, undefined])

  ok({ type: 'apply_theme', itemId, slideIds: ids.slice(1), themeId: 'theme-2' })
  expect(onScreen()).not.toHaveProperty('design')
  // The same as it already is changes nothing, so there is nothing to refuse.
  ok({ ...edit, design: null })
  ok({ ...edit, updateScreen: true })
  expect(onScreen()).toMatchObject({ design: design.elements })
})

it('changes a theme for the slides that follow it, but not one changed by hand or the one on screen', () => {
  const { show, ok, slides, itemId, ids, goLive } = start()
  ok({ type: 'apply_theme', itemId, slideIds: ids, themeId: 'theme-1' })
  const own = (slides()[1]?.design?.elements ?? []).filter((e) => e.name !== 'Line')
  ok({ type: 'set_slide_design', itemId, slideId: ids[1], lines: ['Faith'], design: { themeId: 'theme-1', elements: own }, background: DARK })
  ok({ type: 'set_slide_design', itemId, slideId: ids[2], lines: ['Love'], design: { themeId: 'theme-1', elements: fill(sermon, 'Speaker', 'Ana') }, background: DARK })
  goLive()
  const red = fill(sermon, 'Speaker', 'left over').map((e) => (e.name === 'Line' && e.kind === 'shape' ? { ...e, color: '#FF0000' } : e))
  const save = { type: 'save_theme', id: 'theme-1', name: 'Sermon', elements: red, background: null }
  const colors = () => slides().map((s) => s.design?.elements.flatMap((e) => (e.kind === 'shape' ? [e.color] : [])).join())
  ok(save)
  expect(colors()).toEqual(['#F5B841', '', '#F5B841'])
  expect(show.view().themes[0]).toMatchObject({ id: 'theme-1', name: 'Sermon' })
  expect(speaker(show.view().themes[0])).toBe('')

  // The slides still wear the old look, so they no longer follow the theme; going back to it, they do.
  ok({ ...save, elements: sermon, background: DARK }, { ...save, updateSlides: true })
  expect(colors()).toEqual(['#F5B841', '', '#FF0000'])
  expect(speaker(slides()[2]?.design)).toBe('Ana')
  expect(slides()[2]?.background).toBeNull()
  expect(show.view().notice?.text).toBe('Saved Sermon · 1 slide updated. The one on screen stays as it is.')
  ok({ type: 'undo' })
  expect(colors()).toEqual(['#F5B841', '', '#F5B841'])
})

/** A starter theme's elements with every shape in red. */
const recolored = (n: number) => (STARTER_THEMES[n]?.elements ?? []).map((e) => (e.kind === 'shape' ? { ...e, color: '#FF0000' } : e))

it('never replaces a background the operator chose when a theme changes', () => {
  const { ok, slides, itemId, ids } = start()
  const behind = { media: { type: 'media' as const, ref: photo }, dim: 0 }
  const shapes = () => slides().map((s) => s.design?.elements.find((e) => e.kind === 'shape')?.color)
  ok({ type: 'apply_theme', itemId, slideIds: ids.slice(0, 2), themeId: 'theme-1' }, { type: 'apply_theme', itemId, slideIds: [ids[2]], themeId: 'theme-2' })
  for (const slideId of [ids[0], ids[2]]) ok({ type: 'set_slide_background', itemId, slideId, spec: behind })
  ok({ type: 'save_theme', id: 'theme-1', name: 'Sermon title', elements: recolored(0), background: DARK, updateSlides: true })
  expect(shapes()).toEqual(['#F5B841', '#FF0000', '#000000A6'])
  // The Scripture theme had no background, so the slide still follows it, and keeps the photo when the theme gets one.
  ok({ type: 'save_theme', id: 'theme-2', name: 'Scripture', elements: recolored(1), background: DARK, updateSlides: true })
  expect(shapes()).toEqual(['#F5B841', '#FF0000', '#FF0000'])
  expect(slides().map((s) => s.background)).toEqual([behind, DARK, behind])
})

it('takes the operator’s own words in the designer as read, but not a new look', () => {
  const { show, ok } = start()
  expect(show.act({ type: 'add_song_from_lyrics', title: 'Grace', lyrics: 'Written by a machine', linesPerSlide: 2 }, 'assistant').ok).toBe(true)
  const song = () => show.view().items.find((i) => i.kind === 'song')
  const slide = () => song()?.sections[0]?.slides[0]
  const save = (words: string) => ok({ type: 'set_slide_design', itemId: song()?.id, slideId: slide()?.id, lines: [words], design: { elements: sermon }, background: null })
  save('Written by a machine')
  expect(slide()?.unverified).toBe(true)
  save('Joy unto you')
  expect(slide()?.unverified).toBeUndefined()
})

it('keeps themes for the next launch and any service, deleted ones too', () => {
  const dir = folder()
  const { show, ok, looks, itemId, ids } = start(dir)
  const names = (app: ReturnType<typeof start>) => app.show.view().themes.map((t) => t.name)
  ok({ type: 'save_theme', name: ' Youth ', elements: fill(sermon, 'Speaker', 'Ana'), background: DARK })
  ok({ type: 'apply_theme', itemId, slideIds: [ids[0]], themeId: 'theme-4' }, { type: 'delete_theme', id: 'theme-4' })
  expect(looks()[0]).toEqual(['theme-4', ''])
  ok({ type: 'save_theme', name: 'Youth', elements: sermon, background: null }, { type: 'delete_theme', id: 'theme-1' })
  // The slide made from the deleted theme does not belong to the new one of that name.
  expect(show.view().themes.at(-1)?.id).toBe('theme-5')
  ok({ type: 'create_service', name: 'Next', discard: true })
  expect(show.view().themes.map((t) => t.name)).toEqual(['Scripture', 'Announcement', 'Youth'])
  const next = start(dir)
  expect(names(next)).toEqual(['Scripture', 'Announcement', 'Youth'])
  next.ok(...next.show.view().themes.map((t) => ({ type: 'delete_theme', id: t.id })))
  expect(names(start(dir))).toEqual([])
})

it('brings the starter themes back when the saved list is damaged, and says so', () => {
  const dir = folder()
  start(dir).ok({ type: 'save_theme', name: 'Youth', elements: sermon, background: null })
  const path = join(dir, 'workspace.json')
  const text = readFileSync(path, 'utf8')
  expect(text).toContain('Youth')
  const warned = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
  writeFileSync(path, text.replace('"name": "Youth"', '"name": ""'))
  expect(start(dir).show.view().themes).toEqual(STARTER_THEMES)
  writeFileSync(path, text.replace('"id": "theme-2"', '"id": "theme-1"'))
  expect(start(dir).show.view().themes).toEqual(STARTER_THEMES)
  expect(warned.mock.calls.map(String)).toEqual(Array(2).fill('[screen-buddy] workspace-read failed code=BAD_THEMES'))
})

it('answers a wrong name, theme or slide in plain words and changes nothing', () => {
  const { show, ok, itemId, ids } = start()
  ok({ type: 'add_countdown', title: 'Soon', seconds: 60 })
  const before = show.state()
  const save = { type: 'save_theme', name: 'Youth', elements: sermon, background: null }
  const error = (action: unknown) => {
    const result = show.act(action)
    return result.ok ? null : result.error
  }
  expect(error({ ...save, name: '  ' })).toBe('Name the theme.')
  expect(error({ ...save, name: 'x'.repeat(61) })).toBe('Use a name of up to 60 letters.')
  expect(error({ ...save, name: 'scripture' })).toBe('Another theme has that name.')
  expect(error({ ...save, id: 'theme-99' })).toBe('No such theme.')
  expect(error({ type: 'delete_theme', id: 'theme-99' })).toBe('No such theme.')
  expect(error({ type: 'apply_theme', itemId, slideIds: ids, themeId: 'theme-99' })).toBe('No such theme.')
  expect(error({ type: 'apply_theme', itemId, slideIds: ['nope'], themeId: 'theme-1' })).toBe('No such slide.')
  expect(error({ type: 'apply_theme', itemId: before.selectedItemId, slideIds: ids, themeId: 'theme-1' })).toBe('Choose a song or text item.')
  expect(error({ type: 'add_slide_from_theme', themeId: 'theme-1', words: ' \n ' })).toBe('Type the words for this slide.')
  expect(error({ type: 'add_slide_from_theme', themeId: 'theme-99', words: 'Hi' })).toBe('No such theme.')
  expect(error({ type: 'set_slide_design', itemId, slideId: ids[0], lines: [' '], design: null, background: null })).toBe('A slide needs at least one line.')
  expect(show.state().service).toBe(before.service)
  expect(show.state().themes).toBe(before.themes)
})

it.each<[string, (elements: DesignElement[]) => unknown]>([
  ['no elements', () => []],
  ['too many', ([one]) => Array.from({ length: 41 }, (_, i) => ({ ...one, id: String(i) }))],
  ['two with one id', ([one]) => [one, one]],
  ['two that show the words', (all) => all.flatMap((e) => ('words' in e ? [e, { ...e, id: 'again' }] : [e]))],
  ['a box off the slide', ([one]) => [{ ...one, box: { x: 60, y: 0, width: 50, height: 10 } }]],
  ['a box below the slide', ([one]) => [{ ...one, box: { x: 0, y: 95, width: 50, height: 10 } }]],
  ['a box with no size', ([one]) => [{ ...one, box: { x: 0, y: 0, width: 0, height: 10 } }]],
  ['no name', ([one]) => [{ ...one, name: ' ' }]],
  ['an unknown kind', ([one]) => [{ ...one, kind: 'video' }]],
  ['a video as a picture', ([one]) => [{ ...one, file: { ...photo, kind: 'video' } }]],
  ['an unknown fit', ([one]) => [{ ...one, fit: 'stretch' }]],
  ['an unknown shape', ([, line]) => [{ ...line, shape: 'star' }]],
  ['a color that is not one', ([, line]) => [{ ...line, color: 'red' }]],
  ['text far too big', (all) => all.map((e) => (e.kind === 'text' ? { ...e, style: { ...e.style, size: 21 } } : e))],
  ['half a style', (all) => all.map((e) => (e.kind === 'text' ? { ...e, style: { size: 5 } } : e))],
  ['an unknown align', (all) => all.map((e) => (e.kind === 'text' ? { ...e, style: { ...BUILT_IN_STYLE, align: 'justify' } } : e))],
  ['something else', () => 'elements'],
])('refuses a design with %s', (_what, spoil) => {
  const { show, itemId, ids } = start()
  const { service, themes } = show.state()
  const elements = spoil(sermon)
  expect(show.act({ type: 'save_theme', name: 'Bad', elements, background: null }).ok).toBe(false)
  expect(show.act({ type: 'set_slide_design', itemId, slideId: ids[0], lines: ['Hope'], design: { elements }, background: null }).ok).toBe(false)
  expect(show.state()).toMatchObject({ service, themes })
})

it('keeps the design and the media on copies, splits and edited words, and never in the song library', () => {
  const { show, ok, slides, itemId, ids, looks } = start()
  ok({ type: 'apply_theme', itemId, slideIds: [ids[0]], themeId: 'theme-1' })
  const section = show.view().items[0]?.sections[0]?.id
  ok({ type: 'edit_slides', itemId, sections: [{ id: section, slides: [{ id: ids[0], lines: ['Hope!'] }, { copyOf: ids[0], lines: ['More hope'] }, { lines: ['Plain'] }] }] })
  expect(looks()).toEqual([['theme-1', ''], ['theme-1', ''], undefined])
  expect(slides().map((s) => s.background)).toEqual([DARK, DARK, null])
  expect(new Set(slides().map((s) => s.id)).size).toBe(3)

  ok({ type: 'add_song_from_lyrics', title: 'Grace', lyrics: 'One\nTwo\n\nThree\nFour', linesPerSlide: 2 })
  const song = show.view().items.find((i) => i.kind === 'song')
  const songSlides = () => show.view().items.find((i) => i.kind === 'song')?.sections.flatMap((s) => s.slides) ?? []
  const second = songSlides()[1]?.id
  ok({ type: 'apply_theme', itemId: song?.id, slideIds: [second], themeId: 'theme-2' })
  expect(JSON.stringify(show.state().library)).not.toContain('theme-2')
  ok({ type: 'edit_lyrics', scope: 'service', itemId: song?.id, lyrics: 'New first\nline\n\nThree\nFour', linesPerSlide: 2 })
  expect(songSlides().map((s) => [s.lines[0], s.design?.themeId])).toEqual([['New first', undefined], ['Three', 'theme-2']])
})

it('saves with the service file and opens again just as editable', () => {
  const { show, ok, itemId, ids } = start()
  const design = { themeId: 'theme-1', elements: sermon.map((e) => (e.kind === 'picture' ? { ...e, file: photo } : e)) }
  ok({ type: 'set_slide_design', itemId, slideId: ids[0], lines: ['Hope'], design, background: null })
  const { service } = show.state()
  const opened = parseFile(fileText(service, '/m/sunday.screenbuddy', {}), '/m/sunday.screenbuddy')
  expect('service' in opened && opened.service.items).toEqual(service.items)
  const spoiled = fileText(service, '/m/sunday.screenbuddy', {}).replace('"ellipse"', '"star"').replace('"shape": "box"', '"shape": "star"')
  expect(parseFile(spoiled, '/m/sunday.screenbuddy')).toHaveProperty('code')
})

it('lists a slide’s picture in Check service, loads it ahead and can find it again', async () => {
  const { show, ok, itemId, ids, goLive, onScreen } = start()
  const design = { elements: sermon.map((e) => (e.kind === 'picture' ? { ...e, file: photo } : e)) }
  ok({ type: 'set_slide_design', itemId, slideId: ids[1], lines: ['Faith'], design, background: null })
  const rows = await checkMedia(show.state().service, async () => false, null, () => true)
  expect(JSON.stringify(rows)).toContain('photo.png')
  const found = { ...photo, path: '/m/new.png', name: 'new.png' }
  expect(show.act(new RelinkMedia(photo.path, found, null))).toEqual({ ok: true })
  goLive()
  ok({ type: 'next' })
  const layer = onScreen()
  expect(layer?.kind === 'slide' && layer.design?.find((e) => e.kind === 'picture')).toMatchObject({ file: found })
})

it('lets a page use only files that are already in the service or a theme', () => {
  const { show, ok } = start()
  const withPhoto = sermon.map((e) => (e.kind === 'picture' ? { ...e, file: photo } : e))
  const save = { type: 'save_theme', name: 'Photo', elements: withPhoto, background: null }
  const back = { type: 'save_theme', name: 'Back', elements: sermon, background: { media: { type: 'media', ref: photo }, dim: 0 } }
  const slide = { type: 'set_slide_design', design: { elements: withPhoto }, background: null }
  for (const action of [save, back, slide]) expect(pageMayDesign(action, show.state())).toBe(false)
  expect(pageMayDesign({ type: 'next' }, show.state())).toBe(true)
  ok({ ...save, elements: sermon.map((e) => (e.kind === 'picture' ? { ...e, file: photo, fixed: true } : e)) })
  for (const action of [save, back, slide]) expect(pageMayDesign(action, show.state())).toBe(true)
})

it('gives MCP the themes and lets it fill in a slide, but not change the one on screen', () => {
  const { show, ok, itemId, goLive, looks } = start()
  const call = (name: string, args: Record<string, unknown> = {}): unknown => {
    const result = callTool(show, () => Promise.reject(new Error('unused')), name, args)
    if (result instanceof Promise) throw new Error('Not answered at once.')
    const { content, isError } = result
    const text = content[0]?.text ?? ''
    const answer: unknown = isError ? text : JSON.parse(text)
    return answer
  }
  expect(call('list_themes')).toEqual([
    { themeId: 'theme-1', name: 'Sermon title', fields: ['Speaker'], pictures: ['Picture'] },
    { themeId: 'theme-2', name: 'Scripture', fields: [], pictures: [] },
    { themeId: 'theme-3', name: 'Announcement', fields: ['Details'], pictures: ['Picture'] },
  ])
  expect(call('apply_theme', { itemId, cueIndex: 1, themeId: 'theme-1' })).toEqual({ ok: true })
  expect(call('set_slide_field', { itemId, cueIndex: 1, field: 'Speaker', text: 'Ana' })).toEqual({ ok: true })
  expect(looks()).toEqual([undefined, ['theme-1', 'Ana'], undefined])
  expect(call('list_cues', { itemId })).toEqual([['Hope'], ['Faith'], ['Love']].map((lines, cueIndex) => (
    { itemId, cueIndex, section: 'Text', lines, ...(cueIndex === 1 && { fields: [{ field: 'Speaker', text: 'Ana' }] }) })))
  expect(call('set_slide_field', { itemId, cueIndex: 0, field: 'Speaker', text: 'Ana' })).toBe('That slide has no such field.')
  expect(call('set_slide_field', { itemId, cueIndex: 1, field: 'Title', text: 'Ana' })).toBe('That slide has no such field.')
  expect(call('apply_theme', { itemId, cueIndex: 9, themeId: 'theme-1' })).toBe('No such cue.')
  expect(call('add_slide_from_theme', { themeId: 'theme-3', words: 'Picnic\nSunday' })).toEqual({ itemId: show.view().selectedItemId })
  expect(show.view().items.find((i) => i.id === show.view().selectedItemId)).toMatchObject({ title: 'Picnic', cues: [{ lines: ['Picnic', 'Sunday'] }] })
  expect(show.view().live).toBeNull()
  goLive()
  ok({ type: 'go_to_cue', itemId, cueIndex: 1 })
  expect(call('set_slide_field', { itemId, cueIndex: 1, field: 'Speaker', text: 'Joe' })).toBe(LIVE_SLIDE)
  expect(call('apply_theme', { itemId, cueIndex: 1, themeId: 'theme-2' })).toBe(LIVE_SLIDE)
})
