import { useState } from 'react'
import type { BackgroundSpec } from '../../shared/media'
import type { ActionResult } from '../../shared/model'
import type { ControlView } from '../../shared/view'
import { warn } from '../../shared/warn'
import { MediaThumbnail } from './MediaThumbnail'
import { act, Popover } from './parts'
import './media-dock.css'

interface Props {
  view: ControlView
  request: (description: string, apply: () => void) => void
  onError: (message: string) => void
}

export function MediaDock({ view, request, onError }: Props) {
  const [query, setQuery] = useState('')
  const [scope, setScope] = useState<'default' | 'song' | null>(null)
  const song = view.items.find(item => item.id === view.selectedItemId && item.kind === 'song')
  const target = scope === 'song' ? song : undefined
  const entries = view.items.flatMap(item => item.kind === 'media'
    ? item.cues.map(cue => ({ item, cue, file: cue.thumb.layers.find(layer => layer.kind === 'media')?.media }))
    : [])
  const needle = query.trim().toLowerCase()
  const assets = scope ? entries.filter(({ file }) => file && file.kind !== 'audio') : entries
  const matches = assets.filter(({ item, file, cue }) =>
    [item.title, file?.name, cue.media].some(value => value?.toLowerCase().includes(needle)))

  async function report(result: Promise<ActionResult | null>) {
    try {
      const response = await result
      if (!response?.ok) onError(response?.error ?? 'Could not update media.')
    } catch (error) {
      warn('media-dock', error)
      onError('Could not update media.')
    }
  }

  function pick(spec?: BackgroundSpec | null) {
    setScope(null)
    request(target ? 'Change the background for “' + target.title + '”?' : 'Change the default song background?', () => {
      void report(spec === undefined
        ? window.media.background(target?.id, view.onAir)
        : act(target ? { type: 'set_item_background', itemId: target.id, spec } : { type: 'set_default_background', spec }))
    })
  }

  return (
    <section className="media-dock" aria-label="Media dock">
      <div className="media-row">
        <button type="button" className="btn" onClick={() => void report(window.media.add())}>Add media…</button>
        <button type="button" className="btn" aria-expanded={!!scope} onClick={() => setScope(scope ? null : 'default')}>Background…</button>
      </div>
      <div className="media-source small">
        <span className="mute">{view.songBackground ? 'Song background' : 'Default background'}</span>
        <strong>{view.songBackground ?? view.defaultBackground}</strong>
      </div>
      {scope && (
        <Popover onClose={() => setScope(null)} label="Background">
          <h3>Background</h3>
          {song && <div className="media-row">
            <button type="button" className="btn" aria-pressed={!target} onClick={() => setScope('default')}>All songs</button>
            <button type="button" className="btn" aria-pressed={!!target} onClick={() => setScope('song')}>This song</button>
          </div>}
          <span className="small mute">{target ? target.title + ' · ' + (view.songBackground ?? 'Uses default') : 'Default · ' + view.defaultBackground}</span>
          <button type="button" className="row" onClick={() => pick()}>Video or image… <small>Loops, muted</small></button>
          <button type="button" className="row" onClick={() => pick({ media: { type: 'media', ref: { type: 'builtin', id: 'aurora' } }, dim: 0 })}>Aurora</button>
          <button type="button" className="row" onClick={() => pick({ media: { type: 'color', value: '#0b0c10' }, dim: 0 })}>Plain dark</button>
          <button type="button" className="row" onClick={() => pick(null)}>{target ? 'Use default' : 'Reset default'}</button>
          {!!assets.length && <span className="small mute">Or select an image or video below.</span>}
        </Popover>
      )}
      {!assets.length ? <span className="small mute">Drop media here to add cues.</span> : <>
        <span className="small mute">{scope ? 'Set background for ' + (target?.title ?? 'all songs') : 'Take a media cue'}</span>
        <input type="search" placeholder={scope ? 'Find a background' : 'Find media'} aria-label="Find media"
          value={query} onChange={event => setQuery(event.target.value)} />
        <div className="media-grid">
          {matches.map(({ item, cue, file }) => {
            const title = item.cues.length === 1 ? item.title : file?.name ?? item.title
            const live = view.live?.itemId === item.id && view.live.cueIndex === cue.cueIndex
            const label = scope ? 'Set background' : 'Take cue'
            return (
              <button key={item.id + '/' + cue.cueIndex} type="button" aria-label={label + ' ' + title} title={label + ' · ' + title}
                data-live={view.onAir && live} onClick={() => {
                  if (scope) {
                    if (file) pick({ media: { type: 'media', ref: file }, dim: 0 })
                  } else {
                    request('Take “' + title + '” live?', () => void report(act({ type: 'go_to_cue', itemId: item.id, cueIndex: cue.cueIndex })))
                  }
                }}>
                <MediaThumbnail cue={cue} />
                <span className="small">{title}</span>
              </button>
            )
          })}
        </div>
        {!matches.length && <span className="small mute">No matching media.</span>}
      </>}
    </section>
  )
}
