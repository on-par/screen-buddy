import type { ControlView } from '../../shared/view'
import { OwnStyle } from './Build'
import { MusicIcon } from './icons'
import { Preview } from './Preview'
import { act } from './parts'

/** Cue rail (spec 4.2, 13.5): the service's item tabs, and the selected item's cues. */
export function CueRail({ view, railRef, onPaste }: { view: ControlView; railRef: (el: HTMLElement | null) => (() => void) | undefined; onPaste: () => void }) {
  const item = view.items.find((i) => i.id === view.selectedItemId)
  const liveHere = view.live?.itemId === item?.id ? view.live?.cueIndex : undefined
  const nextHere = view.next?.itemId === item?.id ? view.next?.cueIndex : undefined
  return (
    <section ref={railRef} className="rail glass" aria-label="Cues">
      <div className="rail-head">
        <h2>{item?.title ?? 'Service'}</h2>
        <span className="mute">
          {item ? `${liveHere === undefined ? '–' : liveHere + 1} / ${item.cues.length}` : `${view.items.length} items`}
        </span>
        <div role="tablist" aria-label="Service items">
          {view.items.map((i) => (
            <button
              key={i.id}
              type="button"
              role="tab"
              className="service-tab"
              aria-selected={i.id === view.selectedItemId}
              onClick={() => void act({ type: 'select_item', itemId: i.id })}
            >
              <MusicIcon />
              {i.title}
              {i.style && <OwnStyle />}
            </button>
          ))}
        </div>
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
            >
              <div className="thumb">
                <Preview snapshot={cue.thumb} label={cue.lines.join('\n')} />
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
