export const MCP_URL = 'http://127.0.0.1:7412/mcp'

export type McpCopyField = 'url' | 'token' | 'certificate' | 'connection'

export interface McpStatus {
  enabled: boolean
  addresses: string[]
  url?: string
  fingerprint?: string
  error?: string
}
