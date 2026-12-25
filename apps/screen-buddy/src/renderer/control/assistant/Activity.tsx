import { useState } from 'react'
import type { ActivityResult, ActivityView, ActorKind } from '../../../shared/assistant'
import { Icon, Tag } from './bits'
import { run, useAssistant } from './useAssistant'

type Filter = 'all' | ActorKind
const FILTERS: { id: Filter; label: string; empty: string }[] = [
  { id: 'all', label: 'All', empty: 'Nothing yet. What the assistant, clients and you do shows up here.' },
  { id: 'assistant', label: 'Assistant', empty: 'Nothing from the assistant yet.' },
  { id: 'client', label: 'Clients', empty: 'Nothing from clients yet.' },
  { id: 'operator', label: 'You', empty: 'Nothing from you yet.' },
]
const RESULT_LABEL: Record<ActivityResult, string> = {
  done: 'Done', waiting: 'Waiting', denied: 'Denied', expired: 'Expired', failed: 'Failed', refused: 'Refused', undone: 'Undone', proposed: 'Proposed', discarded: 'Discarded',
}
// en-GB for a plain 24 hour HH:MM:SS.
const clock = new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit', second: '2-digit' })

const actorName = ({ kind, name }: ActivityView['actor']) => kind === 'client' ? name : kind === 'operator' ? 'You' : 'Assistant'

function Row({ row }: { row: ActivityView }) {
  const [open, setOpen] = useState(false)
  const problem = row.result === 'failed' || row.result === 'refused'
  return (
    <li>
      <div className="line">
        <button type="button" className="as-row" aria-expanded={open} onClick={() => setOpen(!open)}>
          <span className="top">
            <time dateTime={new Date(row.at).toISOString()}>{clock.format(row.at)}</time>
            <span className="actor"><Icon name={row.actor.kind} size={12} /><span>{actorName(row.actor)}</span></span>
            <code>{row.action}</code>
            <Tag tone={problem ? 'warn' : ''}>{RESULT_LABEL[row.result]}</Tag>
          </span>
          <span className="summary">{row.summary}</span>
        </button>
        {row.undoable && <button type="button" className="as-link" aria-label={`Undo ${row.summary}`} onClick={() => void run({ type: 'undo', id: row.id })}>Undo</button>}
      </div>
      {open && (
        <dl>
          <dt>Inputs</dt><dd><code>{row.inputs || 'None'}</code></dd>
          <dt>Result</dt><dd>{RESULT_LABEL[row.result]}</dd>
          {row.errorCode && <><dt>Error code</dt><dd><code>{row.errorCode}</code></dd></>}
          {row.detail && <><dt>What happened</dt><dd>{row.detail}</dd></>}
        </dl>
      )}
    </li>
  )
}

export function Activity() {
  const { view, notice } = useAssistant()
  const [filter, setFilter] = useState<Filter>('all')
  const rows = view.activity.filter(row => filter === 'all' || row.actor.kind === filter)
  return (
    <>
      <div className="as-filters" role="group" aria-label="Show activity from">
        {FILTERS.map(f => <button key={f.id} type="button" aria-pressed={filter === f.id} onClick={() => setFilter(f.id)}>{f.label}</button>)}
      </div>
      {notice && <p role="alert" className="as-error">{notice}</p>}
      <div className="as-scroll">
        {rows.length
          ? <ul className="as-activity" aria-label="Activity">{rows.map(row => <Row key={row.id} row={row} />)}</ul>
          : <p className="as-empty">{FILTERS.find(f => f.id === filter)?.empty}</p>}
      </div>
    </>
  )
}
