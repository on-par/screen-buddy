import { useState } from 'react'
import { createPortal } from 'react-dom'
import { screenNameError, type Action } from '../../shared/model'
import type { ControlView, ScreenView } from '../../shared/view'
import { MonitorIcon } from './icons'
import { StageSettings } from './StageSettings'
import { StreamSettings } from './StreamSettings'
import { Preview } from './Preview'
import { act, DisplayRows, Popover } from './parts'

const time = (ms: number) => new Date(ms).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })

const LAYOUT_NAMES = { full: 'Full', stage: 'Stage', stream: 'Stream' } as const
const CHIP_NAMES = { background: 'Background', slide: 'Slide', lowerThird: 'Lower third', overlay: 'Overlay' } as const

function ScreenCard({ view, screen }: { view: ControlView; screen: ScreenView }) {
  const [menu, setMenu] = useState<'settings' | 'retry' | null>(null)
  const failed = screen.status === 'error'
  const lost = screen.status === 'lost' || screen.status === 'missing'
  return (
    <article className={`card panel${lost ? ' lost' : ''}`} aria-label={`${screen.name} screen`} data-status={screen.status}>
      <button className="card-title" type="button" aria-label={`${screen.name} settings`} onClick={() => setMenu('settings')}>
        <span className="who">
          <span className={`status-dot ${screen.status}`} />
          <span className="name">{screen.name}</span>
          <span className="sub">{screen.subtitle}</span>
        </span>
        <span className="port mono">{screen.port}</span>
        <span aria-hidden="true">⌄</span>
      </button>
      {menu && <ScreenMenu view={view} screen={screen} retry={menu === 'retry'} onClose={() => setMenu(null)} />}
      <div className={`preview${lost || failed ? ' lost' : ''}`}>
        <Preview snapshot={screen.snapshot} animate label={screen.label} />
        {!lost && !failed && !screen.snapshot.stage && !screen.snapshot.layers.length && <div className="nothing">Nothing live</div>}
        {(lost || failed) && (
          <div className="lost-note">
            <MonitorIcon size={24} />
            <strong>{screen.subtitle}</strong>
            {failed && <button type="button" className="btn" onClick={() => setMenu('retry')}>Try again</button>}
            {lost && screen.lastSeenAt !== null && <span className="mute">Last seen {time(screen.lastSeenAt)} · waiting</span>}
          </div>
        )}
      </div>
      <div className="chips">
        <span className="chip">{LAYOUT_NAMES[screen.layout]}</span>
        {screen.carries.map((kind) => (
          <span key={kind} className={`chip layer-${kind}${lost ? ' dim' : ''}`}>
            <span className="swatch" />
            {CHIP_NAMES[kind]}
          </span>
        ))}
        {screen.layout === 'stream' && view.onAir && (
          <button type="button" className="btn" onClick={() => void act({ type: 'set_stream_running', screenId: screen.id, running: screen.status === 'stopped' })}>
            {screen.status === 'stopped' ? 'Start' : 'Stop'} {screen.name}
          </button>
        )}
        {lost && <span className="chip warn">Resumes when it returns</span>}
      </div>
    </article>
  )
}

type MenuProps = {
  view: ControlView
  screen?: ScreenView
  retry?: boolean
  displayOnly?: boolean
  onClose: () => void
}

type Change = { action: Action; question: string }

