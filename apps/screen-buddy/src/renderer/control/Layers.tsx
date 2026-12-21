import { useState } from 'react'
import { GraphicEditor } from './GraphicEditor'
import type { ControlView, LayerView } from '../../shared/view'
import { Preview } from './Preview'
import { toggle } from '../../shared/keys'
import { act } from './parts'
import './layer-opacity.css'

const LAYER_NAMES = { background: 'Background', slide: 'Slide', lowerThird: 'Lower third', overlay: 'Overlay' } as const

function Opacity({ layer }: { layer: LayerView }) {
  const name = LAYER_NAMES[layer.kind]
  const percent = Math.round(layer.opacity * 100)
  const change = (opacity: number) => void act({ type: 'set_layer_opacity', layer: layer.kind, opacity })
  return (
    <div className={`puck opacity-row layer-${layer.kind}`}>
      <label>
        <span>{name}</span>
        <input aria-label={`${name} opacity`} type="range" min="0" max="100" value={percent}
          aria-valuetext={percent + '%'} onChange={event => change(event.currentTarget.valueAsNumber / 100)}
          onKeyDown={event => { if (event.key.startsWith('Arrow')) event.stopPropagation() }} />
      </label>
      <button type="button" aria-label={`Reset ${name} opacity`} title="Reset to 100%"
        disabled={layer.opacity === 1} onClick={() => change(1)}>{percent}%</button>
    </div>
  )
}

/** Layers dock (spec 4.2): four pucks, top to bottom Overlay, Lower third, Slide, Background, then the clear buttons. */
export function Layers({ view }: { view: ControlView }) {
  const [editing, edit] = useState<'lowerThird' | 'overlay' | null>(null)
  const [adjusting, adjust] = useState(false)
  const slide = view.layers.find((l) => l.kind === 'slide')
  const anyShown = view.layers.some((l) => !l.empty && !l.cleared)
  return (
    <aside className="dock glass" aria-label="Layers">
      <div className="layers-head">
        <h2>Layers</h2>
        <button type="button" className="btn" aria-pressed={adjusting} onClick={() => adjust(!adjusting)}>
          {adjusting ? 'Done' : 'Opacity'}
        </button>
      </div>
      {adjusting && <span className={view.onAir ? 'warn-text' : 'small mute'}>
        {view.onAir ? 'Changes affect live screens.' : 'Click a percentage to reset.'}
      </span>}
      {view.layers.map((layer) => adjusting ? <Opacity key={layer.kind} layer={layer} /> : (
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
            <div className="detail">
              {layer.opacity < 1 && <span className="opacity-badge">{Math.round(layer.opacity * 100)}% · </span>}
              {layer.detail}
            </div>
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
