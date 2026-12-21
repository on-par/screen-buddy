import { useEffect, useRef, useState } from 'react'
import type { ControlView } from '../../shared/view'
import type { OverlayInput } from '../../shared/model'
import { act } from './parts'
import './graphics.css'

type Props = { layer: 'lowerThird' | 'overlay'; view: ControlView; close: () => void }
const modes = ['message', 'clock', 'countdown'] as const

export function GraphicEditor({ layer, view, close }: Props) {
  const dialog = useRef<HTMLDialogElement>(null)
  useEffect(() => { dialog.current?.showModal() }, [])
  const current = view.layers.find(l => l.kind === layer)?.thumb?.layers[0]
  const lower = current?.kind === 'lowerThird' ? current.content : null
  const overlay = current?.kind === 'overlay' ? current.content : null
  const message = overlay?.type === 'message' ? overlay : null
  const timer = overlay?.type === 'countdown' ? overlay : null
  const duration = timer ? (timer.endsAt - timer.startedAt) / 1000 : 300
  const timers = view.items.filter(item => item.kind === 'countdown')
  const credit = view.items.find(item => item.id === (view.onScreenItem ?? view.selectedItemId))?.credit
  const [title, setTitle] = useState(lower?.title ?? '')
  const [subtitle, setSubtitle] = useState(lower?.subtitle ?? '')
  const [mode, setMode] = useState<OverlayInput['type']>(overlay?.type ?? 'message')
  const [text, setText] = useState(message?.text ?? '')
  const [banner, setBanner] = useState(message?.placement === 'banner')
  const [hour24, setHour24] = useState(overlay?.type === 'clock' && overlay.hour24)
  const [itemId, setItem] = useState(timer?.itemId ?? '')
  const [minutes, setMinutes] = useState(String(Math.floor(duration / 60)))
  const [seconds, setSeconds] = useState(String(duration % 60))
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const name = layer === 'lowerThird' ? 'Lower third' : 'Overlay'

  function content(): OverlayInput {
    if (mode === 'message') return { type: mode, text, placement: banner ? 'banner' : 'chip' }
    if (mode === 'clock') return { type: mode, hour24 }
    return itemId ? { type: mode, itemId } : { type: mode, seconds: Number(minutes) * 60 + Number(seconds) }
  }

  async function show() {
    setBusy(true)
    const result = await act(layer === 'lowerThird'
      ? { type: 'set_layer_content', layer, content: { title, subtitle } }
      : { type: 'set_layer_content', layer, content: content() })
    if (result?.ok) return dialog.current?.close()
    setBusy(false)
    setError(result?.error ?? 'Could not show the graphic.')
  }

  return (
    <dialog ref={dialog} className="graphic-editor glass popover" aria-label={name} onClose={close}>
      <form onSubmit={event => { event.preventDefault(); void show() }} onChange={() => setError('')}>
        <h3>{name}</h3>
        {layer === 'lowerThird' ? <>
          <label>Title<input required value={title} onChange={event => setTitle(event.target.value)} /></label>
          <label>Subtitle<input value={subtitle} onChange={event => setSubtitle(event.target.value)} /></label>
          {credit && <button className="row" type="button" onClick={() => {
            setTitle(credit.title)
            setSubtitle(credit.subtitle)
            setError('')
          }}>Use song credits</button>}
        </> : <>
          <div className="graphic-options">
            {modes.map(option => <button type="button" className="btn" key={option} aria-pressed={mode === option}
              onClick={() => { setMode(option); setError('') }}>{option[0]?.toUpperCase()}{option.slice(1)}</button>)}
          </div>
          {mode === 'message' && <>
            <label>Message<input required value={text} onChange={event => setText(event.target.value)} /></label>
            <label>Placement<select value={banner ? 'banner' : 'chip'} onChange={event => setBanner(event.target.value === 'banner')}>
              <option value="chip">Top right chip</option>
              <option value="banner">Bottom banner</option>
            </select></label>
          </>}
          {mode === 'clock' && <label>Time format<select value={hour24 ? '24' : '12'} onChange={event => setHour24(event.target.value === '24')}>
            <option value="12">12-hour</option><option value="24">24-hour</option>
          </select></label>}
          {mode === 'countdown' && <>
            {(timers.length > 0 || itemId) && <label>Countdown<select value={itemId} onChange={event => setItem(event.target.value)}>
              <option value="">Custom duration</option>
              {itemId && !timers.some(t => t.id === itemId) && <option value={itemId} disabled>Removed countdown</option>}
              {timers.map(t => <option key={t.id} value={t.id}>{t.title} · {t.countdown}</option>)}
            </select></label>}
            {!itemId && <div className="graphic-options">
              <label>Minutes<input required type="number" min="0" value={minutes} onChange={event => setMinutes(event.target.value)} /></label>
              <label>Seconds<input required type="number" min="0" max="59" value={seconds} onChange={event => setSeconds(event.target.value)} /></label>
            </div>}
            <small className="mute">Showing the countdown starts it on Full and Stage screens.</small>
          </>}
        </>}
        {error && <span className="error" role="alert">{error}</span>}
        {view.onAir && <span className="error">Show updates live screens immediately.</span>}
        <div className="buttons">
          <button className="btn" type="button" onClick={() => dialog.current?.close()}>Cancel</button>
          <button className="btn primary" disabled={busy} type="submit">Show</button>
        </div>
      </form>
    </dialog>
  )
}
