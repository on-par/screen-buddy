// The switch for watching the screens from a phone or laptop, and how to connect one.
import { useCallback, useEffect, useState } from 'react'
import { encode } from 'uqr'
import { warn } from '../../shared/warn'
import type { WatchStatus } from '../../shared/watch'
import { Popover } from './parts'
import './watch.css'

function QrCode({ text }: { text: string }) {
  const { size, data } = encode(text, { border: 3 })
  const path = data.flatMap((row, y) => row.flatMap((dark, x) => (dark ? [`M${x} ${y}h1v1h-1z`] : []))).join('')
  return (
    <svg className="watch-qr" viewBox={`0 0 ${size} ${size}`} role="img" aria-label="QR code to watch from a phone" shapeRendering="crispEdges">
      <rect width={size} height={size} fill="#fff" />
      <path d={path} fill="#000" />
    </svg>
  )
}

const devices = (count: number) => (count === 1 ? '1 device is watching.' : `${count || 'No'} devices are watching.`)

export function WatchSettings() {
  const [open, setOpen] = useState(false)
  const [status, setStatus] = useState<WatchStatus | null>(null)
  const [address, setAddress] = useState('')
  const [busy, setBusy] = useState(false)
  const enabled = status?.enabled ?? false

  const run = useCallback((what: Promise<WatchStatus>) =>
    what.then(setStatus, (error: unknown) => {
      warn('watch-settings', error)
      setStatus(null)
    }), [])

  // Who is watching changes without the show changing, so ask while it is on or the panel is open.
  useEffect(() => {
    if (!open && !enabled) return undefined
    const timer = setInterval(() => {
      // Keep the reason a start failed on screen; asking again would clear it.
      void window.watch.status().then(
        (next) => setStatus((now) => (now?.error && !next.enabled ? { ...next, error: now.error } : next)),
        (error: unknown) => warn('watch-status', error),
      )
    }, 2000)
    return () => clearInterval(timer)
  }, [open, enabled])

  const turn = (on: boolean) => {
    setBusy(true)
    void run(window.watch.enable(on, status?.addresses.includes(address) ? address : undefined)).finally(() => setBusy(false))
  }

  return (
    <div className="anchor">
      <button type="button" className="btn watch-toggle" aria-expanded={open} aria-haspopup="dialog" data-enabled={enabled}
        title="Watch the screens from a phone or laptop" onClick={() => {
          if (!open) void run(window.watch.status())
          setOpen(!open)
        }}>
        {enabled ? `Watch · ${status?.watching ?? 0}` : 'Watch'}
      </button>
      {open && (
        <Popover label="Watch from another device" className="right watch-settings" onClose={() => setOpen(false)}>
          <h3>Watch from a phone or laptop</h3>
          {enabled && status?.link && status.code ? (
            <>
              <QrCode text={status.link} />
              <span>Scan with a phone’s camera, or open this address in a browser and enter the code.</span>
              <dl>
                <dt>Address</dt>
                <dd>{status.url}</dd>
                <dt>Code</dt>
                <dd>{status.code.slice(0, 3)} {status.code.slice(3)}</dd>
              </dl>
              <span role="status">{devices(status.watching)}</span>
            </>
          ) : (
            <span className="mute">See what each screen is showing from any device on the same Wi-Fi or network. Watching can’t change the show.</span>
          )}
          {!enabled && status && status.addresses.length > 1 && (
            <label>
              Network address
              <select className="btn" value={address} onChange={(event) => setAddress(event.target.value)}>
                {status.addresses.map((ip, i) => <option key={ip} value={i ? ip : ''}>{ip}</option>)}
              </select>
            </label>
          )}
          <label className="watch-stage">
            <input type="checkbox" checked={status?.stage ?? false} disabled={!status}
              onChange={(event) => {
                const stage = event.target.checked
                setStatus((now) => now && { ...now, stage })
                void run(window.watch.shareStage(stage))
              }} />
            <span>Include Stage screens<small>Shows speaker notes and private messages.</small></span>
          </label>
          {enabled && <span className="mute">If macOS asks about incoming connections, choose Allow. Turning this off disconnects everyone.</span>}
          {status?.error && <span role="alert" className="error">{status.error}</span>}
          <div className="buttons">
            <button type="button" className={enabled ? 'btn destructive' : 'btn primary'} disabled={busy || !status} onClick={() => turn(!enabled)}>
              {enabled ? 'Turn off' : 'Turn on'}
            </button>
          </div>
        </Popover>
      )}
    </div>
  )
}
