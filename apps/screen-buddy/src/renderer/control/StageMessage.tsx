// The private message for Stage screens (issue 17). It is only on the toolbar while there is a Stage screen to show it.
import { useState } from 'react'
import type { Action } from '../../shared/model'
import type { ControlView } from '../../shared/view'
import { act, Popover } from './parts'
import { SpellInput } from './spelling/SpellField'

export function StageMessage({ view }: { view: ControlView }) {
  const [open, setOpen] = useState(false)
  const [error, setError] = useState('')
  const stages = view.screens.filter((s) => s.layout === 'stage')
  const message = view.stageMessage
  if (!stages.length && !message) return null
  const send = async (action: Action) => {
    const result = await act(action)
    if (result?.ok) setOpen(false)
    else setError(result?.error ?? 'Could not send that.')
  }
  return (
    <div className="anchor">
      <button type="button" className="btn stage-message" aria-haspopup="dialog" aria-expanded={open} data-on={message !== null}
        title={message ? `On ${message.to}: ${message.text}` : 'Send a private message to the stage'}
        onClick={() => { setError(''); setOpen(!open) }}>
        {message ? 'Message on stage' : 'Stage message'}
      </button>
      {open && (
        <Popover label="Stage message" className="right stage-message-form" onClose={() => setOpen(false)}>
          <form onSubmit={(event) => {
            event.preventDefault()
            const data = new FormData(event.currentTarget)
            const field = (name: string) => {
              const value = data.get(name)
              return typeof value === 'string' ? value : ''
            }
            const seconds = Number(field('seconds'))
            void send({ type: 'set_stage_message', text: field('text'), screenId: field('to') || null, ...(seconds && { seconds }) })
          }}>
            <h3>Stage message</h3>
            {message && <span className="mute">On {message.to} now: {message.text}</span>}
            <label>Message<SpellInput name="text" autoFocus placeholder="Five minutes left" /></label>
            <label>Show on
              <select name="to" defaultValue="">
                <option value="">All Stage screens</option>
                {stages.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
              </select>
            </label>
            <label>Keep it up
              <select name="seconds" defaultValue="0">
                <option value="0">Until I dismiss it</option>
                <option value="10">10 seconds</option>
                <option value="30">30 seconds</option>
                <option value="60">1 minute</option>
              </select>
            </label>
            <span className="mute">Only Stage screens show this. The audience never sees it.</span>
            {error && <span role="alert" className="error">{error}</span>}
            <div className="buttons">
              {message && <button type="button" className="btn" onClick={() => void send({ type: 'clear_stage_message' })}>Dismiss</button>}
              <button type="submit" className="btn primary">Send</button>
            </div>
          </form>
        </Popover>
      )}
    </div>
  )
}
