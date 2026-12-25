// The service order as a list: section headings with their items. Selecting and moving here never changes the screens.
import { Fragment, useLayoutEffect, useRef, type DragEvent, type KeyboardEvent } from 'react'
import { dropOnGroup, dropOnItem, type Group } from '../../shared/groups'
import type { Action } from '../../shared/model'
import type { ControlView, ItemView } from '../../shared/view'
import { OwnStyle } from './Build'
import { draggedMedia } from './media-drag'
import { MediaThumbnail } from './MediaThumbnail'
import { SampleButton } from './SampleButton'

const ITEM_DRAG = 'application/x-screen-buddy-item'
const GROUP_DRAG = 'application/x-screen-buddy-section'
const reveal = (node: HTMLElement | null) => node?.scrollIntoView({ block: 'nearest' })
const allowDrop = (event: DragEvent) => event.preventDefault()

export function ServiceList({ view, send, move, collapsed, onCollapse }: {
  view: ControlView
  send: (action: Action) => void
  /** Moves an item or section one place. */
  move: (id: string, step: 1 | -1) => void
  collapsed: ReadonlySet<string>
  onCollapse: (groupId: string) => void
}) {
  const list = useRef<HTMLDivElement>(null)
  const { items, groups } = view
  // Once the arrow keys are in use here, the focus follows the selection, also when its row has just moved.
  const follow = useRef(false)
  useLayoutEffect(() => {
    const focused = document.activeElement
    if (!follow.current || (focused !== document.body && !list.current?.contains(focused))) return
    list.current?.querySelector<HTMLElement>('[data-row][data-selected="true"]')?.focus()
  })

  const dropped = (event: DragEvent, target: { item: ItemView } | { group: Group } | null) => {
    event.preventDefault()
    event.stopPropagation()
    const groupId = target && ('group' in target ? target.group.id : target.item.groupId)
    const path = draggedMedia(event.dataTransfer)
    if (path) {
      const end = groupId ?? (target ? undefined : groups.at(-1)?.id)
      send({ type: 'add_bin_cue', path, ...(target && 'item' in target ? { before: target.item.id } : end !== undefined && { groupId: end }) })
      return
    }
    const itemId = event.dataTransfer.getData(ITEM_DRAG)
    if (itemId) {
      const place = !target ? { before: null }
        : 'item' in target ? dropOnItem(items, itemId, target.item.id)
        : dropOnGroup(items, itemId, target.group.id, collapsed.has(target.group.id))
      if (place) send({ type: 'move_item', itemId, ...place })
      return
    }
    // A section dropped on another, or on an item in it, takes that section's place.
    const moving = groups.findIndex(g => g.id === event.dataTransfer.getData(GROUP_DRAG))
    const to = target ? groups.findIndex(g => g.id === groupId) : groups.length - 1
    const group = groups[moving]
    if (!group || moving === to) return
    send({ type: 'move_group', groupId: group.id, before: groups[moving < to ? to + 1 : Math.max(0, to)]?.id ?? null })
  }

  const onKeyDown = (event: KeyboardEvent) => {
    const step = event.key === 'ArrowUp' ? -1 : event.key === 'ArrowDown' ? 1 : null
    if (!step || event.metaKey || event.ctrlKey || event.shiftKey) return
    event.preventDefault()
    follow.current = true
    // The focused row counts, not the selection: that comes back from the show a moment after a click.
    const rows = [...list.current?.querySelectorAll<HTMLElement>('[data-row]') ?? []]
    const at = rows.findIndex(node => node === document.activeElement)
    const id = rows[at]?.dataset['row']
    if (!id) return
    if (event.altKey) {
      move(id, step)
      return
    }
    rows[at + step]?.focus()
    rows[at + step]?.click()
  }

  const row = (item: ItemView) => {
    const chosen = item.id === view.selectedItemId
    return (
      <button key={item.id} ref={chosen ? reveal : null} type="button" role="tab" className={`service-tab${item.kind === 'slot' ? ' slot' : ''}`} draggable
        data-row={item.id} data-selected={chosen} aria-selected={chosen} data-live={view.onAir && view.live?.itemId === item.id}
        onClick={() => send({ type: 'select_item', itemId: item.id })}
        onDragStart={event => event.dataTransfer.setData(ITEM_DRAG, item.id)}
        onDragOver={allowDrop}
        onDrop={event => dropped(event, { item })}>
        {item.cues[0]?.media && <MediaThumbnail cue={item.cues[0]} compact />}
        <span>{item.title}</span>
        {item.style && <OwnStyle />}
        <small data-kind={item.kind === 'slot' ? 'Empty' : item.kind} />
      </button>
    )
  }

  return (
    <div ref={list} className={`order-list${groups.length ? ' grouped' : ''}`} role="tablist" aria-label="Service items" aria-orientation="vertical"
      onKeyDown={onKeyDown} onMouseDown={() => { follow.current = false }} onDragOver={allowDrop} onDrop={event => dropped(event, null)}>
      {items.filter(item => item.groupId === undefined).map(row)}
      {groups.map(group => {
        const mates = items.filter(item => item.groupId === group.id)
        const closed = collapsed.has(group.id)
        const chosen = group.id === view.selectedGroupId
        const live = view.onAir && mates.some(item => item.id === view.live?.itemId)
        return <Fragment key={group.id}>
          <div role="presentation" className="group-row" draggable data-chosen={chosen} data-live={closed && live}
            onDragStart={event => event.dataTransfer.setData(GROUP_DRAG, group.id)}
            onDragOver={allowDrop}
            onDrop={event => dropped(event, { group })}>
            <button type="button" className="fold" aria-expanded={!closed} aria-label={`${closed ? 'Expand' : 'Collapse'} ${group.name}`}
              onClick={() => onCollapse(group.id)}>{closed ? '▸' : '▾'}</button>
            <button type="button" className="group-name" ref={chosen ? reveal : null} data-row={group.id} data-selected={chosen} aria-pressed={chosen}
              aria-label={`${group.name} section`} onClick={() => send({ type: 'select_group', groupId: group.id })}>
              <span>{group.name}</span>
              <span className="mono">{mates.length}</span>
            </button>
          </div>
          {!closed && mates.map(row)}
          {!closed && !mates.length && <div role="presentation" className="group-empty mute" onDragOver={allowDrop} onDrop={event => dropped(event, { group })}>
            Drag items here
          </div>}
        </Fragment>
      })}
      {!items.length && !groups.length && <div className="order-empty">
        <span className="mute">Add a song, text, scripture, media or countdown.</span>
        <SampleButton />
      </div>}
    </div>
  )
}
