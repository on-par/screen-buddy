// Lets devices on the network find this Mac (ADR-012): Bonjour, through the system's own dns-sd. It says who the Mac is
// and nothing else: no code, token or service name.
import { spawn } from 'node:child_process'
import { CONTROL_API_MAJOR, CONTROL_PORT, CONTROL_SERVICE_TYPE } from '../../shared/control-api'
import { warn } from '../../shared/warn'

export interface Advertiser {
  /** Replaces what is advertised now. */
  start(host: { id: string; name: string }): void
  stop(): void
  /** False again when it stopped by itself. */
  running(): boolean
}

/** The part of a child process this needs. */
export interface Child {
  on(event: 'error', listener: (error: Error) => void): unknown
  on(event: 'exit', listener: (code: number | null, signal: string | null) => void): unknown
  kill(): unknown
}
export type Spawn = (command: string, args: string[]) => Child

const run: Spawn = (command, args) => spawn(command, args, { stdio: 'ignore' })

/** A Bonjour name holds 63 bytes. */
const LONGEST = 63
function instanceName(name: string): string {
  let kept = ''
  for (const character of name.trim() || 'Screen Buddy') {
    if (Buffer.byteLength(kept + character) > LONGEST) break
    kept += character
  }
  return kept
}

export const txtRecord = (id: string): string[] => [`v=${CONTROL_API_MAJOR}`, `id=${id}`, `path=/api/v${CONTROL_API_MAJOR}`]

export function dnsSdAdvertiser(start: Spawn = run): Advertiser {
  let child: Child | null = null

  const stop = (): void => {
    const active = child
    child = null
    active?.kill()
  }

  return {
    start({ id, name }) {
      stop()
      const mine = start('/usr/bin/dns-sd', ['-R', instanceName(name), CONTROL_SERVICE_TYPE, 'local', String(CONTROL_PORT), ...txtRecord(id)])
      child = mine
      const ended = (error: Error): void => {
        // Stopped or replaced on purpose, or already reported.
        if (child !== mine) return
        child = null
        warn('control-advertise', error)
      }
      mine.on('error', ended)
      mine.on('exit', (code, signal) => ended(Object.assign(new Error(), { code: `EXIT_${code ?? signal}` })))
    },
    stop,
    running: () => child !== null,
  }
}
