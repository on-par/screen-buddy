import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { blocking, firstFixes, type Finding, type FitQuestion, type MediaCheck } from '../shared/check-service'
import { STARTER_THEMES } from '../shared/design'
import { fileRef } from '../shared/media'
import type { Action, DisplayInfo, Item, Service, Slide } from '../shared/model'
import { STREAM_DEFAULT } from '../shared/stream'
import { CHECK_DELAY_MS, serviceCheck, type CheckPorts } from './check-service'
import { checkMedia, mediaFiles } from './media/check-service'
import { findingsOf } from './check-rules'
import { bundledDictionary } from './dictionaries'
import { FakeDisplays } from './fake-displays'
import { runShow } from './outputs'
import { emptyService } from './songs'
import { runSpelling } from './spelling'
import { spellingFile } from './spelling-store'

const laptop: DisplayInfo = { id: '1', label: 'Built-in', bounds: { x: 0, y: 0, width: 1512, height: 982 } }
const projector: DisplayInfo = { id: '2', label: 'Projector', bounds: { x: 1512, y: 0, width: 1920, height: 1080 } }

const slide = (id: string, ...lines: string[]): Slide => ({ id, content: { type: 'text', lines }, edited: false })
function song(id: string, title: string, slides: Slide[], more: Partial<Extract<Item, { kind: 'song' }>> = {}): Item {
  return { kind: 'song', id, title, linesPerSlide: 2, themeId: 'deep', sections: [{ id: `${id}-s1`, name: 'Verse 1', slides }], arrangement: [`${id}-s1`], ...more }
}
const clip = (path: string): Item => ({
  kind: 'media', id: 'media-1', title: fileRef(path).name.replace(/\.[^.]+$/, ''), loop: false,
  slides: [{ id: 'media-1-1', edited: false, content: { type: 'media', media: fileRef(path) }, video: { sound: true, volume: 1 }, duration: 9 }],
})
const font = (family: string) => ({ font: { family, bold: true } })
const MAIN: Action = { type: 'add_screen', name: 'Main', target: { type: 'display', displayId: '2' } }

const stops: (() => void)[] = []
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
})
afterEach(() => {
  for (const stop of stops.splice(0)) stop()
  vi.useRealTimers()
  vi.restoreAllMocks()
})

function setUp(items: Item[] = [], more: Partial<Service> = {}, load = bundledDictionary) {
  const displays = new FakeDisplays([laptop, projector])
  const windows = { open: () => ({ show: () => undefined, close: () => undefined }) }
  const control = { getBounds: () => ({ x: 10, y: 10, width: 1440, height: 900 }), setBounds: () => undefined }
  const show = runShow(displays, windows, control, { ...emptyService(), items, ...more }, () => 1000)
  const spelling = runSpelling(load, spellingFile(mkdtempSync(join(tmpdir(), 'screen-buddy-check-'))), 'en-US',
    () => ({ documentId: show.state().documentId, ignoredWords: show.state().service.ignoredWords ?? [] }))
  // The disk and the page, as the pass sees them.
  const disk: { status: MediaCheck['status'] | null; unplayable: boolean } = { status: null, unplayable: false }
  /** Whether trying to play a file is held up, and what lets it go on. */
  const player: { slow: boolean; done: () => void } = { slow: false, done: () => undefined }
  const measure = { ask: (slides: FitQuestion['slides']) => Promise.resolve(slides.map((s) => s.lines.join('').length > 60)) }
  /** The fonts installed here besides the app's own. */
  const mac = { fonts: ['Futura'], look: (families: string[]) => Promise.resolve(families.map((family) => !mac.fonts.includes(family))) }
  const ports: CheckPorts = {
    media: async (decode) => {
      if (decode && player.slow) await new Promise<void>((resolve) => { player.done = resolve })
      const { items: inService, mediaBin = [] } = show.state().service
      const files = [
        ...inService.flatMap((i) => (i.kind === 'media' ? i.slides.map((s) => ({ file: s.content.media, uses: [i.title], itemId: i.id })) : [])),
        ...mediaBin.map(({ file }) => ({ file, uses: ['Media bin'] })),
      ]
      return files.map((f) => ({ ...f, status: disk.status ?? (decode && !show.state().onAir ? (disk.unplayable ? 'unsupported' as const : 'ready' as const) : 'available' as const) }))
    },
    tooLong: (slides) => measure.ask(slides),
    fontsMissing: (families) => mac.look(families),
  }
  const check = serviceCheck(show, spelling, ports, () => 5000)
  stops.push(() => {
    check.stop()
    show.stop()
  })
  const ok = (...actions: Action[]) => {
    for (const action of actions) expect(show.act(action)).toEqual({ ok: true })
  }
  /** What a full pass finds, as "title @ location". */
  const pass = async () => (await check.run()).findings.map((f) => `${f.title} @ ${f.location}`)
  /** Lets the quick pass after a change finish. */
  const settle = async () => {
    const at = new Promise<void>((resolve) => { const off = check.onChange(() => { off(); resolve() }) })
    await vi.advanceTimersByTimeAsync(CHECK_DELAY_MS)
    await at
  }
  return { show, spelling, check, ok, pass, settle, disk, player, measure, mac, displays }
}

