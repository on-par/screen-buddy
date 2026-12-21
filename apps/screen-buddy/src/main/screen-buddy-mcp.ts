// Node 24 stdio adapter for MCP hosts without per-server certificate settings.
import { readFileSync } from 'node:fs'
import { request } from 'node:https'
import { createInterface } from 'node:readline'

function warn(where: string, error: unknown) {
  const code = error instanceof Error ? ('code' in error ? String(error.code) : error.name) : typeof error
  console.warn(`[screen-buddy] ${where} failed code=${code}`)
}

function settings() {
  try {
    const data: unknown = JSON.parse(readFileSync(process.argv[2] ?? '', 'utf8'))
    if (!data || typeof data !== 'object' || !('url' in data) || !('certificate' in data) || !('token' in data)) {
      throw new TypeError('Invalid connection file')
    }
    const { url, certificate, token } = data
    if (typeof certificate === 'string' && certificate && typeof token === 'string' && token
      && typeof url === 'string' && new URL(url).protocol === 'https:') {
      return { url, certificate, token }
    }
  } catch (error) {
    warn('settings', error)
  }
  throw new Error('Supply the private LAN connection JSON file as the first argument.')
}

const { url, certificate, token } = settings()
function forward(line: string): Promise<string | void> {
  return new Promise<string | void>((resolve, reject) => {
    const req = request(url, {
      method: 'POST', ca: certificate, rejectUnauthorized: true, signal: AbortSignal.timeout(15000),
      headers: {
        Authorization: 'Bearer ' + token,
        Accept: 'application/json, text/event-stream',
        'Content-Type': 'application/json',
      },
    }, response => {
      let body = ''
      response.setEncoding('utf8')
      response.on('data', (chunk: string) => { body += chunk })
      response.on('error', reject)
      response.on('end', () => {
        if (response.statusCode === 202) resolve()
        else if (response.statusCode === 200) resolve(body)
        else reject(Object.assign(new Error(), { code: 'HTTP_' + String(response.statusCode) }))
      })
    })
    req.on('error', reject)
    req.end(line)
  })
}

// Preserve cue order. Never replay a command after a timeout.
for await (const line of createInterface({ input: process.stdin })) {
  if (!line.trim()) continue
  let id: unknown
  try {
    const message: unknown = JSON.parse(line)
    if (message && typeof message === 'object' && 'id' in message) id = message.id
    const response = await forward(line)
    if (response) console.log(JSON.stringify(JSON.parse(response)))
  } catch (error) {
    warn('forward', error)
    if (id !== undefined) console.log(JSON.stringify({
      jsonrpc: '2.0', id, error: { code: -32000, message: 'Check LAN access and session credentials. Confirm show state before retrying.' },
    }))
  }
}
