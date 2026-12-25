import { useEffect, useState } from 'react'
import type { Action } from '../../shared/model'
import { overlayText } from '../../shared/overlay'
import type { ControlView } from '../../shared/view'
import { act, Popover } from './parts'
import { SpellInput } from './spelling/SpellField'
import './timers.css'

/** The operator, preview and both outputs read one countdown on the show's clock. */
export function Timers({ view }: { view: ControlView }) {
  const [open, setOpen] = useState(false)
  const [adding, setAdding] = useState(false)
  const [until, setUntil] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const overlay = view.layers.find(layer => layer.kind === 'overlay')
  const layer = overlay
  const timer = layer?.content && 'type' in layer.content && layer.content.type === 'countdown' ? layer.content : null
  const offset = overlay?.thumb?.clockOffset ?? 0
  const [now, setNow] = useState(Date.now)
  const paused = timer?.pausedAt !== undefined
  const endsAt = timer?.endsAt
  useEffect(() => {
    if (endsAt === undefined || paused) return undefined
    const interval = window.setInterval(() => {
      const current = Date.now()
      setNow(current)
      if (current + offset >= endsAt) window.clearInterval(interval)
    }, 250)
    return () => window.clearInterval(interval)
  }, [endsAt, offset, paused])

  const time = timer && overlayText(timer, Math.max(timer.startedAt ?? 0, now + offset))
  const timers = view.items.filter(item => item.kind === 'countdown')
  const active = timers.find(item => item.id === timer?.itemId)
  const hidden = overlay?.cleared
  const finished = time === '0:00'
  async function send(action: Action) {
    setBusy(true)
    setError('')
    const result = await act(action)
    setBusy(false)
    if (!result?.ok) setError(result?.error ?? 'Could not update the timer.')
    else if (action.type === 'add_countdown') setAdding(false)
  }
  function start(source: { itemId: string } | { seconds: number }) {
    void send({ type: 'set_layer_content', layer: 'overlay', content: { type: 'countdown', ...source, ...('itemId' in source && { nextDay: true }) } })
  }

  return (
    <div className="anchor">
      <button type="button" className="btn timer-toggle" aria-haspopup="dialog" aria-expanded={open}
        aria-label={time ? 'Timers · ' + time : 'Timers'} title="Start or pause a countdown"
        data-muted={hidden || paused} data-finished={finished}
        onClick={() => { setError(''); setOpen(!open) }}>
        {time ? <span>{paused ? 'Ⅱ ' : ''}{time}</span> : 'Timers'}
      </button>
      {open && (
        <Popover label="Timers" className="right timers" onClose={() => setOpen(false)}>
          <header><h3>Timers</h3>
            <button className="btn" type="button" onClick={() => { setAdding(!adding); setError('') }}>
              {adding ? 'Cancel' : '+ New timer'}
            </button>
          </header>
          {adding && (
            <form onSubmit={event => {
              event.preventDefault()
              const fields = new FormData(event.currentTarget)
              const title = fields.get('title')
              const target = fields.get('time')
              if (typeof title !== 'string') return
              const value = typeof target === 'string' ? { until: target }
                : { seconds: Number(fields.get('minutes')) * 60 + Number(fields.get('seconds')) }
              void send({ type: 'add_countdown', title, ...value })
            }}>
              <label>Name<SpellInput name="title" placeholder="Countdown" /></label>
              <div className="buttons">
                <button type="button" className="btn" aria-pressed={!until} onClick={() => setUntil(false)}>Duration</button>
                <button type="button" className="btn" aria-pressed={until} onClick={() => setUntil(true)}>Until</button>
              </div>
              {until ? <label>Next local time<input type="time" name="time" required /></label> :
                <div className="buttons">
                  <label>Minutes<input name="minutes" type="number" required min="0" defaultValue="5" /></label>
                  <label>Seconds<input name="seconds" type="number" required min="0" max="59" defaultValue="0" /></label>
                </div>}
              <button type="submit" className="btn primary" disabled={busy}>Add to service</button>
            </form>
          )}
          {timer && (
            <section className="timer-active">
              <header><strong>{active?.title ?? 'Countdown'}</strong>
                <span className="mono">{hidden ? 'Hidden' : view.onAir ? 'Live' : 'Preview'}</span>
              </header>
              <div role="timer">{time}</div>
              <span className="mute">{finished ? 'Finished' : paused ? 'Paused' : timer.until ? 'Until ' + timer.until : 'Running'}</span>
              <div className="buttons">
                {!timer.until && !finished &&
                  <button type="button" className="btn" disabled={busy}
                    onClick={() => void send({ type: 'set_countdown_paused', paused: !paused })}>
                    {paused ? 'Resume' : 'Pause'}
                  </button>}
                {(!timer.until || active) && <button type="button" className="btn" disabled={busy}
                  onClick={() => start(active ? { itemId: active.id } : { seconds: (timer.endsAt - (timer.startedAt ?? 0)) / 1000 })}>
                  Restart
                </button>}
                <button type="button" className="btn" disabled={busy}
                  onClick={() => void send({ type: hidden ? 'restore_layer' : 'clear_layer', layer: 'overlay' })}>
                  {hidden ? 'Show' : 'Hide'}
                </button>
              </div>
            </section>
          )}
          {error && <span className="error" role="alert">{error}</span>}
          <span className={view.onAir ? 'error' : 'mute'}>
            Starting a timer replaces the overlay on Full and Stage screens, and Stream screens set to show it{view.onAir ? ' immediately.' : ' when live.'}
          </span>
          <div className="buttons">
            {[1, 3, 5, 10].map(minutes => <button key={minutes} type="button" className="btn"
              aria-label={'Start ' + minutes + ' minute countdown'} disabled={busy}
              onClick={() => start({ seconds: minutes * 60 })}>{minutes} min</button>)}
          </div>
          {timers.length > 0 && <h3>Service timers</h3>}
          {timers.map(item => <button type="button" key={item.id} className="row" disabled={busy}
            onClick={() => start({ itemId: item.id })}>
            <span>{item.title}<small>{item.countdown}</small></span>
            {item.id === active?.id ? 'Restart' : 'Start'}
          </button>)}
        </Popover>
      )}
    </div>
  )
}