const unplayable = (check: ReturnType<typeof setUp>['check']) => check.view().findings.filter((f) => f.kind === 'media_unplayable').map((f) => f.location)
const gone = () => Promise.reject(Object.assign(new Error('x'), { code: 'ENOENT' }))
const find = (findings: Finding[], kind: Finding['kind']) => findings.find((f) => f.kind === kind)

describe('Check service rules (12.5, AC 78)', () => {
  it('a clean service has nothing to check, and the pass says when it ran', async () => {
    const { ok, check } = setUp([song('song-1', 'Amazing Grace', [slide('a', 'Amazing grace! How sweet the sound')])])
    ok(MAIN)
    expect(await check.run()).toEqual({ checking: false, at: 5000, findings: [], spellingUnavailable: null })
    expect(check.view()).toEqual({ checking: false, at: 5000, findings: [], spellingUnavailable: null })
  })

  it('names each misspelled word with its place and first suggestion: slides, titles, lower third and message', async () => {
    const { ok, check } = setUp([song('song-1', 'Amazng Grace', [slide('a', 'Amazing grace', 'How swet')])])
    ok(MAIN,
      { type: 'set_layer_content', layer: 'lowerThird', content: { title: 'Pastor', subtitle: 'Leed pastor' } },
      { type: 'set_layer_content', layer: 'overlay', content: { type: 'message', text: 'Welcom!', placement: 'chip' } })
    const { findings } = await check.run()
    expect(findings.map((f) => [f.group, f.title, f.location, f.spelling?.suggestions[0]])).toEqual([
      ['spelling', 'Amazng', 'Amazng Grace · title', 'Amazing'],
      ['spelling', 'swet', 'Amazng Grace · Verse 1 · slide 1', 'sweet'],
      ['spelling', 'Leed', 'Lower third · subtitle', expect.any(String)],
      ['spelling', 'Welcom', 'Overlay · message', 'Welcome'],
    ])
    expect(findings[1]).toMatchObject({ itemId: 'song-1', slideId: 'a', spelling: { place: { at: 'slide', itemId: 'song-1', slideId: 'a', line: 1 }, start: 4, word: 'swet' } })
  })

  it('leaves out speaker notes, media file names and words the service ignores', async () => {
    const notes: Item = { kind: 'text', id: 'text-1', title: 'Welcome', sections: [{ id: 't', name: 'Text', slides: [slide('t1', 'Kaytlin')] }], arrangement: ['t'], themeId: 'deep', notes: ['swet'] }
    const { ok, pass } = setUp([notes, clip('/media/intro_vdeo.mp4')], { ignoredWords: ['kaytlin'] })
    ok(MAIN)
    expect(await pass()).toEqual([])
    ok({ type: 'rename_item', itemId: 'media-1', title: 'Openning video' })
    expect(await pass()).toEqual(['Openning @ Openning video · title'])
  })

  it('missing media offers its file to find; media that cannot be played explains itself', async () => {
    const { ok, check, disk } = setUp([clip('/media/intro.mp4')])
    ok(MAIN)
    disk.status = 'missing'
    expect((await check.run()).findings).toMatchObject([{ group: 'fix', kind: 'media_missing', title: 'Media not found', path: '/media/intro.mp4', itemId: 'media-1', location: 'intro.mp4 · intro' }])
    disk.status = 'unreadable'
    expect((await check.run()).findings).toMatchObject([{ kind: 'media_missing', title: "Media can't be read" }])
    disk.status = null
    disk.unplayable = true
    const [row] = (await check.run()).findings
    expect(row).toMatchObject({ group: 'fix', kind: 'media_unplayable' })
    expect(row).not.toHaveProperty('path')
  })

  it('a missing song background goes to its song, also when it is the default background too', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    const background = { media: { type: 'media' as const, ref: fileRef('/media/sky.png') }, dim: 0 }
    const { show } = setUp([song('song-1', 'Grace', [slide('a', 'Grace')], { background })], { defaultBackground: background })
    const media = await checkMedia(show.state().service, gone, null, () => true)
    expect(findingsOf(show.state(), { media, misspellings: [], tooLong: new Set(), missingFonts: new Set() })).toMatchObject([{ kind: 'media_missing', itemId: 'song-1' }, { kind: 'no_screens' }])
  })

  it('points at slides that are too long or empty, songs with no slides, and countdowns with no time', async () => {
    const { ok, check } = setUp([
      song('song-1', 'Long', [slide('a', 'and '.repeat(20)), slide('b', ' ', ''), slide('c', 'Fine')]),
      song('song-2', 'Bare', [slide('d', 'Grace')], { arrangement: [] }),
      { kind: 'countdown', id: 'countdown-1', title: 'Doors', mode: 'duration', seconds: 0 },
      { kind: 'countdown', id: 'countdown-2', title: 'Start', mode: 'until', until: '' },
      { kind: 'countdown', id: 'countdown-3', title: 'Soon', mode: 'until', until: '09:30' },
      { kind: 'countdown', id: 'countdown-4', title: 'Five', mode: 'duration', seconds: 300 },
    ])
    ok(MAIN)
    expect((await check.run()).findings.map((f) => [f.kind, f.group, f.location, f.slideId ?? f.itemId])).toEqual([
      ['text_too_long', 'fix', 'Long · Verse 1 · slide 1', 'a'],
      ['empty_slide', 'fix', 'Long · Verse 1 · slide 2', 'b'],
      ['no_slides', 'fix', 'Bare', 'song-2'],
      ['countdown_no_time', 'fix', 'Doors', 'countdown-1'],
      ['countdown_no_time', 'fix', 'Start', 'countdown-2'],
    ])
  })

  it('lists each lyric style whose font is not on this Mac, where the font was chosen', async () => {
    const { ok, check, mac } = setUp([
      song('song-1', 'Own', [slide('a', 'Grace')], { style: font('Avenir') }),
      song('song-2', 'Here', [slide('b', 'Grace')], { style: font('Futura') }),
      song('song-3', 'Plain', [slide('c', 'Grace')]),
    ])
    ok(MAIN, { type: 'set_lyric_style', scope: 'app', style: font('Optima') })
    const fonts = async () => (await check.run()).findings.map((f) => [f.kind, f.group, f.title, f.location, f.styleScope, f.itemId])
    const own = ['font_missing', 'fix', 'Font not on this Mac: Avenir', 'Own · lyric style', 'item', 'song-1']
    expect(await fonts()).toEqual([own, ['font_missing', 'fix', 'Font not on this Mac: Optima', 'All songs · lyric style', 'app', undefined]])
    // The service's own font takes over: no slide shows the all-songs one any more.
    ok({ type: 'set_lyric_style', scope: 'service', style: font('Gill Sans') })
    expect(await fonts()).toEqual([own, ['font_missing', 'fix', 'Font not on this Mac: Gill Sans', 'This service · lyric style', 'service', undefined]])
    ok({ type: 'set_lyric_style', scope: 'service', style: font('Inter') })
    expect(await fonts()).toEqual([own])
    mac.fonts.push('Avenir')
    expect(await fonts()).toEqual([])
  })

  it('lists a missing font of designed slides once for the item, and goes to the first of them', async () => {
    const [theme] = STARTER_THEMES
    if (!theme) throw new Error('No starter theme.')
    const elements = theme.elements.map((e) => (e.kind === 'text' ? { ...e, style: { ...e.style, font: { family: 'Didot', bold: false } } } : e))
    const designed = (id: string, words: string): Slide => ({ ...slide(id, words), design: { elements } })
    const { ok, check } = setUp([song('song-1', 'Grace', [slide('a', 'Plain'), designed('b', 'One'), designed('c', 'Two')]), song('song-2', 'Other', [designed('d', 'Three')])])
    ok(MAIN)
    expect((await check.run()).findings.map((f) => [f.title, f.location, f.slideId, f.styleScope])).toEqual([
      ['Font not on this Mac: Didot', 'Grace · 2 designed slides', 'b', undefined],
      ['Font not on this Mac: Didot', 'Other · Verse 1 · slide 1', 'd', undefined],
    ])
  })

  it('says nothing about fonts when the page does not answer, and asks again next time', async () => {
    const log = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    const { ok, check, mac } = setUp([song('song-1', 'Own', [slide('a', 'Grace')], { style: { font: { family: 'Avenir', bold: true } } })])
    ok(MAIN)
    const { look } = mac
    mac.look = () => Promise.reject(Object.assign(new Error('x'), { code: 'NO_ANSWER' }))
    expect((await check.run()).findings).toEqual([])
    expect(log.mock.calls.flat().join(' ')).toMatch(/check-fonts failed code=NO_ANSWER/)
    mac.look = look
    expect((await check.run()).findings.map((f) => f.kind)).toEqual(['font_missing'])
  })

  it('a slide with no words but its own picture is not empty', async () => {
    const picture: Slide = { ...slide('a', ''), background: { media: { type: 'media', ref: fileRef('/media/sunrise.png') }, dim: 0 } }
    const { ok, pass } = setUp([song('song-1', 'Grace', [picture, slide('b', 'Grace')])])
    ok(MAIN)
    expect(await pass()).toEqual([])
  })

  it('missing media on a slide goes to its item', () => {
    const ref = fileRef('/media/sunrise.png')
    const service = { ...emptyService(), items: [song('song-1', 'Grace', [{ ...slide('a', 'Grace'), background: { media: { type: 'media', ref }, dim: 0 } }])], mediaBin: [{ file: ref, duration: null }] }
    expect(mediaFiles(service)).toMatchObject([{ file: ref, uses: ['Grace'], itemId: 'song-1' }])
  })

  it('names a screen that lost its display until it is back', async () => {
    const { ok, check, pass, displays } = setUp()
    ok(MAIN)
    displays.unplug('2')
    expect((await check.run()).findings).toMatchObject([{ group: 'fix', kind: 'screen_missing', screenId: 'screen-1', title: 'Main has no display' }])
    displays.plug(projector)
    expect(await pass()).toEqual([])
  })

  it('raises no alarm for a stopped stream whose display is gone, and names it again once the stream is started', async () => {
    const { ok, check, settle, displays } = setUp()
    ok({ ...MAIN, name: 'Stream', layout: 'stream' }, { type: 'go_live' })
    displays.unplug('2')
    await settle()
    expect(find(check.view().findings, 'screen_missing')).toMatchObject({ screenId: 'screen-1' })
    ok({ type: 'set_stream_running', screenId: 'screen-1', running: false })
    await settle()
    expect(find(check.view().findings, 'screen_missing')).toBeUndefined()
    ok({ type: 'set_stream_running', screenId: 'screen-1', running: true })
    await settle()
    expect(find(check.view().findings, 'screen_missing')).toMatchObject({ screenId: 'screen-1' })
  })

  it('counts a layer as shown on a Stream screen only when the stream is set to carry it', async () => {
    const { ok, check } = setUp()
    ok({ type: 'set_layer_content', layer: 'lowerThird', content: { title: 'Welcome', subtitle: '' } }, { ...MAIN, layout: 'stream' })
    expect((await check.run()).findings).toEqual([])
    ok({ type: 'set_stream_fields', screenId: 'screen-1', fields: { ...STREAM_DEFAULT, lowerThird: false } })
    expect((await check.run()).findings).toMatchObject([{ kind: 'layer_unseen', title: containing('Lower third') }])
  })

  it('says when no screen shows a layer that has content, and when there are no screens at all', async () => {
    const { ok, check } = setUp()
    const lowerThird: Action = { type: 'set_layer_content', layer: 'lowerThird', content: { title: 'Welcome', subtitle: '' } }
    ok(lowerThird)
    expect((await check.run()).findings.map((f) => [f.group, f.kind])).toEqual([['look', 'no_screens']])
    ok({ ...MAIN, layout: 'stage' })
    expect((await check.run()).findings).toMatchObject([{ group: 'look', kind: 'layer_unseen', title: containing('Lower third') }])
    ok({ type: 'set_screen_layout', screenId: 'screen-1', layout: 'full' })
    expect((await check.run()).findings).toEqual([])
  })

  it('lists Needs a fix, then Spelling, then Worth a look; only the first two hold up Go Live', async () => {
    const { ok, check } = setUp([song('song-1', 'Grace', [slide('a', 'swet'), slide('b')])])
    ok({ ...MAIN, layout: 'stage' }, { type: 'set_layer_content', layer: 'lowerThird', content: { title: 'Welcome', subtitle: '' } })
    const { findings } = await check.run()
    expect(findings.map((f) => f.group)).toEqual(['fix', 'spelling', 'look'])
    expect(blocking(findings).map((f) => f.kind)).toEqual(['empty_slide', 'misspelled'])
    expect(new Set(findings.map((f) => f.id)).size).toBe(3)
  })

  it('checks a 20-song service in under 2 seconds (AC 79)', async () => {
    const lines = Array.from({ length: 40 }, (_, n) => slide(`x${n}`, 'Amazing grace, how swet the sound', 'That saved a wrech like me'))
    const { ok, check } = setUp(Array.from({ length: 20 }, (_, n) => song(`song-${n + 1}`, 'Grace', lines.map((s) => ({ ...s, id: `${n}-${s.id}` })))))
    ok(MAIN)
    await check.run()
    const started = performance.now()
    expect((await check.run()).findings).toHaveLength(1600)
    expect(performance.now() - started).toBeLessThan(2000)
  })
})

