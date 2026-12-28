import { useState } from 'react'
import { warn } from '../../shared/warn'
import { Popover } from './parts'

/** One template: start a service from it, rename it or delete it. */
function Template({ name, onClose }: { name: string; onClose: () => void }) {
  const [renaming, setRenaming] = useState(false)
  const [error, setError] = useState('')
  const rename = async (form: HTMLFormElement) => {
    const to = new FormData(form).get('name')
    const result = await window.files.renameTemplate(name, typeof to === 'string' ? to : '').catch((reason: unknown) => {
      warn('template-rename', reason)
      return { ok: false as const, error: 'Couldn’t rename the template.' }
    })
    if (result.ok) setRenaming(false)
    else setError(result.error)
  }
  /** Main answers in the show: a new service, or a question first. */
  const send = (what: 'createFromTemplate' | 'deleteTemplate') => {
    onClose()
    window.files[what](name).catch((reason: unknown) => warn('template', reason))
  }
  if (renaming) return (
    <form className="template" onSubmit={event => { event.preventDefault(); void rename(event.currentTarget) }}>
      {/* oxlint-disable-next-line jsx-a11y/no-autofocus -- Rename was just pressed: the name is what comes next */}
      <input name="name" aria-label={'New name for ' + name} defaultValue={name} autoFocus onFocus={event => event.target.select()} />
      <button type="submit" className="btn primary">Rename</button>
      <button type="button" className="btn" onClick={() => { setError(''); setRenaming(false) }}>Keep name</button>
      {error && <span role="alert" className="warn-text">{error}</span>}
    </form>
  )
  return (
    <div className="template">
      <button type="button" className="row" aria-label={'New service from ' + name} onClick={() => send('createFromTemplate')}>{name}</button>
      <button type="button" className="btn" aria-label={'Rename template ' + name} onClick={() => setRenaming(true)}>Rename</button>
      <button type="button" className="btn" aria-label={'Delete template ' + name} onClick={() => send('deleteTemplate')}>Delete…</button>
    </div>
  )
}

/** Start a service from a saved template, manage them, or save this service as one. */
export function Templates({ names, onClose }: { names: string[]; onClose: () => void }) {
  const [error, setError] = useState('')
  const save = async (form: HTMLFormElement) => {
    const name = new FormData(form).get('name')
    const result = await window.files.saveTemplate(typeof name === 'string' ? name : '').catch((reason: unknown) => {
      warn('template-save', reason)
      return { ok: false as const, error: 'Couldn’t save the template.' }
    })
    if (result.ok) onClose()
    else setError(result.error)
  }
  return (
    <Popover label="Templates" onClose={onClose}>
      <h3>New service from a template</h3>
      <div className="library-results">
        {names.map(name => <Template key={name} name={name} onClose={onClose} />)}
        {!names.length && <span className="mute">No templates yet. Save this service as one to reuse it.</span>}
      </div>
      <form onSubmit={event => { event.preventDefault(); void save(event.currentTarget) }}>
        <label>Save this service as a template<input name="name" placeholder="Sunday worship" /></label>
        {error && <span role="alert" className="warn-text">{error}</span>}
        <button type="submit" className="btn primary">Save template</button>
      </form>
      <button type="button" className="btn" onClick={onClose}>Cancel</button>
    </Popover>
  )
}
