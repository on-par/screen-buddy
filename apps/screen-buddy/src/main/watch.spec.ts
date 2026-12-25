import { createServer, request, type IncomingHttpHeaders } from 'node:http'
import { afterEach, describe, expect, it } from 'vitest'
import type { Action, DisplayInfo } from '../shared/model'
import { FakeDisplays } from './fake-displays'
import { runShow } from './outputs'
import { emptyService } from './songs'
import { loopback, watchServer } from './watch'
import type { Picture } from './watch-pictures'

const display = (id: string, label: string, x: number): DisplayInfo => ({ id, label, bounds: { x, y: 0, width: 1920, height: 1080 } })
/** Where the server under test listens; each start takes a free port. */
let host = ''

interface Reply { status: number; headers: IncomingHttpHeaders; body: string }

/** A raw request, as any device on the network could send. */
function send(path: string, { method = 'GET', headers = {}, body }: { method?: string; headers?: Record<string, string>; body?: string } = {}): Promise<Reply> {
  return new Promise((resolve, reject) => {
    const req = request({ host: '127.0.0.1', port: Number(host.split(':')[1]), path, method, headers: { Host: host, ...headers }, agent: false }, (res) => {
      let text = ''
      res.setEncoding('utf8')
      res.on('data', (chunk: string) => { text += chunk })
      res.on('end', () => resolve({ status: res.statusCode ?? 0, headers: res.headers, body: text }))
    })
    req.on('error', reject)
    req.end(body)
  })
}
const join = (what: unknown, headers: Record<string, string> = {}) =>
  send('/join', { method: 'POST', body: typeof what === 'string' ? what : JSON.stringify(what), headers })
const statusFor = async (headers: Record<string, string>) => (await send('/screens', { headers })).status
const cookieOf = (reply: Reply) => ({ Cookie: reply.headers['set-cookie']?.[0]?.split(';')[0] ?? '' })

let stop: (() => void) | undefined
afterEach(() => { stop?.() })

/** Main (Full), Band (Stage) and Lobby (Full, never opened: no display), with a camera a test can change. */
function setUp() {
  const clock = { now: 1_000_000 }
  const camera = { shot: (screenId: string): Picture | null => ({ jpeg: Buffer.from(`picture of ${screenId}`), isPrivate: screenId === 'screen-2' }) }
  const windows = { open: () => ({ show: () => undefined, close: () => undefined }) }
  const displays = new FakeDisplays([display('1', 'Mac', 0), display('2', 'Projector', 1920), display('3', 'Band', 3840)])
  const control = { getBounds: () => ({ x: 0, y: 0, width: 1440, height: 900 }), setBounds: () => undefined }
  const show = runShow(displays, windows, control, emptyService())
  const act = (...actions: Action[]) => {
    for (const action of actions) expect(show.act(action)).toEqual({ ok: true })
  }
  act(
    { type: 'add_screen', name: 'Main', target: { type: 'display', displayId: '2' } },
    { type: 'add_screen', name: 'Band', layout: 'stage', target: { type: 'display', displayId: '3' } },
  )
  const server = watchServer(show, (id) => Promise.resolve(camera.shot(id)), loopback, () => clock.now)
  const watch = {
    ...server,
    async enable(on: boolean) {
      const status = await server.enable(on)
      host = status.url ?? host
      return status
    },
  }
  stop = () => {
    watch.stop()
    show.stop()
  }
  /** A device that joined with the QR code. */
  const device = async () => cookieOf(await join({ key: watch.status().link?.split('#join=')[1] }))
  /** The picture after the camera has had time to answer. */
  const picture = async (headers: Record<string, string>, id: string, have = '') => {
    await send(`/screens/${id}/picture`, { headers })
    clock.now += 250
    return send(`/screens/${id}/picture?have=${have}`, { headers })
  }
  return { act, camera, clock, device, displays, picture, show, watch }
}

