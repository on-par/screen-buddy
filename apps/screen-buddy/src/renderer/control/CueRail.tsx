import { MusicToggle } from './MusicBar'
import { VideoEndPicker } from './VideoEndPicker'
import { MediaThumbnail } from './MediaThumbnail'
import type { CueRef } from '../../shared/model'
import type { ControlView } from '../../shared/view'
import { Preview } from './Preview'
import { act } from './parts'

/** Cue rail (spec 4.2, 13.5): the service's item tabs, and the selected item's cues. */
export function CueRail({ view, railRef, onEdit, onSlideMenu, onPaste }: { view: ControlView; railRef: (el: HTMLElement | null) => (() => void) | undefined; onEdit: (itemId: string) => void; onSlideMenu: (cue: CueRef & { slideId: string }, x: number, y: number) => void; onPaste: () => void }) {
  const item = view.items.find((i) => i.id === view.selectedItemId)
  const selectedVideo = item?.cues.length === 1 ? item.cues[0]?.video : undefined
  const selectedMusic = item?.cues.length === 1 ? item.cues[0]?.music : undefined
  const liveHere = view.live?.itemId === item?.id ? view.live?.cueIndex : undefined
  const nextHere = view.next?.itemId === item?.id ? view.next?.cueIndex : undefined
  return (
    <section ref={railRef} className="rail panel" aria-label="Cues">
      <div className="rail-head">
        <h2>{item?.title ?? 'Service'}</h2>
        <span className="mute">
          {item ? `${liveHere === undefined ? '–' : liveHere + 1} / ${item.cues.length}` : `${view.items.length} items`}
        </span>
        {(item?.kind === 'song' || item?.kind === 'text') &&
          <button type="button" className="btn" onClick={() => onEdit(item.id)}>Edit slides</button>}
        {item && selectedVideo && liveHere === undefined && <VideoEndPicker itemId={item.id} {...selectedVideo} />}
        {item && selectedMusic && view.video?.itemId !== item.id && <MusicToggle itemId={item.id} {...selectedMusic} />}
        <div className="rail-hints">
          <span className="kbd">←</span>
          <span className="kbd">→</span> move <span className="kbd">Space</span> go
        </div>
      </div>
      {!view.items.length && (
        <div className="rail-empty">
          <span>
            <strong>Cues show up here</strong> · Paste lyrics or add an item, then click a cue to go live.
          </span>
          <button type="button" className="btn primary" onClick={onPaste}>
            Paste lyrics
          </button>
        </div>
      )}
      {item?.countdown && (
        <div className="rail-empty countdown-card">
          <span>Countdown · {item.countdown}</span>
          <button type="button" className="btn primary"
            onClick={() => void act({ type: 'set_layer_content', layer: 'overlay', content: { type: 'countdown', itemId: item.id } })}>
            Start
          </button>
        </div>
      )}
      <div className="cues">
        {item?.cues.map((cue) => {
          const state = cue.cueIndex === liveHere ? (view.onAir ? 'live' : 'selected') : cue.cueIndex === nextHere ? 'next' : ''
          const pill = { live: 'LIVE', selected: 'PREVIEW', next: 'NEXT', '': '' }[state]
          return (
            <button
              key={cue.cueIndex}
              type="button"
              className={`cue ${state}`}
              aria-label={`Cue ${cue.number} ${cue.section}`}
              aria-current={state === 'live' || state === 'selected' ? 'true' : undefined}
              onClick={() => void act({ type: 'go_to_cue', itemId: item.id, cueIndex: cue.cueIndex })}
              onContextMenu={(event) => {
                if (cue.media) return
                event.preventDefault()
                onSlideMenu({ itemId: item.id, cueIndex: cue.cueIndex, slideId: cue.slideId }, event.clientX, event.clientY)
              }}
            >
              <div className="thumb">
                {cue.media ? <MediaThumbnail cue={cue} /> : <Preview snapshot={cue.thumb} label={cue.lines.join('\n')} />}
              </div>
              <div className="meta">
                <span className="mono">{cue.number}</span>
                {cue.section}
                {pill && <span className={`pill ${state === 'selected' ? 'preview' : state}`}>{pill}</span>}
              </div>
            </button>
          )
        })}
      </div>
    </section>
  )
}
