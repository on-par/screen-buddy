import { useState } from 'react'
import type { ProposalView } from '../../../shared/assistant'
import { Tag } from './bits'
import { run } from './useAssistant'

const Slides = ({ label, texts }: { label: string; texts: string[] }) => texts.length === 0 ? null : (
  <div className={label === 'Now' ? 'was' : 'new'}>
    <span className="mute">{label}</span>
    {/* oxlint-disable-next-line react/no-array-index-key -- slides may read the same, and the list is replaced whole */}
    {texts.map((text, i) => <p key={i}>{text}</p>)}
  </div>
)

function Row({ row }: { row: ProposalView['rows'][number] }) {
  return (
    <li>
      {row.text}
      {(row.before.length > 0 || row.after.length > 0) && (
        <details>
          <summary>Show slides</summary>
          <Slides label="Now" texts={row.before} />
          <Slides label="New" texts={row.after} />
        </details>
      )}
    </li>
  )
}

/** The assistant's edits, waiting for the operator (nothing has changed yet). Apply makes them all as one step for Undo. */
export function ProposalCard({ proposal, busy }: { proposal: ProposalView; busy: boolean }) {
  const [sent, setSent] = useState<string | null>(null)
  const answer = (type: 'apply' | 'discard') => {
    if (sent === proposal.id) return
    setSent(proposal.id)
    void run({ type, proposalId: proposal.id }).then((result) => { if (!result.ok) setSent(null) })
  }
  const { rows, effects, onAir, unverified } = proposal
  return (
    <div role="group" aria-label="Proposed changes" className="as-card proposal">
      <header>
        <strong>Proposed changes</strong>
        {onAir && effects.length > 0 && <Tag tone="live">LIVE</Tag>}
        <span className="expires">{rows.length} {rows.length === 1 ? 'change' : 'changes'}</span>
      </header>
      {/* oxlint-disable-next-line react/no-array-index-key -- rows are only ever added at the end */}
      <ul>{rows.map((row, i) => <Row key={i} row={row} />)}</ul>
      {onAir && <p className={effects.length ? 'warn-text' : 'mute'}>{effects.length ? `When you apply: ${effects.join(' ')}` : 'No screen changes.'}</p>}
      {unverified && <p className="mute">Check the lyrics. They stay marked Unverified until you edit or review them.</p>}
      <div className="answers">
        <button type="button" className="btn primary" disabled={busy} onClick={() => answer('apply')}>Apply</button>
        <button type="button" className="btn" onClick={() => answer('discard')}>Discard</button>
      </div>
    </div>
  )
}
