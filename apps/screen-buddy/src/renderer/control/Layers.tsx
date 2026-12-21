import { useState } from 'react'
import { GraphicEditor } from './GraphicEditor'
import type { ControlView } from '../../shared/view'
import { Preview } from './Preview'
import { toggle } from '../../shared/keys'
import { act } from './parts'

const LAYER_NAMES = { background: 'Background', slide: 'Slide', lowerThird: 'Lower third', overlay: 'Overlay' } as const

/** Layers dock (spec 4.2): four pucks, top to bottom Overlay, Lower third, Slide, Background, then the clear buttons. */
export function Layers({ view }: { view: ControlView }) {
  const [editing, edit] = useState<'lowerThird' | 'overlay' | null>(null)
  const slide = view.layers.find((l) => l.kind === 'slide')
  const anyShown = view.layers.some((l) => !l.empty && !l.cleared)
  return (
    <aside className="dock glass" aria-label="Layers">
      <h2>Layers</h2>
      {view.layers.map((layer) => (
        <div
          key={layer.kind}
          className={`puck layer-${layer.kind}${layer.cleared && !layer.empty ? ' cleared' : ''}`}
          aria-label={`${LAYER_NAMES[layer.kind]} layer`}
          data-state={layer.empty ? 'empty' : layer.cleared ? 'cleared' : 'filled'}
        >
          {(layer.kind === 'lowerThird' || layer.kind === 'overlay') && (
            <button className="graphic-edit" type="button" aria-haspopup="dialog"
              aria-label={`Edit ${LAYER_NAMES[layer.kind].toLowerCase()}`}
              title={`Edit ${LAYER_NAMES[layer.kind].toLowerCase()}`}
              onClick={() => edit(layer.kind === 'lowerThird' ? 'lowerThird' : 'overlay')} />
          )}
          {layer.thumb ? (
            <div className="thumb">
              <Preview snapshot={layer.thumb} label={layer.name} />
            </div>
          ) : (
            <div className="thumb empty">{layer.empty ? '+' : '♫'}</div>
          )}
          <div className="text">
            <div className="name">{layer.name}</div>
            <div className="detail">{layer.detail}</div>
          </div>
          <button
            type="button"
            className="layer-toggle"
            disabled={layer.empty}
            aria-label={`${layer.cleared ? 'Restore' : 'Clear'} ${LAYER_NAMES[layer.kind]} ${layer.key}`}
            onClick={() => void act(toggle(layer.kind, view.layers))}
          >
            {!layer.empty && (layer.cleared ? 'Restore ' : 'Clear ')}
            <span className="kbd">{layer.key}</span>
          </button>
        </div>
      ))}
      {editing && <GraphicEditor layer={editing} view={view} close={() => edit(null)} />}
      <div className="clears">
        <button
          type="button"
          className="btn"
          disabled={!slide || slide.empty}
          onClick={() => void act(toggle('slide', view.layers))}
        >
          {slide?.cleared ? 'Restore text' : 'Clear text'} <span className="kbd">F2</span>
        </button>
        <button type="button" className="btn destructive" disabled={!anyShown} onClick={() => void act({ type: 'clear_all' })}>
          Clear all <span className="kbd">Esc</span>
        </button>
      </div>
    </aside>
  )
}