describe('watching from another device', () => {
  it('is off until turned on, and turning it off cuts everyone off and changes the code and key', async () => {
    const { device, watch } = setUp()
    expect(watch.status()).toEqual({ enabled: false, addresses: ['127.0.0.1'], stage: false, watching: 0 })
    const on = await watch.enable(true)
    expect(on).toMatchObject({ enabled: true, url: host, watching: 0 })
    expect(on.code).toMatch(/^\d{6}$/)
    expect(await watch.enable(true)).toEqual(on)
    const headers = await device()
    expect((await send('/screens', { headers })).status).toBe(200)

    expect((await watch.enable(false)).enabled).toBe(false)
    await expect(send('/screens', { headers })).rejects.toThrow()
    const again = await watch.enable(true)
    expect(again.link).not.toBe(on.link)
    expect((await send('/screens', { headers })).status).toBe(401)
  })

  it('shows a stranger the page to join, and nothing about the show', async () => {
    const { watch } = setUp()
    await watch.enable(true)
    const page = await send('/')
    expect(page.status).toBe(200)
    expect(page.headers['content-security-policy']).toContain("default-src 'none'")
    expect(page.body).toContain('6-digit code')
    expect((await send('/page.js')).headers['content-type']).toContain('text/javascript')
    expect((await send('/page.css')).headers['content-type']).toContain('text/css')
    for (const path of ['/screens', '/screens/screen-1/picture', '/other', '/constructor']) {
      expect(await send(path)).toMatchObject({ status: 401, body: '' })
      expect((await send(path, { headers: { Cookie: 'screen_buddy_watch=guess' } })).status).toBe(401)
    }
  })

  it('lets a device in with the code, typed with or without the space, or with the QR key', async () => {
    const { watch } = setUp()
    const { code = '', link = '' } = await watch.enable(true)
    for (const what of [{ code }, { code: `${code.slice(0, 3)} ${code.slice(3)}` }, { key: link.split('#join=')[1] }]) {
      const reply = await join(what)
      expect(reply.status).toBe(204)
      expect(reply.headers['set-cookie']?.[0]).toMatch(/HttpOnly; SameSite=Strict/)
      expect((await send('/screens', { headers: { Cookie: `other=1; ${cookieOf(reply).Cookie}` } })).status).toBe(200)
    }
    expect((await join({ key: 'nope' })).status).toBe(401)
    for (const bad of ['{not json', 'null', '{}', '{"code":123456}']) expect((await join(bad)).status).toBe(400)
    expect((await join('x'.repeat(2_000))).status).toBe(413)
  })

  it('stops code guessing after ten wrong codes in a minute, while the QR code keeps working', async () => {
    const { clock, device, watch } = setUp()
    const { code = '' } = await watch.enable(true)
    const wrong = code === '000000' ? '111111' : '000000'
    for (let i = 0; i < 10; i++) expect((await join({ code: wrong })).status).toBe(401)
    expect((await join({ code })).status).toBe(429)
    expect((await send('/screens', { headers: await device() })).status).toBe(200)
    clock.now += 60_000
    expect((await join({ code })).status).toBe(204)
  })

  it('answers only its own page: no foreign Host or Origin, and no way to send anything but a join', async () => {
    const { device, watch } = setUp()
    const { code } = await watch.enable(true)
    const headers = await device()
    expect((await send('/screens', { headers: { ...headers, Host: 'evil.example' } })).status).toBe(403)
    expect((await join({ code }, { Origin: 'http://evil.example' })).status).toBe(403)
    expect((await join({ code }, { Origin: `http://${host}` })).status).toBe(204)
    expect((await send('/join')).status).toBe(405)
    expect((await send('/screens', { method: 'POST', headers })).status).toBe(405)
    expect((await send('/other', { headers })).status).toBe(404)
  })

  it('lists every screen with what it is doing, and sends the picture of a live one', async () => {
    const { act, camera, device, displays, picture, watch } = setUp()
    await watch.enable(true)
    const headers = await device()
    const list = async () => JSON.parse((await send('/screens', { headers })).body) as unknown
    const band = { id: 'screen-2', name: 'Band', state: 'private', detail: 'Kept private by the operator' }
    expect(await list()).toEqual([{ id: 'screen-1', name: 'Main', state: 'off', detail: 'Not live' }, band])
    expect((await picture(headers, 'screen-1')).status).toBe(404)

    act({ type: 'go_live' })
    expect(await list()).toEqual([{ id: 'screen-1', name: 'Main', state: 'live', detail: '' }, band])
    const first = await picture(headers, 'screen-1')
    expect(first).toMatchObject({ status: 200, body: 'picture of screen-1', headers: { 'content-type': 'image/jpeg' } })
    const have = String(first.headers['x-picture'])
    expect((await picture(headers, 'screen-1', have)).status).toBe(204)
    camera.shot = () => ({ jpeg: Buffer.from('next slide'), isPrivate: false })
    await picture(headers, 'screen-1', have)
    expect((await picture(headers, 'screen-1', have)).body).toBe('next slide')
    expect((await picture(headers, 'screen-9')).status).toBe(404)

    displays.unplug('2')
    expect(await list()).toEqual([{ id: 'screen-1', name: 'Main', state: 'off', detail: 'Display disconnected' }, band])
  })

  it('says when the livestream is stopped', async () => {
    const { act, device, watch } = setUp()
    await watch.enable(true)
    const headers = await device()
    act({ type: 'set_screen_layout', screenId: 'screen-1', layout: 'stream' }, { type: 'go_live' },
      { type: 'set_stream_running', screenId: 'screen-1', running: false })
    expect((await send('/screens', { headers })).body).toContain('"state":"off","detail":"Stopped"')
  })

  it('never passes off an old picture as current', async () => {
    const { act, camera, clock, device, picture, watch } = setUp()
    await watch.enable(true)
    const headers = await device()
    act({ type: 'go_live' })
    expect((await picture(headers, 'screen-1')).status).toBe(200)
    camera.shot = () => null
    clock.now += 3_000
    expect((await picture(headers, 'screen-1')).status).toBe(503)
  })

  it('sends Stage screens only while the operator shares them, even the last private picture of one that became Full', async () => {
    const { act, camera, device, picture, watch } = setUp()
    await watch.enable(true)
    const headers = await device()
    act({ type: 'go_live' })
    expect((await picture(headers, 'screen-2')).status).toBe(404)
    expect(watch.shareStage(true).stage).toBe(true)
    expect(await picture(headers, 'screen-2')).toMatchObject({ status: 200, body: 'picture of screen-2' })
    watch.shareStage(false)
    expect((await picture(headers, 'screen-2')).status).toBe(404)

    act({ type: 'set_screen_layout', screenId: 'screen-2', layout: 'full' })
    expect(await picture(headers, 'screen-2')).toMatchObject({ status: 503, body: '' })
    camera.shot = () => ({ jpeg: Buffer.from('words only'), isPrivate: false })
    await picture(headers, 'screen-2')
    expect((await picture(headers, 'screen-2')).body).toBe('words only')
  })

  it('counts the devices watching now', async () => {
    const { clock, device, watch } = setUp()
    await watch.enable(true)
    await device()
    const headers = await device()
    expect(watch.status().watching).toBe(2)
    clock.now += 4_000
    await send('/screens', { headers })
    clock.now += 1_000
    expect(watch.status().watching).toBe(1)
  })

  it('refuses a device from outside the network, even with the key', async () => {
    const { show } = setUp()
    const elsewhere = watchServer(show, () => Promise.resolve(null), { ...loopback, peersOf: () => (peer) => peer === '10.0.0.9' })
    const { link, url = '' } = await elsewhere.enable(true)
    host = url
    expect(await join({ key: link?.split('#join=')[1] })).toMatchObject({ status: 403, body: '', headers: { connection: 'close' } })
    expect((await send('/')).status).toBe(403)
    elsewhere.stop()
  })

  it('makes room for a new device by dropping the one that has been quiet longest', async () => {
    const { clock, device, watch } = setUp()
    await watch.enable(true)
    const first = await device()
    clock.now += 1
    const quiet = await device()
    clock.now += 1
    expect(await statusFor(first)).toBe(200)
    for (let i = 0; i < 199; i++) await device()
    expect(await statusFor(quiet)).toBe(401)
    expect(await statusFor(first)).toBe(200)
  })

  it('answers a broken address and carries on', async () => {
    const { watch } = setUp()
    await watch.enable(true)
    expect((await send('//')).status).toBe(400)
    expect((await send('/')).status).toBe(200)
  })

  it('says so when it cannot start, and starts once it can', async () => {
    const { show } = setUp()
    const other = createServer()
    await new Promise<void>((done) => { other.listen(0, '127.0.0.1', done) })
    const bound = other.address()
    const port = typeof bound === 'object' && bound ? bound.port : 0
    const taken = watchServer(show, () => Promise.resolve(null), { ...loopback, port })
    expect((await taken.enable(true, '8.8.8.8')).error).toContain('not on a network')
    const refused = await taken.enable(true)
    expect(refused.enabled).toBe(false)
    expect(refused.error).toContain('Could not start')
    await new Promise((done) => { other.close(done) })
    expect((await taken.enable(true)).url).toBe(`127.0.0.1:${port}`)
    taken.stop()
  })

  it('says so when the Mac moves to another network', async () => {
    const { show } = setUp()
    const addresses = ['127.0.0.1']
    const moving = watchServer(show, () => Promise.resolve(null), { ...loopback, addresses: () => addresses })
    expect((await moving.enable(true)).error).toBeUndefined()
    addresses[0] = '10.0.0.9'
    expect(moving.status().error).toContain('network changed')
    moving.stop()
  })
})
