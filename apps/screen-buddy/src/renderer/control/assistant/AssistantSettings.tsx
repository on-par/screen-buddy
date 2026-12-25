import { useEffect, useId, useRef, useState, type ReactNode } from 'react'
import { PROVIDERS, type AssistantView, type ProviderId, type ProviderView } from '../../../shared/assistant'
import { warn } from '../../../shared/warn'
import { Spinner } from './bits'
import { command, update, useAssistant } from './useAssistant'

const SEES = ['Item titles and slide text', 'Section names', 'Song titles in your library', 'Screen names and status', 'What is on each layer', 'Timers', 'The Activity log']
const NEVER_SEES = ['Media files', 'Tokens and keys', 'Settings', 'Other apps or files', 'Chats from other providers']

/** The key lives only here, and only until Connect. */
function KeyForm({ provider, onConnect, onCancel }: { provider: ProviderId; onConnect: (key: string) => void; onCancel: () => void }) {
  const [key, setKey] = useState('')
  const [shown, setShown] = useState(false)
  const [error, setError] = useState('')
  const id = useId()
  const { name, keySite } = PROVIDERS[provider]
  const paste = () => void window.assistant.paste().then((text) => {
    setKey(text.trim())
    setError(text.trim() ? '' : 'There is no text on the clipboard.')
  }, (cause: unknown) => {
    warn('assistant-paste', cause)
    setError('Couldn\'t read the clipboard.')
  })
  return (
    <form className="as-key" autoComplete="off" onSubmit={(event) => {
      event.preventDefault()
      const entered = key.trim()
      if (!entered) return
      setKey('')
      setShown(false)
      onConnect(entered)
    }}>
      <label htmlFor={id}>{name} API key</label>
      <div className="field">
        <input id={id} autoFocus type={shown ? 'text' : 'password'} autoComplete="off" autoCorrect="off" autoCapitalize="off" spellCheck={false}
          value={key} onChange={event => setKey(event.target.value)} />
        <button type="button" className="btn" onClick={paste}>Paste</button>
        <button type="button" className="btn" aria-label={shown ? 'Hide key' : 'Show key'} onClick={() => setShown(!shown)}>{shown ? 'Hide' : 'Show'}</button>
      </div>
      <p className="mute">Get a key at {keySite}.</p>
      {error && <p role="alert" className="as-error">{error}</p>}
      <div className="buttons">
        <button type="button" className="btn" onClick={onCancel}>Cancel</button>
        <button type="submit" className="btn primary" disabled={!key.trim()}>Connect</button>
      </div>
    </form>
  )
}

function stateLine(provider: ProviderView): ReactNode {
  const { name } = PROVIDERS[provider.id]
  switch (provider.state) {
    case 'connecting': return <><Spinner />Connecting to {name}…</>
    case 'connected': return provider.ending ? `Connected with an API key ending ${provider.ending}` : 'Connected'
    case 'error': return provider.ending ? `Not working. API key ending ${provider.ending}` : 'Not connected'
    default: return 'Not connected'
  }
}

