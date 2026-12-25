// The designer's slide: the real preview, drawn by the same compositor as the screens, with a box to grab over each
// element. Moving and resizing are worked out in shared/design-edit.
import { useRef, useState, type CSSProperties, type PointerEvent } from 'react'
import { designArea, SAFE_MARGIN, type Box, type DesignElement } from '../../shared/design'
import { change, HANDLES, linesOf, moveBox, resizeBox, type Guides, type Handle } from '../../shared/design-edit'
import type { Snapshot } from '../../shared/model'
import { Preview } from './Preview'

const NO_GUIDES: Guides = { x: [], y: [] }
const HANDLE_NAMES: Record<Handle, string> = {
  nw: 'top left', n: 'top', ne: 'top right', e: 'right', se: 'bottom right', s: 'bottom', sw: 'bottom left', w: 'left',
}
/** The shapes a design can be checked in; the design keeps its 16:9 area in the middle of a squarer screen. */
export const SHAPES = { '16:9': 16 / 9, '4:3': 4 / 3 }

const percent = (box: Box): CSSProperties => ({ left: `${box.x}%`, top: `${box.y}%`, width: `${box.width}%`, height: `${box.height}%` })

interface Drag {
  id: string
  handle: Handle | null
  from: Box
  x: number
  y: number
  tag: string
}

export function DesignCanvas({ snapshot, label, elements, emptyOf, selected, shape, live, onSelect, onChange }: {
  snapshot: Snapshot
  label: string
  elements: DesignElement[]
  /** What to write on an element that draws nothing yet, or null. */
  emptyOf: (element: DesignElement) => string | null
  selected: string | null
  shape: keyof typeof SHAPES
  live: boolean
  onSelect: (id: string | null) => void
  onChange: (elements: DesignElement[], tag: string) => void
}) {
  const area = useRef<HTMLDivElement>(null)
  const drag = useRef<Drag | null>(null)
  const drags = useRef(0)
  const [guides, setGuides] = useState(NO_GUIDES)
  const ratio = SHAPES[shape]
  const chosen = elements.find((e) => e.id === selected)

  const start = (event: PointerEvent<HTMLElement>, element: DesignElement, handle: Handle | null) => {
    if (event.button !== 0) return
    event.stopPropagation()
    event.currentTarget.setPointerCapture(event.pointerId)
    drag.current = { id: element.id, handle, from: element.box, x: event.clientX, y: event.clientY, tag: `drag-${++drags.current}` }
    onSelect(element.id)
  }
  const move = (event: PointerEvent<HTMLElement>) => {
    const at = drag.current
    const size = area.current?.getBoundingClientRect()
    if (!at || !size) return
    const [across, down] = [event.clientX - at.x, event.clientY - at.y]
    const element = elements.find((e) => e.id === at.id)
    // A click shakes a little; only a real drag moves anything.
    if (!element || (element.box === at.from && Math.hypot(across, down) < 3)) return
    // ⌘ held: no snapping, for a place between two lines.
    const lines = event.metaKey || event.ctrlKey ? NO_GUIDES : linesOf(elements.filter((e) => e.id !== at.id).map((e) => e.box))
    const [dx, dy] = [(across / size.width) * 100, (down / size.height) * 100]
    const next = at.handle ? resizeBox(at.from, at.handle, dx, dy, lines) : moveBox(at.from, dx, dy, lines)
    setGuides(next.guides)
    onChange(change(elements, at.id, (e) => ({ ...e, box: next.box })), at.tag)
  }
  const end = () => {
    drag.current = null
    setGuides(NO_GUIDES)
  }
  const grab = { onPointerMove: move, onPointerUp: end, onPointerCancel: end }
  const stage: CSSProperties & Record<'--ratio', number> = { '--ratio': ratio }
  return (
    <div className="design-stage" style={stage} onPointerDown={() => onSelect(null)}>
      <div className={`design-screen${live ? ' live' : ''}`}>
        <Preview snapshot={snapshot} label={label} />
        <div ref={area} className="design-area" style={percent(designAreaPercent(ratio))}>
          <div className="design-safe" style={{ inset: `${SAFE_MARGIN}%` }} aria-hidden="true" />
          {elements.map((element) => {
            const empty = emptyOf(element)
            return (
              <button key={element.id} type="button" className={`design-box${empty ? ' empty' : ''}`} style={percent(element.box)} aria-label={element.name}
                aria-pressed={element.id === selected} onFocus={() => onSelect(element.id)} onPointerDown={(event) => start(event, element, null)} {...grab}>
                {empty}
              </button>
            )
          })}
          {chosen && (
            <div className="design-frame" style={percent(chosen.box)}>
              {HANDLES.map((handle) => (
                <span key={handle} data-handle={handle} title={`Drag to resize from the ${HANDLE_NAMES[handle]}`} onPointerDown={(event) => start(event, chosen, handle)} {...grab} />
              ))}
            </div>
          )}
          {guides.x.map((x) => <i key={x} className="design-guide down" style={{ left: `${x}%` }} />)}
          {guides.y.map((y) => <i key={y} className="design-guide across" style={{ top: `${y}%` }} />)}
        </div>
      </div>
    </div>
  )
}

/** Where the design area sits on a screen this shape, in percent of the screen. */
function designAreaPercent(ratio: number): Box {
  const area = designArea(ratio * 100, 100)
  return { x: area.x / ratio, y: area.y, width: area.width / ratio, height: area.height }
}
