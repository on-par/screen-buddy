import { randomBytes, timingSafeEqual } from 'node:crypto'
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http'
import { createServer as createSecureServer } from 'node:https'
import { MCP_URL, type McpStatus } from '../shared/mcp'
import { warn } from '../shared/warn'
import { callTool, tools, type RunCheck } from './mcp-tools'
import type { Show } from './outputs'

import { lanAddresses, sessionCertificate, subnetFor } from './mcp-lan'

const versions = ['2025-11-25', '2025-06-18', '2025-03-26']
const object = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

function respond(res: ServerResponse, status: number, body: unknown): void {
  res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' })
  res.end(JSON.stringify(body))
}

// Stateless Streamable HTTP. No event stream or server-initiated requests.
async function dispatch(show: Show, check: RunCheck, appVersion: string, res: ServerResponse, message: unknown): Promise<void> {
  if (!object(message) || message.jsonrpc !== '2.0' || typeof message.method !== 'string'
    || (message.id !== undefined && typeof message.id !== 'string' && !Number.isSafeInteger(message.id))) {
    respond(res, 400, { jsonrpc: '2.0', id: null, error: { code: -32600, message: 'Invalid request' } })
    return
  }
  const { id, method, params = {} } = message
  if (id === undefined) {
    // Never execute a tool from a notification.
    res.writeHead(202).end()
    return
  }
  const envelope = { jsonrpc: '2.0', id }
  const reply = (result: unknown) => respond(res, 200, { ...envelope, result })
  const fail = (code: number, reason: string) =>
    respond(res, 200, { ...envelope, error: { code, message: reason } })
  if (!object(params)) return fail(-32602, 'Invalid parameters')
  switch (method) {
    case 'initialize': {
      const version = params.protocolVersion
      if (typeof version !== 'string') return fail(-32602, 'Missing protocol version')
      return reply({
        protocolVersion: versions.includes(version) ? version : versions[0],
        capabilities: { tools: {} },
        serverInfo: { name: 'screen-buddy', version: appVersion },
      })
    }
    case 'ping': return reply({})
    case 'tools/list': return reply({ tools })
    case 'tools/call': {
      const { name, arguments: args = {} } = params
      if (typeof name !== 'string' || !object(args) || !tools.some(tool => tool.name === name)) {
        return fail(-32602, 'Unknown tool or invalid arguments')
      }
      try {
        return reply(await callTool(show, check, name, args))
      } catch (error) {
        warn('mcp-call', error)
        return fail(-32603, 'Tool failed')
      }
    }
    default: return fail(-32601, 'Method not found')
  }
}

function receive(show: Show, check: RunCheck, appVersion: string, req: IncomingMessage, res: ServerResponse, token: string, endpoint: URL, active: () => boolean): void {
  const headers = req.headers
  if (headers.host !== endpoint.host || (headers.origin !== undefined && headers.origin !== endpoint.origin)) {
    res.writeHead(403).end()
    return
  }
  if (req.url !== endpoint.pathname) {
    res.writeHead(404).end()
    return
  }
  const expected = Buffer.from('Bearer ' + token)
  const provided = Buffer.from(headers.authorization ?? '')
  if (provided.length !== expected.length || !timingSafeEqual(provided, expected)) {
    res.writeHead(401, { 'WWW-Authenticate': 'Bearer' }).end()
    return
  }
  if (req.method !== 'POST') {
    res.writeHead(405, { Allow: 'POST' }).end()
    return
  }
  const version = headers['mcp-protocol-version']
  if (version !== undefined && (typeof version !== 'string' || !versions.includes(version))) {
    res.writeHead(400).end()
    return
  }
  if (headers['content-type']?.split(';')[0]?.trim().toLowerCase() !== 'application/json') {
    res.writeHead(415).end()
    return
  }
  let body = ''
  req.setEncoding('utf8')
  req.on('error', (error) => warn('mcp-read', error))
  req.on('data', (chunk: string) => {
    if (res.writableEnded) return
    if (body.length + chunk.length > 131072) {
      res.writeHead(413, { Connection: 'close' }).end()
      return
    }
    body += chunk
  })
  req.on('end', () => {
    if (res.writableEnded || res.destroyed || !active()) return
    let message: unknown
    try {
      message = JSON.parse(body)
    } catch (error) {
      warn('mcp-json', error)
      respond(res, 400, { jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } })
      return
    }
    void dispatch(show, check, appVersion, res, message).catch((error: unknown) => warn('mcp-dispatch', error))
  })
}

interface Session {
  server: Server
  endpoint: URL
  token: string
  certificate?: string
  fingerprint?: string
}

export function controlMcp(show: Show, check: RunCheck, appVersion: string) {
  let session: Session | undefined
  let generation = 0

  function status(): McpStatus {
    const addresses = lanAddresses().map(entry => entry.address)
    if (!session?.server.listening) return { enabled: false, addresses }
    return {
      enabled: true, addresses, url: session.endpoint.href,
      ...(session.fingerprint && { fingerprint: session.fingerprint }),
    }
  }

  function credential(field: unknown): string | undefined {
    if (!session?.server.listening) return undefined
    if (field === 'url') return session.endpoint.href
    if (field === 'token') return session.token
    if (field === 'certificate') return session.certificate
    if (field === 'connection' && session.certificate) {
      return JSON.stringify({ url: session.endpoint.href, certificate: session.certificate, token: session.token })
    }
    return undefined
  }

  function stop(): McpStatus {
    generation++
    const active = session
    session = undefined
    active?.server.close()
    active?.server.closeAllConnections()
    return status()
  }

  async function enable(enabled: boolean, address?: string): Promise<McpStatus> {
    if (!enabled) return stop()
    if (session) return status()
    const attempt = ++generation
    const endpoint = new URL(MCP_URL)
    const allowed = address === undefined ? (peer: string) => peer === '127.0.0.1' : subnetFor(address)
    if (!allowed) return { ...status(), error: 'Choose an available private network address.' }
    if (address) {
      endpoint.hostname = address
      endpoint.protocol = 'https:'
    }
    const token = randomBytes(32).toString('base64url')
    const active = () => attempt === generation
    const handle = (req: IncomingMessage, res: ServerResponse) => {
      if (!active() || !req.socket.remoteAddress || !allowed(req.socket.remoteAddress)) {
        res.writeHead(403, { Connection: 'close' }).end()
        return
      }
      receive(show, check, appVersion, req, res, token, endpoint, active)
    }
    const options = { requestTimeout: 10000, headersTimeout: 5000 }
    try {
      const tls = address ? await sessionCertificate(address) : undefined
      if (!active()) return status()
      const server = tls
        ? createSecureServer({ ...options, cert: tls.cert, key: tls.key, minVersion: 'TLSv1.2', handshakeTimeout: 5000 }, handle)
        : createServer(options, handle)
      server.maxConnections = 16
      session = {
        server, token, endpoint,
        ...(tls && { certificate: tls.cert, fingerprint: tls.fingerprint }),
      }
      return await new Promise<McpStatus>(resolve => {
        server.on('error', error => {
          warn('mcp-server', error)
          if (active()) stop()
          resolve({ ...status(), error: 'Could not listen. Check the network address and port 7412.' })
        })
        server.once('close', () => resolve(status()))
        server.listen(Number(endpoint.port), endpoint.hostname, () => {
          if (!active()) server.close()
          resolve(status())
        })
      })
    } catch (error) {
      warn('mcp-start', error)
      if (active()) stop()
      return { ...status(), error: 'Could not start MCP. Check your network and certificate setup.' }
    }
  }
  return { status, enable, stop, credential }
}