function ProviderRow({ provider, active }: { provider: ProviderView; active: ProviderId | null }) {
  // The question comes before the key field, so no key waits in the page for an answer.
  const [step, setStep] = useState<'closed' | 'switch' | 'key'>('closed')
  const [failed, setFailed] = useState<string | null>(null)
  // The key may still be on this Mac, so Disconnect stays to try again.
  const [stuck, setStuck] = useState(false)
  const { id, state, models, model } = provider
  const { name } = PROVIDERS[id]
  const other = active !== null && active !== id ? PROVIDERS[active].name : null
  const error = provider.error ?? failed
  const ask = (request: Parameters<typeof command>[0]) => {
    setFailed(null)
    void command(request).then(result => {
      if (!result.ok) setFailed(result.error)
      if (request.type === 'disconnect') setStuck(!result.ok)
    })
  }
  return (
    <li className="as-provider-row" aria-label={name}>
      <div className="line">
        <span className="tile" aria-hidden="true">{name[0]}</span>
        <div className="who">
          <strong>{name}</strong>
          <span className={state === 'connected' ? 'state ok' : 'state'}>{stateLine(provider)}</span>
        </div>
        {(state === 'off' || state === 'error') && step === 'closed' && (
          <button type="button" className="btn" onClick={() => setStep(other ? 'switch' : 'key')}>Add API key</button>
        )}
        {(state === 'connected' || provider.ending !== null || stuck) && <button type="button" className="btn" onClick={() => ask({ type: 'disconnect', provider: id })}>Disconnect</button>}
      </div>
      {step === 'closed' && error && <p role="alert" className="as-error">{error}</p>}
      {step === 'switch' && (
        <div className="as-switch-provider" role="group" aria-label={`Use ${name} instead of ${other ?? 'the other provider'}?`}>
          <span>Use {name} instead of {other ?? 'the other provider'}? Screen Buddy forgets the {other ?? 'other'} key once {name} is connected.</span>
          <button type="button" className="btn" onClick={() => setStep('closed')}>Keep {other ?? 'it'}</button>
          <button type="button" className="btn primary" onClick={() => setStep('key')}>Use {name}</button>
        </div>
      )}
      {step === 'key' && (
        <KeyForm provider={id} onCancel={() => setStep('closed')} onConnect={(key) => {
          setStep('closed')
          ask({ type: 'connect', provider: id, key })
        }} />
      )}
      {state === 'connected' && (
        <label className="model">
          Model
          <select className="btn" value={model ?? ''} onChange={event => ask({ type: 'model', provider: id, model: event.target.value || null })}>
            <option value="">Default</option>
            {model !== null && !models.some(m => m.id === model) && <option value={model}>{model}</option>}
            {models.map(m => <option key={m.id} value={m.id}>{m.name}</option>)}
          </select>
        </label>
      )}
    </li>
  )
}

function Switch({ label, on, onChange }: { label: string; on: boolean; onChange?: (on: boolean) => void }) {
  const id = useId()
  return (
    <div className="as-switch">
      <span id={id}>{label}</span>
      <button type="button" role="switch" aria-checked={on} aria-labelledby={id} disabled={!onChange} onClick={() => onChange?.(!on)}><i /></button>
    </div>
  )
}

/** The AI assistant card. Knows nothing about the dialog, so it can move into a full Settings sheet. */
export function AssistantSettings({ view }: { view: AssistantView }) {
  const [failed, setFailed] = useState<string | null>(null)
  const provider = view.active ? PROVIDERS[view.active].name : 'your provider'
  return (
    <section className="as-settings" aria-labelledby="assistant-settings-title">
      <h4 id="assistant-settings-title">AI assistant</h4>
      <p className="mute">Connect your own account so the assistant can help build and run the service.</p>
      <ul className="providers" aria-label="Providers">
        {view.providers.map(p => <ProviderRow key={p.id} provider={p} active={view.active} />)}
      </ul>
      <p className="mute">A chat subscription isn't the same as API access. Connect with an API key from the provider's site. Your provider bills you, not Screen Buddy.</p>
      <Switch label="Ask before anything changes the screens while you're live (always on)" on />
      <Switch label="Let the assistant press Next and Prev without asking" on={view.letStep} onChange={(on) => {
        setFailed(null)
        void command({ type: 'let_step', on }).then(result => { if (!result.ok) setFailed(result.error) })
      }} />
      {failed && <p role="alert" className="as-error">{failed}</p>}
      <p className="mute">Requests go to {provider}. Your provider bills you, not Screen Buddy.</p>
      <details>
        <summary>What can the assistant see?</summary>
        <div className="sees">
          <div><strong>It sees</strong><ul>{SEES.map(text => <li key={text}>{text}</li>)}</ul></div>
          <div><strong>It does not see</strong><ul>{NEVER_SEES.map(text => <li key={text}>{text}</li>)}</ul></div>
        </div>
      </details>
    </section>
  )
}

const close = () => update({ settings: false })

/** Cards come along: while this is open the rest of the window cannot be clicked. */
export function SettingsDialog({ children }: { children: ReactNode }) {
  const { view } = useAssistant()
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const dialog = ref.current
    dialog?.showModal()
    // The browser focuses the first button; the dialog itself is safer, no key press can then answer anything.
    dialog?.focus()
    return () => dialog?.close()
  }, [])
  return (
    <dialog ref={ref} tabIndex={-1} className="assistant-dialog panel" aria-labelledby="assistant-dialog-title" onCancel={(event) => {
      event.preventDefault()
      close()
    }}>
      <header>
        <h2 id="assistant-dialog-title">Settings</h2>
        <button type="button" className="as-close" aria-label="Close settings" onClick={close}>×</button>
      </header>
      <h3>Connections</h3>
      <AssistantSettings view={view} />
      {children}
    </dialog>
  )
}
