// The media bin: a tray under the slides with every picture, video and sound this service has. Drag one onto a slide
// or into the service order, or select it and use the buttons, which do the same without a mouse drag.
import { useState } from 'react'
import { slideMedia, type BackgroundSpec } from '../../shared/media'
import type { ActionResult } from '../../shared/model'
import type { ControlView, CueView, MediaView } from '../../shared/view'
import { warn } from '../../shared/warn'
import { startMediaDrag } from './media-drag'
import { MediaThumbnail } from './MediaThumbnail'
import { act, Popover, type RequestChange } from './parts'
import { Preview } from './Preview'

interface Props {
  view: ControlView
  request: RequestChange
  onError: (message: string) => void
  putMedia: (cue: { itemId: string; slideId: string }, path: string) => void
  onClose: () => void
}

/** A bin file drawn as the cue it would be. */
export const asCue = ({ file, duration }: MediaView): CueView => ({
  cueIndex: 0, slideId: '', number: '', section: '', lines: [], media: file.kind, ...(duration !== null && { duration }),
  thumb: { layers: [{ kind: 'media', media: file, fit: 'fill', opacity: 1 }], transition: { kind: 'cut' }, at: 0 },
})

export function MediaBin({ view, request, onError, putMedia, onClose }: Props) {
  const [query, setQuery] = useState('')
  const [path, setPath] = useState<string | null>(null)
  const [adding, setAdding] = useState(false)
  const needle = query.trim().toLowerCase()
  const matches = view.media.filter(({ file }) => file.name.toLowerCase().includes(needle) || file.kind.includes(needle))
  const chosen = view.media.find(({ file }) => file.path === path)
  const item = view.items.find(i => i.id === view.selectedItemId)
  const slide = item?.kind === 'song' || item?.kind === 'text'
    ? item.cues[view.live?.itemId === item.id ? view.live.cueIndex : 0] : undefined
  const picture = chosen && chosen.file.kind !== 'audio'

  async function report(result: Promise<ActionResult | null>) {
    try {
      const response = await result
      if (!response?.ok) onError(response?.error ?? 'Could not update media.')
    } catch (error) {
      warn('media-bin', error)
      onError('Could not update media.')
    }
  }

  function backdrop(itemId?: string) {
    if (!chosen) return
    const spec = slideMedia(chosen.file, view.defaultBackground.spec)
    const name = itemId ? `“${item?.title ?? ''}”` : 'all songs'
    request(`Put ${chosen.file.name} behind ${name}?`, () =>
      void report(act(itemId ? { type: 'set_item_background', itemId, spec } : { type: 'set_default_background', spec })))
  }

  return (
    <section className="media-bin panel" aria-label="Media bin">
      <header>
        <h2>Media</h2>
        <button type="button" className="btn" disabled={adding} onClick={() => {
          setAdding(true)
          void report(window.media.add(true)).finally(() => setAdding(false))
        }}>{adding ? 'Adding…' : 'Add media…'}</button>
        <Backgrounds key={item?.id} view={view} request={request} report={report} />
        {!!view.media.length && <input type="search" placeholder="Find media" aria-label="Find media" value={query} onChange={event => setQuery(event.target.value)} />}
        <button type="button" className="close" aria-label="Close media bin" onClick={onClose}>×</button>
      </header>
      {chosen && (
        <div className="media-actions" role="group" aria-label={`Use ${chosen.file.name}`}>
          <strong>{chosen.file.name}</strong>
          {picture && item && slide && <button type="button" className="btn" onClick={() => putMedia({ itemId: item.id, slideId: slide.slideId }, chosen.file.path)}>
            Put on slide {slide.number}
          </button>}
          {picture && item?.kind === 'song' && <button type="button" className="btn" onClick={() => backdrop(item.id)}>Behind this song</button>}
          {picture && <button type="button" className="btn" onClick={() => backdrop()}>Behind all songs</button>}
          <button type="button" className="btn" onClick={() => void report(act({ type: 'add_bin_cue', path: chosen.file.path }))}>Add to service</button>
          <button type="button" className="btn" disabled={chosen.used} title={chosen.used ? 'The service uses this file' : 'The file stays on this Mac'}
            onClick={() => void report(act({ type: 'remove_from_bin', path: chosen.file.path }))}>Remove</button>
        </div>
      )}
      <div className="media-tiles">
        {matches.map(entry => (
          <button key={entry.file.path} type="button" draggable aria-pressed={entry.file.path === path} aria-label={entry.file.name}
            title={`${entry.file.name} · Drag onto a slide or into the service`}
            onDragStart={event => startMediaDrag(event.dataTransfer, entry.file)}
            onClick={() => setPath(entry.file.path === path ? null : entry.file.path)}>
            <MediaThumbnail cue={asCue(entry)} />
            <span className="small">{entry.file.name}</span>
          </button>
        ))}
        {!view.media.length && <span className="mute hint">Add pictures, videos or sound here, then drag them onto a slide.</span>}
        {!!view.media.length && !matches.length && <span className="mute hint">No matching media.</span>}
      </div>
    </section>
  )
}