describe('keeping the counts right (AC 79)', () => {
  it('a change to the service is counted soon after; taking a cue is not a change', async () => {
    const { ok, check, settle } = setUp([song('song-1', 'Grace', [slide('a', 'sweet')])])
    ok(MAIN)
    await settle()
    expect(check.view().findings).toEqual([])
    let news = 0
    check.onChange(() => news++)
    ok({ type: 'next' })
    await settle() // the slide and background layers fill for the first time
    ok({ type: 'go_to_cue', itemId: 'song-1', cueIndex: 0 }, { type: 'go_live' })
    news = 0
    await vi.advanceTimersByTimeAsync(CHECK_DELAY_MS * 4)
    expect(news).toBe(0)
    ok({ type: 'update_slide', itemId: 'song-1', slideId: 'a', lines: ['swet'] })
    await settle()
    expect(check.view().findings.map((f) => f.title)).toEqual(['swet'])
    ok({ type: 'ignore_word', word: 'Swet' })
    await settle()
    expect(check.view().findings).toEqual([])
  })

  it('learning a word clears its rows', async () => {
    const { ok, check, spelling, settle } = setUp([song('song-1', 'Grace', [slide('a', 'Kaytlin')])])
    ok(MAIN)
    expect((await check.run()).findings).toHaveLength(1)
    spelling.add('Kaytlin')
    await spelling.misspellings('') // the new dictionary is ready
    await settle()
    expect(check.view().findings).toEqual([])
  })

  it('drops old rows immediately when switching services, including a check still in progress', async () => {
    const { ok, check, player, show } = setUp([song('one', 'First', [slide('a', 'swet')]), clip('/media/a.mp4')])
    ok(MAIN)
    await check.run()
    expect(check.view().findings.map((f) => f.title)).toEqual(['swet'])
    player.slow = true
    const full = check.run()
    const { documentId } = show.state()
    ok({ type: 'create_service', name: 'New', discard: true })
    expect(check.view().findings).toEqual([])
    ok({ type: 'add_song_from_lyrics', title: 'Next', lyrics: 'Welcom', linesPerSlide: 2 })
    player.slow = false
    player.done()
    expect((await full).findings.map((f) => f.title)).toEqual(['Welcom'])
    expect(check.view().findings.map((f) => f.title)).toEqual(['Welcom'])
    const fixes = firstFixes(check.view().findings)
    expect(show.act({ type: 'fix_spelling', fixes, documentId })).toMatchObject({ ok: false })
    expect(texts(show)[0]).toEqual(['Next', 'Welcom'])
  })

  it('updates a missing file location after its item is renamed', async () => {
    const { ok, check, disk, settle } = setUp([clip('/media/a.mp4')])
    disk.status = 'missing'
    ok(MAIN)
    await check.run()
    ok({ type: 'rename_item', itemId: 'media-1', title: 'Opening' })
    await settle()
    expect(check.view().findings).toMatchObject([{ location: 'a.mp4 · Opening' }])
  })

  it('a missing file taken out of the media bin leaves the list by itself', async () => {
    const { ok, check, disk, settle } = setUp()
    disk.status = 'missing'
    ok(MAIN, { type: 'add_to_bin', file: fileRef('/media/a.mp4'), duration: 9 })
    await settle()
    expect(check.view().findings).toMatchObject([{ kind: 'media_missing', location: 'a.mp4 · Media bin' }])
    ok({ type: 'remove_from_bin', path: '/media/a.mp4' })
    await settle()
    expect(check.view().findings).toEqual([])
  })

  it('checks previously untried media when the show ends', async () => {
    const { ok, check, disk, settle } = setUp([clip('/media/a.mp4')])
    disk.unplayable = true
    ok(MAIN, { type: 'go_live' })
    await check.run()
    ok({ type: 'end_show' })
    await settle()
    await settle()
    expect(unplayable(check)).toEqual(['a.mp4 · a'])
  })

  it('counts media that cannot be played without being asked, and keeps counting it on air', async () => {
    const { ok, check, settle, disk } = setUp([clip('/media/a.mp4')])
    disk.unplayable = true
    ok(MAIN)
    await settle()
    await settle()
    expect(unplayable(check)).toEqual(['a.mp4 · a'])
    ok({ type: 'go_live' })
    await check.run()
    expect(unplayable(check)).toEqual(['a.mp4 · a'])
  })

  it('does not try to play media while on air', async () => {
    const { ok, check, disk } = setUp([clip('/media/a.mp4')])
    disk.unplayable = true
    ok(MAIN, { type: 'go_live' })
    await check.run()
    expect(unplayable(check)).toEqual([])
  })

  it('a change while a full pass is still playing media keeps Checking on, and loses nothing the pass learns', async () => {
    const { ok, check, settle, disk, player } = setUp([clip('/media/a.mp4')])
    ok(MAIN)
    await settle()
    await settle()
    disk.unplayable = true
    player.slow = true
    const full = check.run()
    ok({ type: 'add_text_item', title: 'Welcome', text: 'swet' })
    await settle()
    expect(check.view().findings.map((f) => f.title)).toEqual(['swet'])
    expect(check.view().checking).toBe(true)
    player.done()
    await full
    expect(check.view().checking).toBe(false)
    await settle()
    expect(unplayable(check)).toEqual(['a.mp4 · a'])
  })

  it('shows Checking while a full pass runs, and stops saying so when one fails', async () => {
    const { ok, check } = setUp()
    ok(MAIN)
    const seen: boolean[] = []
    check.onChange(() => seen.push(check.view().checking))
    await check.run()
    expect(seen[0]).toBe(true)
    expect(check.view().checking).toBe(false)
  })

  it('measures a designed slide in its design, and a design with only pictures is not empty', async () => {
    const [theme] = STARTER_THEMES
    if (!theme) throw new Error('No starter theme.')
    const design = { elements: theme.elements }
    const { ok, check, measure } = setUp([song('song-1', 'Grace', [{ ...slide('a', 'Grace'), design }, slide('b', 'Grace'), { ...slide('c', ''), design }])])
    measure.ask = (slides) => Promise.resolve(slides.map((s) => s.design !== undefined && s.lines.join('') !== ''))
    ok(MAIN)
    expect((await check.run()).findings.map((f) => [f.kind, f.slideId])).toEqual([['text_too_long', 'a']])
  })

  it('goes on without the sizes when the page does not answer, and asks again next time', async () => {
    const log = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    const { ok, check, measure } = setUp([song('song-1', 'Grace', [slide('a', 'and '.repeat(20)), slide('b', 'swet')])])
    ok(MAIN)
    const { ask } = measure
    measure.ask = () => Promise.reject(Object.assign(new Error('x'), { code: 'NO_ANSWER' }))
    expect((await check.run()).findings.map((f) => f.kind)).toEqual(['misspelled'])
    expect(log.mock.calls.flat().join(' ')).toMatch(/check-fit failed code=NO_ANSWER/)
    measure.ask = ask
    expect((await check.run()).findings.map((f) => f.kind)).toEqual(['text_too_long', 'misspelled'])
  })

  it('checks the rest when the dictionary cannot load (AC 76)', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    const { ok, check } = setUp([song('song-1', 'Grace', [slide('a', 'swet'), slide('b')])], {}, () => Promise.reject(new Error('gone')))
    ok(MAIN)
    const { findings, spellingUnavailable } = await check.run()
    expect(findings.map((f) => f.kind)).toEqual(['empty_slide'])
    expect(spellingUnavailable).toBe('English (US)')
  })
})

