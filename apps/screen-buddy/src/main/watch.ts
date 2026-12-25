// Watching the screens from a phone or laptop on the same network: a small web page with live pictures.
// It is view-only and has its own port and keys, so nothing here can reach the show's controls (mcp.ts).
// Plain HTTP on purpose: a self-signed certificate would greet every volunteer with a security warning (ADR-006).
import { randomBytes, randomInt, timingSafeEqual } from 'node:crypto'
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http'
import type { Screen } from '../shared/model'
import { WATCH_PORT, type WatchedScreen, type WatchStatus } from '../shared/watch'
import { warn } from '../shared/warn'
import page from '../renderer/watch/index.html?raw'
import css from '../renderer/watch/page.css?raw'
import script from '../renderer/watch/page.js?raw'
import { lanAddresses, subnetFor } from './mcp-lan'
import type { Show } from './outputs'
import { statusOf, type ShowState } from './show'
import { watchPictures, type Capture } from './watch-pictures'

/** Which addresses this Mac can be watched on, and which devices are on the same network as one of them. */
export interface WatchNetwork {
  /** 0 takes any free port. */
  port: number
  addresses(): string[]
  peersOf(address: string): ((peer: string) => boolean) | undefined
}

const lan: WatchNetwork = {
  port: WATCH_PORT,
  addresses: () => lanAddresses().map((entry) => entry.address),
  peersOf: subnetFor,
}
/** This Mac only, for tests. */
export const loopback: WatchNetwork = {
  port: 0,
  addresses: () => ['127.0.0.1'],
  peersOf: (address) => (address === '127.0.0.1' ? (peer) => peer === '127.0.0.1' : undefined),
}

const COOKIE = 'screen_buddy_watch'
const MINUTE = 60_000
/** Wrong codes allowed in a minute, from all devices together: a six-digit code can't be guessed in a service's time. */
const WRONG_CODES = 10
/** A device counts as watching for this long after it last asked for something. */
const WATCHING = 5_000
const MOST_DEVICES = 200

const FILES: Record<string, { type: string; body: string }> = {
  '/': { type: 'text/html; charset=utf-8', body: page },
  '/page.css': { type: 'text/css; charset=utf-8', body: css },
  '/page.js': { type: 'text/javascript; charset=utf-8', body: script },
}
const HEADERS = {
  'Cache-Control': 'no-store',
  'Content-Security-Policy': "default-src 'none'; script-src 'self'; style-src 'self'; img-src blob:; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
  'Referrer-Policy': 'no-referrer',
  'X-Content-Type-Options': 'nosniff',
}

const DETAIL: Record<ReturnType<typeof statusOf>, string> = {
  live: '',
  stopped: 'Stopped',
  ready: 'Not live',
  opening: 'Opening',
  lost: 'Display disconnected',
  missing: 'Display not found',
  error: 'Could not open',
}

function watched(screen: Screen, state: ShowState, stage: boolean): WatchedScreen {
  const { id, name } = screen
  if (screen.layout === 'stage' && !stage) return { id, name, state: 'private', detail: 'Kept private by the operator' }
  const status = statusOf(screen, state)
  return { id, name, state: status === 'live' ? 'live' : 'off', detail: DETAIL[status] }
}

const same = (given: string, secret: string): boolean => {
  const [a, b] = [Buffer.from(given), Buffer.from(secret)]
  return a.length === b.length && timingSafeEqual(a, b)
}

function answer(res: ServerResponse, code: number, body?: string | Buffer, headers: Record<string, string> = {}): void {
  res.writeHead(code, { ...HEADERS, ...headers }).end(body)
}

/** The code or key a device sent to join, or null when it sent anything else. */
function joining(body: string): { code: string } | { key: string } | null {
  try {
    const sent: unknown = JSON.parse(body)
    if (typeof sent !== 'object' || sent === null) return null
    if ('key' in sent && typeof sent.key === 'string') return { key: sent.key }
    if ('code' in sent && typeof sent.code === 'string') return { code: sent.code.replace(/\s/g, '') }
  } catch (error) {
    warn('watch-join', error)
  }
  return null
}

interface Session {
  server: Server
  address: string
  /** The address and port devices open. Known once the server is listening. */
  host: string
  key: string
  code: string
  /** Each device that joined, by its cookie, and when it last asked for something. */
  devices: Map<string, number>
  wrong: number[]
}

