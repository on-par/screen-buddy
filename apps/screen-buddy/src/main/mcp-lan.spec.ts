import { spawn } from 'node:child_process'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { Agent, request } from 'node:https'
import { request as plainRequest } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createInterface } from 'node:readline'
import { connect } from 'node:tls'
import { afterEach, describe, expect, it } from 'vitest'
import type { DisplayInfo } from '../shared/model'
import { FakeDisplays } from './fake-displays'
import { controlMcp } from './mcp'
import { lanAddresses } from './mcp-lan'
import { runShow } from './outputs'
import { emptyService } from './songs'

const laptop: DisplayInfo = { id: '1', label: 'Built-in', bounds: { x: 0, y: 0, width: 1512, height: 982 } }
const PING = { jsonrpc: '2.0', id: 1, method: 'ping' }
const ADD_SONG = {
  jsonrpc: '2.0', id: 2, method: 'tools/call',
  params: { name: 'add_song_from_lyrics', arguments: { title: 'Amazing Grace', lyrics: 'Amazing grace, how sweet the sound', linesPerSlide: 2 } },
}

function setUp() {
  const windows = { open: () => ({ show: () => undefined, close: () => undefined }) }
  const control = { getBounds: () => ({ x: 10, y: 10, width: 1440, height: 900 }), setBounds: () => undefined }
  const show = runShow(new FakeDisplays([laptop]), windows, control, emptyService())
  const mcp = controlMcp(show, () => Promise.reject(new Error('unused')), '1.2.3')
  cleanUp.push(() => mcp.stop(), () => show.stop())
  return { mcp, titles: () => show.state().service.items.map((i) => i.title) }
}

/** What the operator copies to the other computer. */
interface Connection { url: string; certificate: string; token: string }

const connection = (mcp: ReturnType<typeof controlMcp>): Connection => ({
  url: String(mcp.credential('url')), certificate: String(mcp.credential('certificate')), token: String(mcp.credential('token')),
})

interface Options { headers?: Record<string, string>; agent?: Agent; localAddress?: string; trust?: string | null }

/** Posts as another computer would: it trusts only the certificate it was given. Resolves to the status and the answer. */
function post(to: Connection, message: unknown, { headers, agent, localAddress, trust = to.certificate }: Options = {}) {
  return new Promise<{ status: number | undefined; body: string }>((resolve, reject) => {
    const req = request(to.url, {
      method: 'POST',
      agent: agent ?? false,
      ...(trust !== null && { ca: trust }),
      ...(localAddress && { localAddress }),
      // Node checks the certificate against a faked Host header; a client that fakes one would not.
      ...(headers?.['Host'] && { checkServerIdentity: () => undefined }),
      headers: { Authorization: `Bearer ${to.token}`, 'Content-Type': 'application/json', ...headers },
    }, (res) => {
      let body = ''
      res.setEncoding('utf8')
      res.on('data', (chunk: string) => { body += chunk })
      res.on('error', reject)
      res.on('end', () => resolve({ status: res.statusCode, body }))
    })
    req.on('error', reject)
    req.end(JSON.stringify(message))
  })
}

const cleanUp: (() => unknown)[] = []
afterEach(() => {
  for (const undo of cleanUp.splice(0)) undo()
})

const address = lanAddresses()[0]?.address ?? ''

it('CI runs the LAN tests: its machine has a private network address', () => {
  // Without one the tests below skip, which is fine on a laptop with no network but must not pass unseen in CI.
  if (process.env['CI']) expect(address).not.toBe('')
})

it('refuses an address that is not one of this computer’s private ones, and stays off', async () => {
  const { mcp } = setUp()
  for (const other of ['8.8.8.8', '0.0.0.0', '127.0.0.1', 'localhost', '']) {
    expect(await mcp.enable(true, other)).toMatchObject({ enabled: false, error: 'Choose an available private network address.' })
  }
  expect(mcp.credential('connection')).toBeUndefined()
})

