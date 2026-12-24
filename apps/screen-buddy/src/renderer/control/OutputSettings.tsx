import { useState } from 'react'
import { mediaUrl } from '../../shared/media'
import type { ActionResult } from '../../shared/model'
import type { ControlView } from '../../shared/view'
import { warn } from '../../shared/warn'
import { act, Popover } from './parts'

/** The image the Logo hold (L) shows, kept on this Mac. A section, so any settings panel can hold it. */
export function LogoSettings({ view: { logo } }: { view: ControlView }) {
  const [error, setError] = useState('')
  const [broken, setBroken] = useState<string | null>(null)
  const send = async (result: Promise<ActionResult | null>) => {
    setError('')
    const answer = await result.catch((reason: unknown) => {
      warn('logo-choose', reason)
      return null
    })
    if (!answer?.ok) setError(answer?.error ?? 'Could not change the logo.')
  }
  return (
    <section className="settings-section" aria-label="Logo">
      <h4>Logo</h4>
      <span className="mute small">Press L in Show to cover the audience screens with this image.</span>
      {logo && <>
        {broken === logo.path ? <span role="alert" className="warn-text">This image can’t be loaded. Choose it again.</span>
          : <img src={mediaUrl(logo.path)} alt="" onError={() => {
            console.warn('[screen-buddy] logo-preview failed code=LOAD_ERROR')
            setBroken(logo.path)
          }} />}
        <span className="name">{logo.name}</span>
      </>}
      {error && <span role="alert" className="warn-text">{error}</span>}
      <div className="buttons">
        {logo && <button type="button" className="btn" onClick={() => void send(act({ type: 'set_logo', file: null }))}>Remove logo</button>}
        <button type="button" className="btn primary" onClick={() => {
          setBroken(null)
          void send(window.media.logo())
        }}>{logo ? 'Change logo…' : 'Choose logo…'}</button>
      </div>
    </section>
  )
}

/** Settings on the toolbar. */
export function OutputSettings({ view }: { view: ControlView }) {
  const [open, setOpen] = useState(false)
  return (
    <div className="anchor">
      <button type="button" className="btn icon-button" aria-label="Settings" title="Settings" aria-haspopup="dialog" aria-expanded={open}
        onClick={() => setOpen(!open)}>
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
          <path d="M4 7h9M19 7h1M4 17h1M11 17h9" />
          <circle cx="16" cy="7" r="3" />
          <circle cx="8" cy="17" r="3" />
        </svg>
      </button>
      {open && <Popover label="Settings" className="right output-settings" onClose={() => setOpen(false)}>
        <h3>Settings</h3>
        <LogoSettings view={view} />
        <button type="button" className="btn" onClick={() => setOpen(false)}>Done</button>
      </Popover>}
    </div>
  )
}
