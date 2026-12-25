import { useState } from 'react'
import type { ActionResult } from '../../shared/model'
import type { ControlView } from '../../shared/view'
import { warn } from '../../shared/warn'
import { act } from './parts'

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
        {broken === logo.url ? <span role="alert" className="warn-text">This image can’t be loaded. Choose it again.</span>
          : <img src={logo.url} alt="" onError={() => {
            console.warn('[screen-buddy] logo-preview failed code=LOAD_ERROR')
            setBroken(logo.url)
          }} />}
        <span className="name">{logo.name}</span>
      </>}
      {error && <span role="alert" className="warn-text">{error}</span>}
      <div className="buttons">
        {logo && <button type="button" className="btn" onClick={() => void send(act({ type: 'set_logo', file: null }))}>Remove logo</button>}
        <button type="button" className="btn primary" onClick={() => void send(window.media.logo())}>{logo ? 'Change logo…' : 'Choose logo…'}</button>
      </div>
    </section>
  )
}
