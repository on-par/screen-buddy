import { request } from 'node:http'
import { afterEach, describe, expect, it } from 'vitest'
import { fileRef } from '../shared/media'
import type { DisplayInfo } from '../shared/model'
import { serviceCheck } from './check-service'
import { bundledDictionary } from './dictionaries'
import { FakeDisplays } from './fake-displays'
import { controlMcp } from './mcp'
import { runShow } from './outputs'
import { readServiceFile } from './service-session'
import { emptyService } from './songs'
import { runSpelling } from './spelling'

const laptop: DisplayInfo = { id: '1', label: 'Built-in', bounds: { x: 0, y: 0, width: 1512, height: 982 } }

const offs: (() => void)[] = []

function setUp() {
  const windows = { open: () => ({ show: () => undefined, close: () => undefined }) }
  const control = { getBounds: () => ({ x: 10, y: 10, width: 1440, height: 900 }), setBounds: () => undefined }
  const show = runShow(new FakeDisplays([laptop]), windows, control, emptyService(), () => 1_000, {}, [], [], readServiceFile)
  const store = { load: () => ({ enabled: true, language: null, churchWords: true, words: [] }), save: () => undefined }
  const spelling = runSpelling(bundledDictionary, store, 'en-US', () => ({ documentId: show.state().documentId, ignoredWords: [] }))
  const missing = { file: fileRef('/Users/someone/Private/intro.mp4'), uses: ['intro'], status: 'missing' as const }
  const check = serviceCheck(show, spelling, { media: () => Promise.resolve([missing]), tooLong: (slides) => Promise.resolve(slides.map(() => false)), fontsMissing: (families) => Promise.resolve(families.map(() => false)) })
  offs.push(() => check.stop(), () => show.stop())
  return { show, check, mcp: controlMcp(show, () => check.run(), '1.2.3') }
}

interface Reply { status: number; body: string }

/** A raw HTTP request, so a test can send any Host, Origin or token, as another program on the network could. */
function send(headers: Record<string, string>, body: unknown, method = 'POST', path = '/mcp'): Promise<Reply> {
  return new Promise((resolve, reject) => {
    const req = request({ host: '127.0.0.1', port: 7412, path, method, headers, agent: false }, (res) => {
      let text = ''
      res.setEncoding('utf8')
      res.on('data', (chunk: string) => { text += chunk })
      res.on('end', () => resolve({ status: res.statusCode ?? 0, body: text }))
    })
    req.on('error', reject)
    req.end(body === undefined ? undefined : JSON.stringify(body))
  })
}

const call = (id: number, name: string, args: Record<string, unknown> = {}) =>
  ({ jsonrpc: '2.0', id, method: 'tools/call', params: { name, arguments: args } })

/** The text of a tool's answer, wherever the envelope keeps it. */
function resultText(reply: unknown): string {
  const texts: string[] = []
  JSON.stringify(reply, (key, value: unknown) => {
    if (key === 'text' && typeof value === 'string') texts.push(value)
    return value
  })
  return texts.join('')
}

let stop: (() => unknown) | undefined
afterEach(() => {
  stop?.()
  for (const off of offs.splice(0)) off()
})

