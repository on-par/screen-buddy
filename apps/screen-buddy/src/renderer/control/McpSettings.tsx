import { useCallback, useEffect, useState } from 'react'
import type { McpCopyField, McpStatus } from '../../shared/mcp'
import { warn } from '../../shared/warn'
import { Popover } from './parts'

const names = { url: 'URL', token: 'Token', certificate: 'Certificate', connection: 'Private connection JSON' }

export function McpSettings() {
  const [open, setOpen] = useState(false)
  const [status, setStatus] = useState<McpStatus | null>(null)
  const [address, setAddress] = useState('')
  const [busy, setBusy] = useState(true)
  const [message, setMessage] = useState('')

  const receive = useCallback((result: McpStatus) => {
    setStatus(result)
    setAddress(current => !result.enabled && result.addresses.includes(current) ? current : '')
    setBusy(false)
  }, [])
  const failed = useCallback((error: unknown) => {
    warn('mcp-settings', error)
    setStatus(null)
    setMessage('Could not confirm whether MCP is running.')
    setBusy(false)
  }, [])

  useEffect(() => { void window.mcp.status().then(receive, failed) }, [receive, failed])

  function update(enable?: boolean) {
    setBusy(true)
    setMessage('')
    const result = enable === undefined ? window.mcp.status() : window.mcp.enable(enable, address || undefined)
    void result.then(receive, failed)
  }

  async function copy(field: McpCopyField) {
    const copied = await window.mcp.copy(field).catch((error: unknown) => {
      warn('mcp-copy', error)
      return false
    })
    setMessage(copied ? `${names[field]} copied.` : 'Could not copy to the clipboard.')
  }

  const lan = status?.enabled && status.url?.startsWith('https://')
  return (
    <div className="anchor">
      <button type="button" className={lan ? 'btn warn' : 'btn mcp-toggle'} aria-expanded={open} aria-haspopup="dialog"
        data-enabled={status?.enabled} title="MCP settings" onClick={() => {
          setMessage('')
          if (!open && !busy) update()
          setOpen(!open)
        }}>
        {lan ? 'MCP · LAN on' : status?.enabled ? 'MCP on' : 'MCP'}
      </button>
      {open && (
        <Popover label="MCP settings" className="right mcp-settings" onClose={() => setOpen(false)}>
          <h3>{lan ? 'MCP on the local network' : status?.enabled ? 'MCP on this Mac' : 'MCP control'}</h3>
          {status && !status.enabled && (
            <>
              <label htmlFor="mcp-access">Allow connections</label>
              <div className="mcp-access">
                <select id="mcp-access" className="btn" disabled={busy} value={address} onChange={event => setAddress(event.target.value)}>
                  <option value="">This Mac only</option>
                  {status.addresses.map(ip => <option key={ip} value={ip}>LAN · {ip}</option>)}
                </select>
                <button type="button" className="btn" disabled={busy} onClick={() => update()}>Refresh</button>
              </div>
              <span className="mute">
                {!status.addresses.length ? 'No private IPv4 address found. Join a trusted network and refresh.'
                  : address ? 'Use a trusted network. Each session creates a new HTTPS certificate and token.'
                    : 'To connect another computer, choose this Mac’s address on the shared network.'}
              </span>
            </>
          )}
          <strong>Clients can read the library, add songs and change or clear live screens.</strong>
          {status?.enabled && (
            <>
              <button type="button" className="row" disabled={busy} onClick={() => void copy('url')}>
                <code>{status.url}</code><small>Copy URL</small>
              </button>
              {lan && (
                <>
                  <button type="button" className="row" disabled={busy} onClick={() => void copy('certificate')}>
                    Session certificate<small>Copy PEM</small>
                  </button>
                  <span className="mute">Verify the SHA-256 fingerprint on the other computer. Trust this certificate in the MCP client for this session only.</span>
                  <code className="mcp-fingerprint">{status.fingerprint}</code>
                  <button type="button" className="row" disabled={busy} onClick={() => void copy('connection')}>
                    Stdio adapter setup<small>Copy private JSON</small>
                  </button>
                  <span className="mute">The JSON includes your token. Transfer it privately to the other computer.</span>
                </>
              )}
              <button type="button" className="row" disabled={busy} onClick={() => void copy('token')}>
                Bearer token<small>Copy token</small>
              </button>
              <span className="mute">Set the client’s Authorization header to <code>Bearer &lt;token&gt;</code>. Keep the token private.</span>
            </>
          )}
          <span className="mute">Turning MCP off or quitting revokes access.</span>
          {status?.error && <span role="alert" className="error">{status.error}</span>}
          {message && <span role="status">{message}</span>}
          <div className="buttons">
            <button type="button" className="btn" onClick={() => setOpen(false)}>Close</button>
            <button type="button" className={status?.enabled ? 'btn destructive' : 'btn primary'}
              disabled={busy} onClick={() => update(status ? !status.enabled : undefined)}>
              {busy ? 'Working…' : !status ? 'Retry' : status.enabled ? 'Turn off MCP' : address ? 'Enable LAN MCP' : 'Enable MCP'}
            </button>
          </div>
        </Popover>
      )}
    </div>
  )
}
