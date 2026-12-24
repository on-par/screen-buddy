import { useCallback, useEffect, useState } from 'react'
import type { MediaCheck } from '../../shared/check-service'
import type { ControlView } from '../../shared/view'
import type { AudioView } from '../../shared/audio'
import { warn } from '../../shared/warn'
import { ToneButton } from './ToneButton'
import { Popover } from './parts'

export function CheckService({ view, audio }: { view: ControlView; audio: AudioView | null }) {
  const [open, setOpen] = useState(false)
  return <div className="anchor">
    <button type="button" className="btn" title="Check screens, sound and media before you go live" aria-expanded={open} onClick={() => setOpen(!open)}>Check Service</button>
    {open && <Popover label="Check Service" className="right service-check" onClose={() => setOpen(false)}>
      <h3>Check Service</h3>
      {!view.screens.length && <span className="warn-text">Add a screen before going live.</span>}
      {view.screens.map(screen => <div className="row" key={screen.id}>
        <span>{screen.name}</span><span className={['live', 'ready'].includes(screen.status) ? 'mute' : 'warn-text'}>{screen.subtitle}</span>
      </div>)}
      <span className={audio?.status === 'ok' ? 'mute' : 'warn-text'}>
        {audio?.status === 'ok' ? 'Sound · ' + (audio.label || 'Selected device') : 'Sound output unavailable or not selected'}
      </span>
      {audio && <ToneButton audio={audio} live={view.onAir} />}
      <Files live={view.onAir} />
    </Popover>}
  </div>
}

function Files({ live }: { live: boolean }) {
  const [rows, setRows] = useState<MediaCheck[]>([])
  const [busy, setBusy] = useState(true)
  const [error, setError] = useState('')
  const scan = useCallback(async (path?: string) => {
    setBusy(true)
    setError('')
    try {
      if (path) {
        const result = await window.media.relink(path)
        if (!result.ok) setError(result.error)
      }
      setRows(await window.media.check(!live))
    } catch (cause) {
      warn('check-service', cause)
      setError('Could not check media. Try again.')
    } finally { setBusy(false) }
  }, [live])
  useEffect(() => {
    const task = setTimeout(() => void scan(), 0)
    return () => clearTimeout(task)
  }, [scan])
  return <>
    <button type="button" className="btn" disabled={busy} onClick={() => void scan()}>{busy ? 'Checking media…' : 'Check again'}</button>
    {error && <span role="alert" className="warn-text">{error}</span>}
    {!busy && !error && !rows.length && <span className="mute">No external media in this service.</span>}
    {live && <span className="mute">End the show to check playback or relink files.</span>}
    {rows.map(row => {
      const issue = row.status !== 'ready' && row.status !== 'available'
      return <div key={row.file.path} className="row" title={row.file.path}>
        <div><strong>{row.file.name}</strong><br /><small>{row.uses.join(' · ')}</small><br />
          <span className={issue ? 'warn-text' : 'mute'}>{row.status}</span></div>
        {issue && <button type="button" className="btn" disabled={live || busy} onClick={() => void scan(row.file.path)}>Relink…</button>}
      </div>
    })}
  </>
}