describe.skipIf(!address)('MCP on the local network', () => {
  it('answers over HTTPS a client that trusts the session certificate, whose fingerprint the operator sees', async () => {
    const { mcp, titles } = setUp()
    const status = await mcp.enable(true, address)
    expect(status).toMatchObject({ enabled: true, url: `https://${address}:7412/mcp` })
    const to = connection(mcp)

    expect(await post(to, PING)).toEqual({ status: 200, body: JSON.stringify({ jsonrpc: '2.0', id: 1, result: {} }) })
    expect((await post(to, ADD_SONG)).status).toBe(200)
    expect(titles()).toEqual(['Amazing Grace'])

    const served = await new Promise<string>((resolve, reject) => {
      const socket = connect({ host: address, port: 7412, ca: to.certificate }, () => {
        resolve(socket.getPeerCertificate().fingerprint256)
        socket.destroy()
      })
      socket.on('error', reject)
    })
    expect(status.fingerprint).toBe(served)
  })

  it('a client without the certificate, or using plain HTTP, never gets an answer', async () => {
    const { mcp, titles } = setUp()
    await mcp.enable(true, address)
    const to = connection(mcp)

    await expect(post(to, ADD_SONG, { trust: null })).rejects.toMatchObject({ code: 'DEPTH_ZERO_SELF_SIGNED_CERT' })
    await expect(new Promise((resolve, reject) => {
      plainRequest(to.url.replace('https:', 'http:'), { method: 'POST', agent: false, headers: { Authorization: `Bearer ${to.token}` } }, resolve)
        .on('error', reject).end(JSON.stringify(ADD_SONG))
    })).rejects.toThrow()
    expect(titles()).toEqual([])
  })

  it('refuses a missing or wrong token, and a foreign Host or Origin, without touching the show', async () => {
    const { mcp, titles } = setUp()
    await mcp.enable(true, address)
    const to = connection(mcp)

    expect((await post(to, ADD_SONG, { headers: { Authorization: '' } })).status).toBe(401)
    expect((await post({ ...to, token: `${to.token.slice(1)}x` }, ADD_SONG)).status).toBe(401)
    expect((await post(to, ADD_SONG, { headers: { Host: 'evil.example:7412' } })).status).toBe(403)
    expect((await post(to, ADD_SONG, { headers: { Origin: 'https://evil.example' } })).status).toBe(403)
    expect(titles()).toEqual([])
  })

  // Only Linux is known to let a client call a network address from the loopback one, which stands in for another network.
  it.runIf(process.platform === 'linux')('refuses a caller from outside the chosen network, even with the right token', async () => {
    const { mcp, titles } = setUp()
    await mcp.enable(true, address)

    expect((await post(connection(mcp), ADD_SONG, { localAddress: '127.0.0.1' })).status).toBe(403)
    expect(titles()).toEqual([])
  })

  it('turning it off drops connected clients, refuses new ones and withdraws every credential', async () => {
    const { mcp, titles } = setUp()
    await mcp.enable(true, address)
    const to = connection(mcp)
    const agent = new Agent({ keepAlive: true, maxSockets: 1 })
    cleanUp.push(() => agent.destroy())
    expect((await post(to, PING, { agent })).status).toBe(200)

    expect(mcp.stop()).toMatchObject({ enabled: false })

    await expect(post(to, ADD_SONG, { agent })).rejects.toThrow()
    await expect(post(to, ADD_SONG)).rejects.toMatchObject({ code: 'ECONNREFUSED' })
    expect(titles()).toEqual([])
    for (const field of ['url', 'token', 'certificate', 'connection']) expect(mcp.credential(field)).toBeUndefined()
    expect(mcp.status()).not.toHaveProperty('fingerprint')
  })

  it('a command still arriving when it is turned off never reaches the show', async () => {
    const { mcp, titles } = setUp()
    await mcp.enable(true, address)
    const to = connection(mcp)
    const body = JSON.stringify(ADD_SONG)
    const ended = new Promise<string>((resolve) => {
      const req = request(to.url, {
        method: 'POST', agent: false, ca: to.certificate,
        // The server says "go on" once it has accepted the request, so the first half is certainly in.
        headers: { Authorization: `Bearer ${to.token}`, 'Content-Type': 'application/json', Expect: '100-continue' },
      }, () => resolve('answered'))
      req.on('error', () => resolve('dropped'))
      req.on('continue', () => {
        req.write(body.slice(0, 40), () => {
          mcp.stop()
          req.end(body.slice(40))
        })
      })
      req.flushHeaders()
    })

    expect(await ended).toBe('dropped')
    expect(titles()).toEqual([])
  })

  it('turned off while it is still starting, it stays off', async () => {
    const { mcp } = setUp()
    const starting = mcp.enable(true, address)
    mcp.stop()

    expect((await starting).enabled).toBe(false)
    expect(mcp.status().enabled).toBe(false)
    expect(mcp.credential('connection')).toBeUndefined()
  })

  it('turned on again, it has a new certificate and token, and the old ones no longer work', async () => {
    const { mcp } = setUp()
    const first = await mcp.enable(true, address)
    const old = connection(mcp)
    mcp.stop()
    const second = await mcp.enable(true, address)
    const now = connection(mcp)

    expect(second.enabled).toBe(true)
    expect(second.fingerprint).not.toBe(first.fingerprint)
    await expect(post(old, PING)).rejects.toThrow()
    expect((await post({ ...now, token: old.token }, PING)).status).toBe(401)
    expect((await post(now, PING)).status).toBe(200)
  })

  it('the stdio adapter works from the copied connection file, and says so when access is turned off', async () => {
    const { mcp, titles } = setUp()
    await mcp.enable(true, address)
    const file = join(mkdtempSync(join(tmpdir(), 'screen-buddy-lan-')), 'connection.json')
    writeFileSync(file, String(mcp.credential('connection')), { mode: 0o600 })
    const adapter = spawn(process.execPath, [join(import.meta.dirname, 'screen-buddy-mcp.ts'), file], { stdio: ['pipe', 'pipe', 'ignore'] })
    cleanUp.push(() => adapter.kill())
    const answers = createInterface({ input: adapter.stdout })[Symbol.asyncIterator]()
    const ask = async (message: unknown): Promise<unknown> => {
      adapter.stdin.write(`${JSON.stringify(message)}\n`)
      return JSON.parse(String((await answers.next()).value))
    }

    expect(await ask(PING)).toEqual({ jsonrpc: '2.0', id: 1, result: {} })
    expect(await ask(ADD_SONG)).toMatchObject({ id: 2, result: { content: [{ type: 'text' }] } })
    expect(titles()).toEqual(['Amazing Grace'])

    mcp.stop()
    expect(await ask({ ...ADD_SONG, id: 3 })).toMatchObject({ id: 3, error: { code: -32000 } })
    expect(titles()).toEqual(['Amazing Grace'])
  })
})
