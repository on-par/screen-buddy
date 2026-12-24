import { useState } from 'react'
import { warn } from '../../shared/warn'
import { Popover } from './parts'

/** Start a service from a saved template, or save this service as one. */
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
  const create = (name: string) => {
    onClose()
    window.files.createFromTemplate(name).catch((reason: unknown) => warn('template-create', reason))
  }
  return (
    <Popover label="Templates" onClose={onClose}>
      <h3>New service from a template</h3>
      <div className="library-results">
        {names.map(name => <button key={name} type="button" className="row" aria-label={'New service from ' + name} onClick={() => create(name)}>
          {name}
        </button>)}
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