/** What plays behind songs, and how dark it is. */
function Backgrounds({ view, request, report }: { view: ControlView; request: RequestChange; report: (result: Promise<ActionResult | null>) => Promise<void> }) {
  const [scope, setScope] = useState<'default' | 'song' | null>(null)
  const [draftDim, setDraftDim] = useState<number | null>(null)
  const song = view.items.find(item => item.id === view.selectedItemId && item.kind === 'song')
  const target = scope === 'song' ? song : undefined
  const source = (target && view.songBackground) ?? view.defaultBackground
  const dim = draftDim ?? source.spec.dim
  const percent = Math.round(dim * 100)

  function selectScope(next: typeof scope) {
    setDraftDim(null)
    setScope(next)
  }

  function pick(media?: BackgroundSpec['media'] | null) {
    const spec = media ? { media, dim } : null
    selectScope(null)
    const label = target ? 'the background for “' + target.title + '”' : 'the default song background'
    request(media === null ? 'Reset ' + label + '?' : 'Apply ' + label + ' with ' + percent + '% dimming?', () => {
      void report(media === undefined
        ? window.media.background(target?.id, view.onAir, dim)
        : act(target ? { type: 'set_item_background', itemId: target.id, spec } : { type: 'set_default_background', spec }))
    })
  }

  return (
    <div className="anchor">
      <button type="button" className="btn" aria-expanded={!!scope} onClick={() => selectScope(scope ? null : 'default')}>Background…</button>
      {scope && (
        <Popover onClose={() => selectScope(null)} label="Background">
          <h3>Background</h3>
          {song && <div className="media-row">
            <button type="button" className="btn" aria-pressed={!target} onClick={() => selectScope('default')}>All songs</button>
            <button type="button" className="btn" aria-pressed={!!target} onClick={() => selectScope('song')}>This song</button>
          </div>}
          <span className="small mute">{target ? target.title : 'All songs'} · {source.name}{target && !view.songBackground && ' (inherited)'}</span>
          <div className="dim-preview">
            <Preview label="Background preview" snapshot={{
              layers: [{ kind: 'background', media: source.spec.media, opacity: view.layers.find(l => l.kind === 'background')?.opacity ?? 1, dim }],
              at: 0, transition: { kind: 'cut' },
            }} />
            <label>
              <span>Dim <strong>{percent}%</strong></span>
              <input type="range" min={0} max={80} value={percent} aria-label="Background dimming"
                aria-valuetext={percent + '%'} onChange={event => setDraftDim(event.currentTarget.valueAsNumber / 100)} />
            </label>
          </div>
          <div className="media-row">
            <button type="button" className="btn" disabled={!dim} onClick={() => setDraftDim(0)}>No dim</button>
            <button type="button" className="btn primary" disabled={dim === source.spec.dim}
              onClick={() => pick(source.spec.media)}>Apply dim</button>
          </div>
          <button type="button" className="row" onClick={() => pick()}>Video or image… <small>Loops, muted</small></button>
          <button type="button" className="row" onClick={() => pick({ type: 'media', ref: { type: 'builtin', id: 'aurora' } })}>Aurora</button>
          <button type="button" className="row" onClick={() => pick({ type: 'color', value: '#0b0c10' })}>Plain dark</button>
          <button type="button" className="row" onClick={() => pick(null)}>{target ? 'Use default' : 'Reset default'}</button>
        </Popover>
      )}
    </div>
  )
}