export function watchServer(show: Show, capture: Capture, network: WatchNetwork = lan, now: () => number = Date.now) {
  let session: Session | undefined
  let stage = false

  function join(active: Session, req: IncomingMessage, res: ServerResponse): void {
    let body = ''
    req.setEncoding('utf8')
    req.on('error', (error) => warn('watch-read', error))
    req.on('data', (chunk: string) => {
      if (res.writableEnded) return
      body += chunk
      if (body.length > 1024) answer(res, 413, undefined, { Connection: 'close' })
    })
    req.on('end', () => {
      if (res.writableEnded || res.destroyed || session !== active) return
      const sent = joining(body)
      if (!sent) return answer(res, 400)
      if ('code' in sent) {
        active.wrong = active.wrong.filter((at) => now() - at < MINUTE)
        if (active.wrong.length >= WRONG_CODES) return answer(res, 429)
      }
      if ('key' in sent ? !same(sent.key, active.key) : !same(sent.code, active.code)) {
        if ('code' in sent) active.wrong.push(now())
        return answer(res, 401)
      }
      if (active.devices.size >= MOST_DEVICES) {
        const [oldest] = [...active.devices].toSorted((a, b) => a[1] - b[1])
        if (oldest) active.devices.delete(oldest[0])
      }
      const device = randomBytes(32).toString('base64url')
      active.devices.set(device, now())
      answer(res, 204, undefined, { 'Set-Cookie': `${COOKIE}=${device}; HttpOnly; SameSite=Strict; Path=/` })
    })
  }

  function handle(active: Session, pictures: ReturnType<typeof watchPictures>, req: IncomingMessage, res: ServerResponse): void {
    const { host, origin, cookie } = req.headers
    const here = active.host
    // Another web page can't reach in: not by renaming itself to this address, and not by posting here.
    if (host !== here || (origin !== undefined && origin !== `http://${here}`)) return answer(res, 403)
    const { pathname, searchParams } = new URL(req.url ?? '/', `http://${here}`)
    if (pathname === '/join') return req.method === 'POST' ? join(active, req, res) : answer(res, 405, undefined, { Allow: 'POST' })
    if (req.method !== 'GET') return answer(res, 405, undefined, { Allow: 'GET' })
    const file = Object.hasOwn(FILES, pathname) ? FILES[pathname] : undefined
    if (file) return answer(res, 200, file.body, { 'Content-Type': file.type })

    const device = cookie?.split(/;\s*/).find((part) => part.startsWith(`${COOKIE}=`))?.slice(COOKIE.length + 1)
    if (device === undefined || !active.devices.has(device)) return answer(res, 401)
    active.devices.set(device, now())
    const state = show.state()
    if (pathname === '/screens') {
      const screens = state.screens.map((screen) => watched(screen, state, stage))
      return answer(res, 200, JSON.stringify(screens), { 'Content-Type': 'application/json' })
    }
    const id = /^\/screens\/([\w-]+)\/picture$/.exec(pathname)?.[1]
    const screen = state.screens.find((s) => s.id === id)
    if (!screen || watched(screen, state, stage).state !== 'live') return answer(res, 404)
    const picture = pictures.current(screen.id)
    // The picture says itself whether it is private: one taken just before a Stage screen became Full still is.
    if (!picture || (picture.isPrivate && !stage)) return answer(res, 503)
    if (searchParams.get('have') === String(picture.version)) return answer(res, 204)
    return answer(res, 200, picture.jpeg, { 'Content-Type': 'image/jpeg', 'X-Picture': String(picture.version) })
  }

  function status(): WatchStatus {
    const addresses = network.addresses()
    if (!session?.server.listening) return { enabled: false, addresses, stage, watching: 0 }
    return {
      enabled: true,
      addresses,
      stage,
      watching: [...session.devices.values()].filter((at) => now() - at < WATCHING).length,
      url: session.host,
      link: `http://${session.host}/#join=${session.key}`,
      code: session.code,
      ...(!addresses.includes(session.address) && { error: 'This Mac’s network changed. Turn watching off and on again.' }),
    }
  }

  function stop(): WatchStatus {
    const active = session
    session = undefined
    active?.server.close()
    active?.server.closeAllConnections()
    return status()
  }

  async function enable(enabled: boolean, address = network.addresses()[0]): Promise<WatchStatus> {
    if (!enabled) return stop()
    if (session) return status()
    const allowed = address === undefined ? undefined : network.peersOf(address)
    if (address === undefined || !allowed) return { ...status(), error: 'This Mac is not on a network. Join the Wi-Fi and try again.' }
    const pictures = watchPictures(capture, now)
    const server = createServer({ requestTimeout: 10_000, headersTimeout: 5_000 }, (req, res) => {
      const peer = req.socket.remoteAddress
      if (session !== active || !peer || !allowed(peer)) return answer(res, 403, undefined, { Connection: 'close' })
      try {
        return handle(active, pictures, req, res)
      } catch (error) {
        warn('watch-request', error)
        return answer(res, 400)
      }
    })
    server.maxConnections = 128
    const active: Session = {
      server,
      address,
      host: '',
      key: randomBytes(32).toString('base64url'),
      code: String(randomInt(1_000_000)).padStart(6, '0'),
      devices: new Map(),
      wrong: [],
    }
    session = active
    return new Promise((resolve) => {
      server.on('error', (error) => {
        warn('watch-server', error)
        if (session === active) stop()
        resolve({ ...status(), error: 'Could not start. Check the network and try again.' })
      })
      server.once('close', () => resolve(status()))
      server.listen(network.port, address, () => {
        const bound = server.address()
        if (typeof bound === 'object' && bound) active.host = `${address}:${bound.port}`
        resolve(status())
      })
    })
  }

  return {
    status,
    enable,
    stop,
    /** Lets watching devices see Stage screens too, or stops that at once. */
    shareStage(share: boolean): WatchStatus {
      stage = share
      return status()
    },
  }
}
