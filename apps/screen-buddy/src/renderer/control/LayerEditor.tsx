// Lower third and Overlay editors (spec 13.7): popovers from their pucks. Show sends `set_layer_content`.
import { useState } from 'react'
import type { Action, LowerThird, Overlay } from '../../shared/model'
import type { ControlView } from '../../shared/view'
import { act, Popover } from './parts'
import { SpellInput } from './spelling/SpellField'

const text = (data: FormData, name: string): string => {
  const value = data.get(name)
  return typeof value === 'string' ? value : ''
}

export type Editing = 'lowerThird' | 'overlay'

export function LayerEditor({ view, layer, onClose }: { view: ControlView; layer: Editing; onClose: () => void }) {
  const content = view.layers.find(l => l.kind === layer)?.content
  const [error, setError] = useState<string | null>(null)
  const show = async (action: Action) => {
    const result = await act(action)
    if (result?.ok) onClose()
    else setError(result?.error ?? 'Could not show that.')
  }
  return (
    <Popover label={layer === 'lowerThird' ? 'Lower third' : 'Overlay'} className="layer-editor" onClose={onClose}>
      {layer === 'lowerThird'
        ? <LowerThirdForm content={content && 'title' in content ? content : undefined} onShow={show} />
        : <OverlayForm view={view} content={content && 'type' in content ? content : undefined} onShow={show} />}
      {error && <span role="alert" className="error">{error}</span>}
      <button type="button" className="btn" onClick={onClose}>Cancel</button>
    </Popover>
  )
}

function LowerThirdForm({ content, onShow }: { content: LowerThird | undefined; onShow: (action: Action) => Promise<void> }) {
  return (
    <form onSubmit={event => {
      event.preventDefault()
      const data = new FormData(event.currentTarget)
      void onShow({ type: 'set_layer_content', layer: 'lowerThird', content: { title: text(data, 'title'), subtitle: text(data, 'subtitle') } })
    }}>
      <h3>Lower third</h3>
      <label>Title<SpellInput name="title" autoFocus defaultValue={content?.title ?? ''} placeholder="Pastor Ana Lee" /></label>
      <label>Subtitle<SpellInput name="subtitle" defaultValue={content?.subtitle ?? ''} placeholder="Lead pastor" /></label>
      <button type="submit" className="btn primary">Show</button>
    </form>
  )
}

function OverlayForm({ view, content, onShow }: { view: ControlView; content: Overlay | undefined; onShow: (action: Action) => Promise<void> }) {
  const [kind, setKind] = useState<Overlay['type']>(content?.type ?? 'clock')
  const countdowns = view.items.filter(i => i.kind === 'countdown')
  return (
    <form onSubmit={event => {
      event.preventDefault()
      const data = new FormData(event.currentTarget)
      const field = (name: string) => text(data, name)
      const overlay = kind === 'countdown'
        ? { type: 'countdown' as const, itemId: field('itemId') }
        : kind === 'clock'
          ? { type: 'clock' as const, hour24: field('hour') === '24' }
          : { type: 'message' as const, text: field('text'), placement: field('placement') === 'banner' ? 'banner' as const : 'chip' as const }
      void onShow({ type: 'set_layer_content', layer: 'overlay', content: overlay })
    }}>
      <h3>Overlay</h3>
      <div className="segmented" role="radiogroup" aria-label="Overlay kind">
        {(['countdown', 'clock', 'message'] as const).map(k => (
          <button key={k} type="button" role="radio" aria-checked={kind === k} className={kind === k ? 'on' : ''} onClick={() => setKind(k)}>
            {{ countdown: 'Countdown', clock: 'Clock', message: 'Message' }[k]}
          </button>
        ))}
      </div>
      {kind === 'countdown' && (countdowns.length
        ? <label>Countdown
            <select name="itemId" defaultValue={content?.type === 'countdown' ? content.itemId : countdowns[0]?.id}>
              {countdowns.map(c => <option key={c.id} value={c.id}>{c.title} · {c.countdown}</option>)}
            </select>
          </label>
        : <span className="mute">Add a Countdown item to the service first.</span>)}
      {kind === 'clock' && <label>Hours
        <select name="hour" defaultValue={content?.type === 'clock' && content.hour24 ? '24' : '12'}>
          <option value="12">12 hour</option><option value="24">24 hour</option>
        </select>
      </label>}
      {kind === 'message' && <>
        <label>Message<SpellInput name="text" autoFocus defaultValue={content?.type === 'message' ? content.text : ''} placeholder="Welcome! Service starts soon." /></label>
        <label>Placement
          <select name="placement" defaultValue={content?.type === 'message' ? content.placement : 'chip'}>
            <option value="chip">Top right chip</option><option value="banner">Bottom banner</option>
          </select>
        </label>
      </>}
      <button type="submit" className="btn primary" disabled={kind === 'countdown' && !countdowns.length}>Show</button>
    </form>
  )
}