const containing = (text: string): unknown => expect.stringContaining(text)

const misspelt = () => [
  song('song-1', 'Amazng Grace', [slide('a', 'swet sound, how swet', 'wrech')]),
  song('song-2', 'Other', [slide('b', 'swet'), slide('c')]),
]
const texts = (show: ReturnType<typeof setUp>['show']) =>
  show.state().service.items.map((i) => (i.kind === 'song' ? [i.title, ...i.sections.flatMap((s) => s.slides.flatMap((x) => x.content.lines))] : []))

describe('quick fixes (AC 80)', () => {
  it('fixes every word that has a suggestion in one step, and one Undo reverts them all; Redo puts them back', async () => {
    const { ok, show, check } = setUp(misspelt())
    ok(MAIN,
      { type: 'set_layer_content', layer: 'lowerThird', content: { title: 'Welcom', subtitle: '' } },
      { type: 'set_layer_content', layer: 'overlay', content: { type: 'message', text: 'Welcom!', placement: 'chip' } })
    const before = texts(show)
    const words = () => show.state().service.layers.flatMap((l) => (l.kind === 'lowerThird' ? [l.content?.title] : l.kind === 'overlay' && l.content?.type === 'message' ? [l.content.text] : []))
    const fixes = firstFixes((await check.run()).findings)
    expect(fixes).toHaveLength(7)
    ok({ type: 'fix_spelling', fixes })
    expect(texts(show)).toEqual([['Amazing Grace', 'sweet sound, how sweet', expect.not.stringMatching('wrech')], ['Other', 'sweet']])
    expect(words()).toEqual(['Welcome', 'Welcome!'])
    expect(show.view().notice).toMatchObject({ undo: true, text: containing('7') })
    ok({ type: 'undo' })
    expect(texts(show)).toEqual(before)
    expect(words()).toEqual(['Welcom', 'Welcom!'])
    ok({ type: 'redo' })
    expect(words()).toEqual(['Welcome', 'Welcome!'])
    expect(texts(show)[0]?.[0]).toBe('Amazing Grace')
  })

  it('leaves Bible text word for word, names and all, and still checks a verse someone has edited', async () => {
    const { ok, show, check } = setUp([])
    ok({ type: 'add_scripture', reference: 'Numbers 21:25-26' })
    const misspelled = async () => (await check.run()).findings.flatMap((f) => (f.kind === 'misspelled' ? [f.title] : []))
    const item = show.state().service.items[0]
    const verse = item?.kind === 'text' ? item.sections[0]?.slides[0] : undefined
    if (!item || !verse) throw new Error('No scripture slide')
    expect(verse.content.lines.join(' ')).toContain('Heshbon')
    expect(await misspelled()).toEqual([])
    ok({ type: 'update_slide', itemId: item.id, slideId: verse.id, lines: ['Heshbon was the citty', ...verse.content.lines.slice(1)] })
    expect(await misspelled()).toEqual(['Heshbon', 'citty'])
    const lines = verse.content.lines.slice(0, -1)
    ok({ type: 'update_slide', itemId: item.id, slideId: verse.id, lines })
    expect(await misspelled()).toEqual([])
    const line = lines.findIndex((text) => text.includes('Heshbon'))
    const place = { at: 'slide' as const, itemId: item.id, slideId: verse.id, line }
    const stale = { place, start: lines[line]?.indexOf('Heshbon') ?? 0, word: 'Heshbon', replacement: 'Hebron' }
    expect(show.act({ type: 'fix_spelling', fixes: [stale] }).ok).toBe(false)
    const after = show.state().service.items[0]
    expect(after?.kind === 'text' && after.sections[0]?.slides[0]?.content.lines).toEqual(lines)
  })

  it('leaves Bible text alone on a duplicated or split slide too', async () => {
    const { ok, show, check } = setUp([])
    ok({ type: 'add_scripture', reference: 'Numbers 21:25-26' })
    const verses = () => {
      const item = show.state().service.items[0]
      const section = item?.kind === 'text' ? item.sections[0] : undefined
      if (!item || !section) throw new Error('No scripture')
      return { item, section, slides: section.slides.map(({ id, content: { lines } }) => ({ id, lines })) }
    }
    const { item, section, slides } = verses()
    const [first] = slides
    const long = first?.lines.find((text) => text.includes('Heshbon'))
    if (!first || !long) throw new Error('No Heshbon')
    const cut = long.indexOf('Heshbon')
    const sections = [{ id: section.id, slides: [...slides, { lines: first.lines }, { lines: [long.slice(cut)] }, { lines: ['Heshbonn stood'] }] }]
    ok({ type: 'edit_slides', itemId: item.id, sections })
    const found = (await check.run()).findings.filter((f) => f.kind === 'misspelled')
    expect(found.map((f) => f.title)).toEqual(['Heshbonn'])
    // An old suggestion for the copy is refused as well.
    const copy = verses().slides[slides.length]
    const line = first.lines.indexOf(long)
    const fix = { place: { at: 'slide' as const, itemId: item.id, slideId: copy?.id ?? '', line }, start: cut, word: 'Heshbon', replacement: 'Hebron' }
    expect(show.act({ type: 'fix_spelling', fixes: [fix] }).ok).toBe(false)
    expect(verses().slides[slides.length]?.lines).toEqual(first.lines)
  })

  it('Undo of a fix puts back only words: a later opacity change stays, and other layers are left alone', async () => {
    const { ok, show, check } = setUp(misspelt())
    ok(MAIN,
      { type: 'set_layer_content', layer: 'lowerThird', content: { title: 'Welcom', subtitle: '' } },
      { type: 'set_layer_content', layer: 'overlay', content: { type: 'message', text: 'Hello', placement: 'chip' } })
    ok({ type: 'fix_spelling', fixes: firstFixes((await check.run()).findings) },
      { type: 'set_layer_opacity', layer: 'lowerThird', opacity: 0.5 }, { type: 'set_layer_opacity', layer: 'overlay', opacity: 0.4 },
      { type: 'undo' })
    const layer = (kind: string) => show.state().service.layers.find((l) => l.kind === kind)
    expect(layer('lowerThird')).toMatchObject({ content: { title: 'Welcom' }, opacity: 0.5 })
    expect(layer('overlay')).toMatchObject({ content: { text: 'Hello' }, opacity: 0.4 })
    ok({ type: 'redo' })
    expect(layer('lowerThird')).toMatchObject({ content: { title: 'Welcome' }, opacity: 0.5 })
  })

  it('a second click on a suggestion cannot append the missing letter twice', async () => {
    const { ok, show, check } = setUp([song('song-1', 'Welcom', [slide('a', 'Welcom!')])])
    const fix = { type: 'fix_spelling' as const, fixes: firstFixes((await check.run()).findings) }
    ok(fix)
    expect(show.act(fix)).toMatchObject({ ok: false })
    expect(texts(show)).toEqual([['Welcome', 'Welcome!']])
  })

  it('leaves the upcoming Stage words and item title in place while fixing later slides', async () => {
    const { ok, check, show } = setUp([
      song('one', 'First', [slide('a', 'First')]),
      song('two', 'Welcom', [slide('b', 'swet'), slide('c', 'swet')]),
    ])
    ok({ ...MAIN, layout: 'stage' }, { type: 'next' }, { type: 'go_live' })
    const fix = () => check.run().then(({ findings }) => ok({ type: 'fix_spelling', fixes: firstFixes(findings) }))
    await fix()
    expect(show.view().screens[0]?.snapshot.stage).toMatchObject({ next: ['swet'], nextItem: 'Welcom' })
    expect(texts(show)[1]).toEqual(['Welcom', 'swet', 'sweet'])
    ok({ type: 'set_stage_fields', screenId: 'screen-1', fields: { next: false, nextItem: false, notes: false, clock: true, countdown: false } })
    await fix()
    expect(texts(show)[1]).toEqual(['Welcome', 'sweet', 'sweet'])
  })

  it('leaves the running countdown title alone until hidden', async () => {
    const { ok, check, show } = setUp([{ kind: 'countdown', id: 'start', title: 'Welcom', mode: 'duration', seconds: 60 }])
    ok(MAIN, { type: 'set_layer_content', layer: 'overlay', content: { type: 'countdown', itemId: 'start' } }, { type: 'go_live' })
    const fix = { type: 'fix_spelling' as const, fixes: firstFixes((await check.run()).findings) }
    expect(show.act(fix)).toMatchObject({ ok: false })
    expect(show.view().items[0]?.title).toBe('Welcom')
    ok({ type: 'clear_layer', layer: 'overlay' }, fix)
    expect(show.view().items[0]?.title).toBe('Welcome')
  })

  it('Undo and Redo never change a spelling on a live lower third', async () => {
    const { ok, check, show } = setUp()
    ok(MAIN, { type: 'set_layer_content', layer: 'lowerThird', content: { title: 'Welcom', subtitle: '' } })
    ok({ type: 'fix_spelling', fixes: firstFixes((await check.run()).findings) }, { type: 'go_live' })
    expect(show.act({ type: 'undo' })).toMatchObject({ ok: false })
    ok({ type: 'end_show' }, { type: 'undo' }, { type: 'go_live' })
    expect(show.act({ type: 'redo' })).toMatchObject({ ok: false })
  })

  it('a fix for words that have changed since is refused and changes nothing', () => {
    const { show } = setUp(misspelt())
    const before = show.state().service
    const at = { at: 'slide' as const, itemId: 'song-1', slideId: 'a', line: 0 }
    for (const fix of [
      { place: at, start: 1, word: 'swet', replacement: 'sweet' },
      { place: { ...at, line: 9 }, start: 0, word: 'swet', replacement: 'sweet' },
      { place: { ...at, itemId: 'nope' }, start: 0, word: 'swet', replacement: 'sweet' },
      { place: { at: 'message' as const }, start: 0, word: 'swet', replacement: 'sweet' },
      { place: { at: 'lowerThird' as const, field: 'title' as const }, start: 0, word: 'swet', replacement: 'sweet' },
    ]) expect(show.act({ type: 'fix_spelling', fixes: [fix] })).toMatchObject({ ok: false })
    expect(show.state().service).toBe(before)
  })

  it('leaves words on a live screen alone and says so; titles and other items are fixed', async () => {
    const { ok, show, check } = setUp(misspelt())
    ok(MAIN, { type: 'go_to_cue', itemId: 'song-1', cueIndex: 0 }, { type: 'set_layer_content', layer: 'lowerThird', content: { title: 'Welcom', subtitle: '' } }, { type: 'go_live' })
    ok({ type: 'fix_spelling', fixes: firstFixes((await check.run()).findings) })
    expect(texts(show)).toEqual([['Amazing Grace', 'swet sound, how swet', 'wrech'], ['Other', 'sweet']])
    const left = firstFixes((await check.run()).findings)
    expect(left).toHaveLength(4)
    expect(show.act({ type: 'fix_spelling', fixes: left })).toMatchObject({ ok: false })
    ok({ type: 'clear_layer', layer: 'lowerThird' }, { type: 'fix_spelling', fixes: left })
    expect(firstFixes((await check.run()).findings)).toHaveLength(3)
  })

  it.each([
    { type: 'fix_spelling' },
    { type: 'fix_spelling', fixes: [{ place: { at: 'elsewhere' }, start: 0, word: 'a', replacement: 'b' }] },
    { type: 'fix_spelling', fixes: [{ place: { at: 'message' }, start: -1, word: 'a', replacement: 'b' }] },
    { type: 'fix_spelling', fixes: [{ place: { at: 'message' }, start: 0, word: '', replacement: 'b' }] },
    { type: 'fix_spelling', fixes: [{ place: { at: 'message' }, start: 0, word: 'a', replacement: 'b\nc' }] },
    { type: 'fix_spelling', fixes: [{ place: { at: 'message' }, start: 0, word: 'a', replacement: ' ' }] },
    { type: 'fix_spelling', fixes: [{ place: { at: 'lowerThird', field: 'x' }, start: 0, word: 'a', replacement: 'b' }] },
    { type: 'fix_spelling', fixes: [{ place: { at: 'slide', itemId: 'song-1', slideId: 'a' }, start: 0, word: 'a', replacement: 'b' }] },
    { type: 'fix_spelling', fixes: [null] },
    { type: 'ignore_word', word: ' ' },
    { type: 'delete_slide', itemId: 'song-1' },
  ])('refuses a malformed action %#', (action) => {
    expect(setUp(misspelt()).show.act(action)).toEqual({ ok: false, error: 'Unknown action.' })
  })

  it('the Check panel cannot delete a slide that is no longer empty', () => {
    const { ok, show } = setUp(misspelt())
    const target = { itemId: 'song-2', slideId: 'c' }
    const { documentId } = show.state()
    ok({ type: 'update_slide', ...target, lines: ['Welcome'] })
    expect(show.act({ type: 'delete_slide', ...target, documentId })).toMatchObject({ ok: false })
    expect(texts(show)[1]).toContain('Welcome')
  })

  it('Delete slide removes an empty slide, and Undo brings it back', async () => {
    const { ok, show, check } = setUp(misspelt())
    ok(MAIN)
    const empty = find((await check.run()).findings, 'empty_slide')
    ok({ type: 'delete_slide', itemId: String(empty?.itemId), slideId: String(empty?.slideId) })
    expect(find((await check.run()).findings, 'empty_slide')).toBeUndefined()
    expect(texts(show)[1]).toEqual(['Other', 'swet'])
    ok({ type: 'undo' })
    expect(find((await check.run()).findings, 'empty_slide')).toBeDefined()
  })

  it('deleting a section\'s last slide takes the section out of the play order; off air a slide that was showing goes', () => {
    const { ok, show } = setUp(misspelt())
    ok(MAIN, { type: 'go_to_cue', itemId: 'song-2', cueIndex: 0 }, { type: 'delete_slide', itemId: 'song-2', slideId: 'b' })
    expect(show.state().service.live).toEqual({ itemId: null, cueIndex: null })
    expect(show.state().service.layers.find((l) => l.kind === 'slide')?.content).toBeNull()
    ok({ type: 'delete_slide', itemId: 'song-2', slideId: 'c' })
    expect(show.state().service.items[1]).toMatchObject({ sections: [], arrangement: [] })
    expect(show.act({ type: 'delete_slide', itemId: 'song-2', slideId: 'c' })).toMatchObject({ ok: false })
  })

  it('off air, deleting the showing slide takes its own picture off the Background layer too', () => {
    const picture = { media: { type: 'media' as const, ref: fileRef('/media/sunrise.png') }, dim: 0 }
    const { ok, show } = setUp([song('song-1', 'Grace', [slide('a', 'Grace'), slide('b', '')])])
    const background = () => show.state().service.layers.find((l) => l.kind === 'background')?.content
    ok(MAIN, { type: 'go_to_cue', itemId: 'song-1', cueIndex: 0 })
    const before = background()
    ok({ type: 'set_slide_background', itemId: 'song-1', slideId: 'b', spec: picture }, { type: 'go_to_cue', itemId: 'song-1', cueIndex: 1 })
    expect(background()).toEqual(picture)
    ok({ type: 'delete_slide', itemId: 'song-1', slideId: 'b' })
    expect(background()).toEqual(before)
  })

  it('keeps the live cue on its slide, and refuses while that item is on air', () => {
    const { ok, show } = setUp([song('song-1', 'Grace', [slide('a'), slide('b', 'Grace')]), clip('/media/a.mp4')])
    ok(MAIN, { type: 'go_to_cue', itemId: 'song-1', cueIndex: 1 }, { type: 'go_live' })
    expect(show.act({ type: 'delete_slide', itemId: 'song-1', slideId: 'a' })).toMatchObject({ ok: false })
    ok({ type: 'end_show' }, { type: 'delete_slide', itemId: 'song-1', slideId: 'a' })
    expect(show.state().service.live).toEqual({ itemId: 'song-1', cueIndex: 0 })
    expect(show.act({ type: 'delete_slide', itemId: 'media-1', slideId: 'media-1-1' })).toMatchObject({ ok: false })
  })
})
