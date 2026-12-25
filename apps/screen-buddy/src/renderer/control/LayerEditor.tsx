// Lower third and Overlay editors (spec 13.7): popovers from their pucks. Show sends `set_layer_content`.
// Lower thirds can also be saved on this Mac and shown again with one click.
import { useState } from 'react'
import { MAX_HIDE_AFTER, type Action, type LowerThird, type Overlay } from '../../shared/model'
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
  const send = async (action: Action) => {
    const result = await act(action)
    setError(result?.ok ? null : result?.error ?? 'Could not do that.')
    return result?.ok === true
  }
  const show = async (action: Action) => {
    if (await send(action)) onClose()
  }
  return (
    <Popover label={layer === 'lowerThird' ? 'Lower third' : 'Overlay'} className="layer-editor" onClose={onClose}>
      {layer === 'lowerThird'
        ? <LowerThirdForm view={view} content={content && 'title' in content ? content : undefined} onShow={show} onSend={send} />
        : <OverlayForm view={view} content={content && 'type' in content ? content : undefined} onShow={show} />}
      {error && <span role="alert" className="error">{error}</span>}
      <button type="button" className="btn" onClick={onClose}>Cancel</button>
    </Popover>
  )
}

const sameWords = (a: LowerThird, b: LowerThird) => a.title === b.title && a.subtitle === b.subtitle
const contentOf = ({ title, subtitle, hideAfter }: LowerThird): LowerThird => ({ title, subtitle, ...(hideAfter !== undefined && { hideAfter }) })

/** Saved lower thirds, one click to show each, then the form. Save keeps one ready without putting it on screen. */
function LowerThirdForm({ view, content, onShow, onSend }: {
  view: ControlView
  content: LowerThird | undefined
  onShow: (action: Action) => Promise<void>
  onSend: (action: Action) => Promise<boolean>
}) {
  // A new object is a fresh form: the one being edited, or a blank one after Save.
  const [draft, setDraft] = useState<{ key: number; id?: string; content?: LowerThird }>({ key: 0, ...(content && { content }) })
  const fill = (next: { id?: string; content?: LowerThird }) => setDraft({ key: draft.key + 1, ...next })
  const showing = content && !view.layers.find(l => l.kind === 'lowerThird')?.cleared ? content : null
  const show = (lowerThird: LowerThird) => void onShow({ type: 'set_layer_content', layer: 'lowerThird', content: lowerThird })
  const save = async (lowerThird: LowerThird) => {
    if (await onSend({ type: 'save_lower_third', content: lowerThird, ...(draft.id !== undefined && { id: draft.id }) })) fill({})
  }
  const remove = async (id: string) => {
    if (await onSend({ type: 'delete_lower_third', id }) && draft.id === id) fill({})
  }
  return (<>
    <h3>Lower third</h3>
    {view.lowerThirds.length > 0 && <ul className="saved-lower-thirds" aria-label="Saved lower thirds">
      {view.lowerThirds.map(saved => {
        const name = saved.title || saved.subtitle
        const live = showing !== null && sameWords(saved, showing)
        return (
          <li key={saved.id}>
            <button type="button" className="row" aria-label={`Show ${name}`} data-showing={live} onClick={() => show(contentOf(saved))}>
              <span>{name}{saved.title && saved.subtitle && <small>{saved.subtitle}</small>}</span>
              <small>{[live && 'Showing', saved.hideAfter && `${saved.hideAfter} s`].filter(Boolean).join(' · ')}</small>
            </button>
            <button type="button" className="btn" aria-label={`Edit ${name}`} title="Edit" aria-pressed={draft.id === saved.id}
              onClick={() => fill({ id: saved.id, content: saved })}>✎</button>
            <button type="button" className="btn" aria-label={`Delete ${name}`} title="Delete" onClick={() => void remove(saved.id)}>×</button>
          </li>
        )
      })}
    </ul>}
    <form key={draft.key} onSubmit={event => {
      event.preventDefault()
      const data = new FormData(event.currentTarget)
      const seconds = text(data, 'hideAfter')
      const lowerThird = { title: text(data, 'title'), subtitle: text(data, 'subtitle'), ...(seconds && { hideAfter: Number(seconds) }) }
      const { submitter } = event.nativeEvent
      if (submitter?.getAttribute('value') === 'save') void save(lowerThird)
      else show(lowerThird)
    }}>
      <label>Title<SpellInput name="title" autoFocus defaultValue={draft.content?.title ?? ''} placeholder="Pastor Ana Lee" /></label>
      <label>Subtitle<SpellInput name="subtitle" defaultValue={draft.content?.subtitle ?? ''} placeholder="Lead pastor" /></label>
      <label>Hide after (seconds)<input name="hideAfter" type="number" min="1" max={MAX_HIDE_AFTER} step="1"
        defaultValue={draft.content?.hideAfter ?? ''} placeholder="Stays until cleared" /></label>
      <div className="buttons">
        {/* Enter presses the first button, so correcting a saved name saves it and never puts it on screen. */}
        {draft.id !== undefined && <button type="submit" className="btn primary" value="save">Save changes</button>}
        <button type="submit" className={draft.id === undefined ? 'btn primary' : 'btn'}>Show</button>
        {draft.id === undefined && <button type="submit" className="btn" value="save">Save for later</button>}
      </div>
    </form>
  </>)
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
