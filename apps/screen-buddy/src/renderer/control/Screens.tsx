import { useState } from 'react'
import type { ControlView, ScreenView } from '../../shared/view'
import { MonitorIcon } from './icons'
import { Preview } from './Preview'
import { act, DisplayRows, Popover } from './parts'

const time = (ms: number) => new Date(ms).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })

function ScreenCard({ screen }: { screen: ScreenView }) {
  const lost = screen.status === 'lost'
  return (
    <article className={`card glass${lost ? ' lost' : ''}`} aria-label={`${screen.name} screen`} data-status={screen.status}>
      <header className="card-title">
        <span className="who">
          <span className={`status-dot ${screen.status}`} />
          <span className="name">{screen.name}</span>
          <span className="sub">{screen.subtitle}</span>
        </span>
        <span className="port mono">{screen.port}</span>
      </header>
      <div className={`preview${lost ? ' lost' : ''}`}>
        <Preview snapshot={screen.snapshot} animate label={screen.label} />
        {!lost && !screen.snapshot.layers.length && <div className="nothing">Nothing live</div>}
        {lost && (
          <div className="lost-note">
            <MonitorIcon size={24} />
            <strong>Display unplugged</strong>
            {screen.lastSeenAt !== null && <span className="mute">Last seen {time(screen.lastSeenAt)} · waiting</span>}
          </div>
        )}
      </div>
      <div className="chips">
        {(['background', 'slide'] as const).map((kind) => (
          <span key={kind} className={`chip layer-${kind}${lost ? ' dim' : ''}`}>
            <span className="swatch" />
            {kind === 'background' ? 'Background' : 'Slide'}
          </span>
        ))}
        {lost && <span className="chip warn">Resumes when it returns</span>}
      </div>
    </article>
  )
}

/** Add screen popover (spec 4.6): a name, then a detected display or a window on this Mac. */
export function AddScreen({ view, onClose, className }: { view: ControlView; onClose: () => void; className?: string }) {
  const [name, setName] = useState(view.suggestedName)
  const [error, setError] = useState<string | null>(null)
  const add = async (target: { type: 'display'; displayId: string } | { type: 'window' }) => {
    const result = await act({ type: 'add_screen', name, target })
    if (!result) return
    if (result.ok) onClose()
    else setError(result.error)
  }
  return (
    <Popover onClose={onClose} label="Add screen" {...(className ? { className } : {})}>
      <h3>Add screen</h3>
      <label>
        Name
        <input value={name} onChange={(e) => setName(e.target.value)} autoFocus />
      </label>
      {error && <div className="error" role="alert">{error}</div>}
      <DisplayRows displays={view.displays} onPick={(displayId) => void add({ type: 'display', displayId })} />
      <button type="button" className="row" onClick={() => void add({ type: 'window' })}>
        <span>Window on this Mac</span>
        <small>960×540</small>
      </button>
    </Popover>
  )
}

/** The canvas: one live card per screen plus Add screen, and the Next card under the first row (spec 4.2). */
export function Canvas({ view, nextShaking }: { view: ControlView; nextShaking: boolean }) {
  const [adding, setAdding] = useState(false)
  const close = () => setAdding(false)
  if (!view.screens.length) {
    return (
      <section className={`canvas${view.banner ? ' with-banner' : ''}`} aria-label="Screens">
        <div className="empty-card glass">
          <div className="tile">
            <MonitorIcon size={34} />
          </div>
          <div>
            <h2>Add your first screen</h2>
            <p>Pick a display, or use a window on this Mac to try things out.</p>
            <div className="actions anchor">
              <button type="button" className="btn primary" onClick={() => setAdding(true)}>
                Add screen
              </button>
              <button
                type="button"
                className="btn"
                onClick={() => void act({ type: 'add_screen', name: view.suggestedName, target: { type: 'window' } })}
              >
                Use a window
              </button>
              {adding && <AddScreen view={view} onClose={close} />}
            </div>
          </div>
        </div>
      </section>
    )
  }
  return (
    <section className={`canvas${view.banner ? ' with-banner' : ''}`} aria-label="Screens">
      <div className="cards">
        {view.screens.map((screen) => (
          <ScreenCard key={screen.id} screen={screen} />
        ))}
        <div className="anchor">
          <button type="button" className="add-card" onClick={() => setAdding(true)}>
            <span className="plus">+</span>
            <strong>Add screen</strong>
            <span>Any display, or a window</span>
          </button>
          {adding && <AddScreen view={view} onClose={close} className="right" />}
        </div>
      </div>
      <div className={`next-card glass${nextShaking ? ' shake' : ''}`} aria-label="Next">
        <div className="thumb">{view.next && <Preview snapshot={view.next.thumb} label={view.next.lines.join('\n')} />}</div>
        <div>
          <div className="label mono">Next · Space</div>
          <div className="text">{view.next ? view.next.lines.join(' ') : 'End of service'}</div>
        </div>
      </div>
    </section>
  )
}
