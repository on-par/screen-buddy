import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { amazingGraceService } from '../main/amazing-grace.fixture'
import { cuesOf } from '../main/cues'
import { CATALOG, computeCapabilities } from './catalog'
import {
  CAPABILITIES, CONTROL_API_MAJOR, CONTROL_API_VERSION, CONTROL_ERROR_CODES, CONTROL_ERROR_STATUS, CONTROL_PORT, isActionRequest,
  isPairRequest, isTokenScope, isUpdateSlideTextArgs, TOKEN_SCOPES, WATCH_PORT,
} from './control-api'
import { FIXTURES } from './control-api.fixture'
import { MCP_URL } from './mcp'

const mac = resolve(import.meta.dirname, 'control-fixtures')
const ios = resolve(import.meta.dirname, '../../../screen-buddy-ios/Packages/ScreenBuddyCore/Tests/ScreenBuddyCoreTests/Fixtures')
const names = Object.keys(FIXTURES).toSorted()
const golden = Object.entries(FIXTURES)

if (process.env['UPDATE_CONTROL_FIXTURES']) {
  for (const folder of [mac, ios]) {
    mkdirSync(folder, { recursive: true })
    for (const [name, value] of golden) writeFileSync(join(folder, name), JSON.stringify(value, null, 2) + '\n')
  }
}

describe('the golden files', () => {
  it('are the same files, byte for byte, for the Mac and for the iPad app', () => {
    expect(readdirSync(mac).toSorted()).toEqual(names)
    expect(readdirSync(ios).toSorted()).toEqual(names)
    for (const name of names) expect(readFileSync(join(ios, name)).equals(readFileSync(join(mac, name))), name).toBe(true)
  })

  it.each(golden)('%s holds exactly the typed value', (name, value) => {
    expect(JSON.parse(readFileSync(join(mac, name), 'utf8'))).toStrictEqual(value)
  })

  it('show a real song: the ids and words the show gives its slides', () => {
    const [song] = amazingGraceService().items
    const outline = FIXTURES['service-outline.json'].items.find((item) => item.id === song?.id)
    const real = (song ? cuesOf(song) : []).slice(0, 2).map(({ cueIndex, slide, sectionName }) => ({
      cueIndex, slideId: slide.id, section: sectionName, lines: slide.content.type === 'text' ? slide.content.lines : [],
    }))
    expect(outline?.cues.map(({ cueIndex, slideId, section, lines }) => ({ cueIndex, slideId, section, lines }))).toEqual(real)
  })

  it('offer editing on song and text slides only', () => {
    for (const item of FIXTURES['service-outline.json'].items) {
      for (const cue of item.cues) expect(cue.edit !== undefined, cue.slideId).toBe(item.kind === 'song' || item.kind === 'text')
    }
  })

  it('keep the picture of every Stage screen private', () => {
    const screens = [...FIXTURES['control-state.json'].screens, ...FIXTURES['ws-state.json'].data.screens]
    expect(screens.map(({ layout, preview }) => [layout, preview])).toEqual([['full', 'live'], ['stage', 'private'], ['stream', 'off'], ['full', 'off']])
  })

  it('never carry a file path or a media URL', () => {
    for (const name of names) expect(readFileSync(join(mac, name), 'utf8')).not.toMatch(/sb-media|file:|"(path|url)"/)
  })

  it('hold requests the Mac accepts', () => {
    expect(isPairRequest(FIXTURES['pair-request.json'])).toBe(true)
    expect(isActionRequest(FIXTURES['action-request.json'])).toBe(true)
    expect(isActionRequest(FIXTURES['update-slide-text-request.json'])).toBe(true)
    expect(isUpdateSlideTextArgs(FIXTURES['update-slide-text-request.json'].args)).toBe(true)
  })
})

describe('the frozen constants', () => {
  it('share the MCP port and leave Watch its own', () => {
    expect(Number(new URL(MCP_URL).port)).toBe(CONTROL_PORT)
    expect(CONTROL_PORT).toBe(7412)
    expect(WATCH_PORT).toBe(7413)
  })

  it('name version 1.1 of major version 1', () => {
    expect([CONTROL_API_MAJOR, CONTROL_API_VERSION]).toEqual([1, '1.1'])
  })

  it('have three scopes, and capabilities that all belong to an action but `stream`, which the Mac keeps', () => {
    expect(TOKEN_SCOPES).toEqual(['read', 'live', 'edit'])
    expect(['live', 'admin', 3, null].map(isTokenScope)).toEqual([true, false, false, false])
    expect(new Set(Object.values(CATALOG).flatMap((spec) => spec.capability ?? []))).toEqual(new Set(CAPABILITIES.filter((capability) => capability !== 'stream')))
    expect(Object.keys(computeCapabilities(() => true))).toEqual([...CAPABILITIES])
  })

  it('answer each error code with an HTTP error', () => {
    expect(Object.keys(CONTROL_ERROR_STATUS).toSorted()).toEqual([...CONTROL_ERROR_CODES].toSorted())
    expect(CONTROL_ERROR_STATUS.stale_slide).toBe(409)
    for (const status of Object.values(CONTROL_ERROR_STATUS)) expect(status).toBeGreaterThanOrEqual(400)
  })
})

describe('what a device may send', () => {
  it('pairs with six digits and a name', () => {
    const good = { code: '012345', deviceName: 'iPad' }
    expect(isPairRequest(good)).toBe(true)
    // From a newer app: a scope this Mac does not know must not stop it from pairing.
    expect(isPairRequest({ ...good, scopes: ['live', 'later'] })).toBe(true)
    for (const bad of [
      null, [], 'x', { ...good, code: 12345 }, { ...good, code: '12345' }, { ...good, code: '0123456' }, { ...good, deviceName: ' ' },
      { ...good, deviceName: 'x'.repeat(101) }, { code: '012345' }, { ...good, scopes: 'live' }, { ...good, scopes: ['live', 4] },
    ]) expect(isPairRequest(bad), JSON.stringify(bad)).toBe(false)
  })

  it('acts with a command id, a revision and its arguments', () => {
    const good = { commandId: 'a', baseRevision: 0, args: {} }
    expect(isActionRequest(good)).toBe(true)
    for (const bad of [
      undefined, { ...good, commandId: '' }, { ...good, baseRevision: -1 }, { ...good, baseRevision: 1.5 }, { ...good, baseRevision: '4' },
      { ...good, args: [] }, { ...good, args: null }, { commandId: 'a', baseRevision: 0 },
    ]) expect(isActionRequest(bad), JSON.stringify(bad)).toBe(false)
  })

  it('edits one slide, line by line, from the words it saw', () => {
    const good = { itemId: 'song-1', slideId: 'song-1-s1-1', lines: ['One', 'Two'], stateRevision: 'abc' }
    expect(isUpdateSlideTextArgs(good)).toBe(true)
    for (const bad of [
      null, { ...good, itemId: 1 }, { ...good, slideId: '' }, { ...good, lines: 'One' }, { ...good, lines: [1] },
      { ...good, lines: ['One\nTwo'] }, { ...good, lines: ['One\rTwo'] }, { ...good, stateRevision: undefined },
    ]) expect(isUpdateSlideTextArgs(bad), JSON.stringify(bad)).toBe(false)
  })
})