describe('local MCP', () => {
  it('is off until enabled, and hands out no credentials while off', () => {
    const { mcp } = setUp()
    expect(mcp.status().enabled).toBe(false)
    expect(mcp.credential('token')).toBeUndefined()
  })

  it('answers only a caller with the session token, the right Host and no foreign Origin', async () => {
    const { mcp } = setUp()
    stop = mcp.stop
    expect(await mcp.enable(true)).toMatchObject({ enabled: true, url: 'http://127.0.0.1:7412/mcp' })
    const token = String(mcp.credential('token'))
    const good = { Host: '127.0.0.1:7412', Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }
    const ping = { jsonrpc: '2.0', id: 1, method: 'ping' }

    expect((await send({ ...good, Authorization: '' }, ping)).status).toBe(401)
    expect((await send({ ...good, Authorization: `Bearer ${token.slice(1)}x` }, ping)).status).toBe(401)
    // DNS rebinding: a web page that renamed itself to this address still sends its own Host or Origin.
    expect((await send({ ...good, Host: 'evil.example:7412' }, ping)).status).toBe(403)
    expect((await send({ ...good, Origin: 'https://evil.example' }, ping)).status).toBe(403)
    expect((await send(good, ping, 'GET')).status).toBe(405)
    expect((await send(good, ping, 'POST', '/other')).status).toBe(404)
    expect((await send({ ...good, 'Content-Type': 'text/plain' }, ping)).status).toBe(415)

    const ok = await send(good, ping)
    expect(ok.status).toBe(200)
    expect(JSON.parse(ok.body)).toEqual({ jsonrpc: '2.0', id: 1, result: {} })
  })

  it('tells a client the version of the app it talks to', async () => {
    const { mcp } = setUp()
    stop = mcp.stop
    await mcp.enable(true)
    const headers = { Host: '127.0.0.1:7412', Authorization: `Bearer ${String(mcp.credential('token'))}`, 'Content-Type': 'application/json' }
    const hello = await send(headers, { jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-11-25' } })
    expect(JSON.parse(hello.body)).toMatchObject({ result: { serverInfo: { name: 'screen-buddy', version: '1.2.3' } } })
  })

  it('plans a service in sections, fills an empty slot and moves items, with nothing going live', async () => {
    const { mcp, show } = setUp()
    stop = mcp.stop
    await mcp.enable(true)
    const headers = { Host: '127.0.0.1:7412', Authorization: `Bearer ${String(mcp.credential('token'))}`, 'Content-Type': 'application/json' }
    const run = async (name: string, args: Record<string, unknown> = {}): Promise<unknown> => {
      let text = ''
      JSON.parse((await send(headers, call(1, name, args))).body, (key, value: unknown) => {
        if (key === 'text') text = String(value)
        return value
      })
      const answer: unknown = JSON.parse(text)
      return answer
    }
    expect(await run('add_section', { name: 'Worship' })).toEqual({ sectionId: 'group-1' })
    expect(await run('add_empty_slot', { title: 'Opening song' })).toEqual({ itemId: 'slot-1' })
    expect(await run('add_section', { name: 'Response' })).toEqual({ sectionId: 'group-2' })
    expect(await run('select_item', { itemId: 'slot-1' })).toEqual({ ok: true })
    const itemId = 'song-1'
    expect(await run('add_song_from_lyrics', { title: 'Grace', lyrics: 'Amazing', linesPerSlide: 2 })).toEqual({ itemId })
    const sections = [{ sectionId: 'group-1', name: 'Worship' }, { sectionId: 'group-2', name: 'Response' }]
    expect(await run('get_show')).toMatchObject({ sections, items: [{ itemId, title: 'Grace', sectionId: 'group-1' }] })
    expect(await run('move_to_section', { itemId, sectionId: 'group-2' })).toEqual({ ok: true })
    expect(await run('get_show')).toMatchObject({ items: [{ itemId, sectionId: 'group-2' }], live: { itemId: null } })
    expect(show.state().service.items).toHaveLength(1)
    expect((await send(headers, call(1, 'move_to_section', { itemId, sectionId: 'gone' }))).body).toContain('No such section.')
  })

  it('runs tools against the show, never from a notification, and stops answering once turned off', async () => {
    const { show, mcp } = setUp()
    stop = mcp.stop
    await mcp.enable(true)
    const headers = { Host: '127.0.0.1:7412', Authorization: `Bearer ${String(mcp.credential('token'))}`, 'Content-Type': 'application/json' }
    const song = { title: 'Amazing Grace', lyrics: 'Amazing grace, how sweet the sound\nThat saved a wretch like me', linesPerSlide: 2 }

    const notification = { jsonrpc: '2.0', method: 'tools/call', params: { name: 'add_song_from_lyrics', arguments: song } }
    expect((await send(headers, notification)).status).toBe(202)
    expect(show.state().service.items).toHaveLength(0)

    const added = await send(headers, call(2, 'add_song_from_lyrics', song))
    expect(JSON.parse(added.body)).toMatchObject({ id: 2, result: { content: [{ type: 'text' }] } })
    expect(added.body).not.toContain('isError')
    expect(show.state().service.items.map((i) => i.title)).toEqual(['Amazing Grace'])

    expect(JSON.parse((await send(headers, call(3, 'delete_everything'))).body)).toMatchObject({ error: { code: -32602 } })
    expect(JSON.parse((await send(headers, { jsonrpc: '2.0', id: 4, method: 'nope' })).body)).toMatchObject({ error: { code: -32601 } })
    expect((await send(headers, '{not json')).status).toBe(400)

    expect(mcp.stop().enabled).toBe(false)
    expect(mcp.credential('token')).toBeUndefined()
    await expect(send(headers, { jsonrpc: '2.0', id: 5, method: 'ping' })).rejects.toThrow()
  })

  it('check_service lists what the Check panel lists, changes nothing, and names no file paths (AC 82)', async () => {
    const { show, check, mcp } = setUp()
    stop = mcp.stop
    await mcp.enable(true)
    const headers = { Host: '127.0.0.1:7412', Authorization: `Bearer ${String(mcp.credential('token'))}`, 'Content-Type': 'application/json' }
    show.act({ type: 'add_song_from_lyrics', title: 'Amazing Grace', lyrics: 'How swet the sound', linesPerSlide: 2 })
    const before = show.state()

    expect((await send(headers, { jsonrpc: '2.0', id: 1, method: 'tools/list' })).body).toContain('"check_service"')
    const { body } = await send(headers, call(2, 'check_service'))
    const reply: unknown = JSON.parse(body)
    expect(reply).toMatchObject({ result: { content: [{ type: 'text' }] } })
    const text = resultText(reply)
    const found: unknown = JSON.parse(text)
    expect(found).toMatchObject({
      clear: false,
      spellingUnavailable: null,
      findings: [
        { group: 'fix', kind: 'media_missing' },
        { group: 'spelling', kind: 'misspelled', word: 'swet', suggestions: ['sweet', 'stet', 'suet', 'swot', 'wet'] },
        { group: 'look', kind: 'no_screens' },
      ],
    })
    expect(found).toMatchObject({ findings: check.view().findings.map(({ kind, title, location }) => ({ kind, title, location })) })
    expect(text).not.toContain('/Users/')
    expect(show.state()).toBe(before)
    expect((await send(headers, call(3, 'check_service', { fix: true }))).body).toContain('isError')
  })

  it('previews scripture without changing the service, adds it, and answers a wrong reference', async () => {
    const { show, mcp } = setUp()
    stop = mcp.stop
    await mcp.enable(true)
    const headers = { Host: '127.0.0.1:7412', Authorization: `Bearer ${String(mcp.credential('token'))}`, 'Content-Type': 'application/json' }

    const preview = await send(headers, call(1, 'preview_scripture', { reference: 'John 3:16' }))
    expect(preview.body).toContain('For God so loved the world')
    expect(preview.body).toContain('John 3:16 (BSB)')
    expect(show.state().service.items).toHaveLength(0)

    const added = await send(headers, call(2, 'add_scripture', { reference: 'John 3:16' }))
    expect(added.body).not.toContain('isError')
    expect(show.view().items.map((i) => i.title)).toEqual(['John 3:16 (BSB)'])
    expect(show.view().live).toBeNull()

    for (const name of ['preview_scripture', 'add_scripture']) {
      expect(JSON.parse((await send(headers, call(3, name, { reference: 'John 3:99' }))).body)).toMatchObject({
        result: { isError: true, content: [{ text: 'John 3 has 36 verses.' }] },
      })
    }
    expect(show.state().service.items).toHaveLength(1)
  })
})