/** Keep the choices in reach even when the card is at the edge of a scrolling canvas. */
export function ScreenMenu({ view, screen, retry, displayOnly, onClose }: MenuProps) {
  const [name, setName] = useState(screen?.name ?? view.suggestedName)
  const [layout, setLayout] = useState(screen?.layout ?? 'full')
  const [error, setError] = useState<string | null>(null)
  const [pending, setPending] = useState<Change | null>(retry && screen ? {
    action: { type: 'reconnect', screenId: screen.id }, question: `Open ${name} with the live picture?`,
  } : null)
  const label = displayOnly ? 'Pick a display' : screen ? `${screen.name} settings` : 'Add screen'
  const renaming = screen && name !== screen.name
  const nameError = renaming ? screenNameError(view.screens, name, screen.id) : null
  const apply = async (action: Action) => {
    const result = await act(action)
    if (result?.ok) onClose()
    else {
      setPending(null)
      setError(result ? result.error : "Couldn't update screen. Try again.")
    }
  }
  const change = (action: Action, question: string) => {
    setError(null)
    if (view.onAir) setPending({ action, question })
    else void apply(action)
  }
  const pick = (displayId: string | null) => {
    const destination = view.displays.find(d => d.id === displayId)?.label ?? 'a window on this Mac'
    if (screen) {
      change({ type: 'assign_display', screenId: screen.id, displayId }, `Move ${name} to ${destination} while live?`)
    } else {
      const target = displayId === null ? { type: 'window' as const } : { type: 'display' as const, displayId }
      change({ type: 'add_screen', name, layout, target }, `Show ${name} on ${destination} while live?`)
    }
  }
  return createPortal(
    <div className="screen-sheet">
      <Popover onClose={onClose} label={label}>
        {pending ? (
          <>
            <h3>{pending.question}</h3>
            <div className="buttons">
              <button type="button" className="btn" autoFocus onClick={onClose}>Cancel</button>
              <button type="button" className="btn warn" onClick={() => void apply(pending.action)}>Apply live</button>
            </div>
          </>
        ) : (
          <>
            <h3>{label}</h3>
            {!displayOnly && <label>Name<input value={name} spellCheck={false} autoFocus={!screen} onChange={e => {
              setName(e.target.value)
              setError(null)
            }} /></label>}
            {renaming ? (
              <div className="buttons">
                <button type="button" className="btn" onClick={onClose}>Cancel</button>
                <button type="button" className="btn primary" disabled={!!nameError} onClick={() =>
                  change({ type: 'rename_screen', screenId: screen.id, name }, `Rename ${screen.name} to ${name.trim()} while live?`)
                }>Save</button>
              </div>
            ) : !displayOnly && (
              <div className="media-row" role="group" aria-label="Layout">
                {(['full', 'stage', 'stream'] as const).map(option => (
                  <button key={option} type="button" className="btn" aria-pressed={layout === option} onClick={() => {
                    if (!screen) setLayout(option)
                    else if (layout !== option) change({ type: 'set_screen_layout', screenId: screen.id, layout: option },
                      `Switch ${name} to ${LAYOUT_NAMES[option]} while live?`)
                  }}>{LAYOUT_NAMES[option]}</button>
                ))}
              </div>
            )}
            {!renaming && !displayOnly && screen?.layout === 'stage' && <StageSettings screen={screen} />}
            {!renaming && !displayOnly && screen?.layout === 'stream' && <StreamSettings screen={screen} change={change} />}
            {(nameError || error) && <div className="error" role="alert">{nameError || error}</div>}
            {!renaming && <>
              <DisplayRows displays={view.displays} onPick={pick} />
              <button type="button" className="row" disabled={screen?.kind === 'window'} onClick={() => pick(null)}>
                <span>Window on this Mac</span>
                <small>960×540</small>
              </button>
              {screen && !displayOnly && <button type="button" className="btn destructive" disabled={view.onAir}
                title={view.onAir ? 'End the show before removing a screen.' : 'Undo with ⌘Z'}
                onClick={() => void apply({ type: 'remove_screen', screenId: screen.id })}>Remove screen</button>}
            </>}
          </>
        )}
      </Popover>
    </div>,
    document.body,
  )
}

/** Show's status line: each screen by name and state, without its picture (that is on the Screens tab). */
export function ScreenStrip({ view }: { view: ControlView }) {
  const [open, setOpen] = useState<string | null>(null)
  const close = () => setOpen(null)
  const screen = view.screens.find(s => s.id === open)
  return (
    <div className="screen-strip" role="group" aria-label="Screens">
      {view.screens.map(s => (
        <button key={s.id} type="button" className="btn" aria-label={`${s.name} settings`} onClick={() => setOpen(s.id)}>
          <span className={`status-dot ${s.status}`} />
          {s.name} <span className={['live', 'ready', 'opening'].includes(s.status) ? 'mute' : 'warn-text'}>{s.subtitle}</span>
        </button>
      ))}
      {!view.screens.length && <strong>Add your first screen</strong>}
      <button type="button" className="btn" onClick={() => setOpen('')}>+ Add screen</button>
      {!view.screens.length && <button type="button" className="btn" title="Try things out in a window on this Mac"
        onClick={() => void act({ type: 'add_screen', name: view.suggestedName, target: { type: 'window' } })}>Use a window</button>}
      {open === '' && <ScreenMenu view={view} onClose={close} />}
      {screen && <ScreenMenu view={view} screen={screen} onClose={close} />}
    </div>
  )
}

/** The Screens tab: one live card per screen plus Add screen. */
export function Canvas({ view }: { view: ControlView }) {
  const [adding, setAdding] = useState(false)
  const close = () => setAdding(false)
  const className = `canvas${view.banner ? ' with-banner' : ''}`
  if (!view.screens.length) {
    return (
      <section className={className} aria-label="Screens">
        <div className="empty-card panel">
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
              {adding && <ScreenMenu view={view} onClose={close} />}
            </div>
          </div>
        </div>
      </section>
    )
  }
  return (
    <section className={className} aria-label="Screens">
      <h2>Screens</h2>
      <div className="cards">
        {view.screens.map((screen) => (
          <ScreenCard view={view} key={screen.id} screen={screen} />
        ))}
        <div className="anchor">
          <button type="button" className="add-card" onClick={() => setAdding(true)}>
            <span className="plus">+</span>
            <strong>Add screen</strong>
            <span>Any display, or a window</span>
          </button>
          {adding && <ScreenMenu view={view} onClose={close} />}
        </div>
      </div>
    </section>
  )
}
