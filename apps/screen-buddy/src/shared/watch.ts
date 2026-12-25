/** The port other devices open in a browser to watch the screens. MCP has its own (mcp.ts). */
export const WATCH_PORT = 7413

/** What the control window shows about watching from other devices. */
export interface WatchStatus {
  enabled: boolean
  /** This Mac's private network addresses. */
  addresses: string[]
  /** Whether watching devices also see Stage screens: speaker notes and private messages. */
  stage: boolean
  /** How many devices are watching now. */
  watching: number
  /** The address to type in a browser. */
  url?: string
  /** The same address with the key in it, for the QR code. */
  link?: string
  /** The six digits to type with `url`. */
  code?: string
  error?: string
}

/** A screen, as a watching device sees it. `private` is a Stage screen the operator has not shared. */
export interface WatchedScreen {
  id: string
  name: string
  state: 'live' | 'private' | 'off'
  /** Why there is no picture. */
  detail: string
}
