import { useEffect, useRef, useState } from 'react'
import type { CardView } from '../../../shared/assistant'
import { Tag, useSecondsLeft } from './bits'
import { run } from './useAssistant'

/** An Allow this soon after a new top card was probably meant for the one before it. */
const ARM_MS = 400

export interface Confirm {
  /** The card whose Allow counts right now. */
  armed: string | null
  answer: (cardId: string, allow: boolean) => void
}

/** One answer path for the buttons and the shortcuts. */
export function useConfirm(topId: string | undefined): Confirm {
  const [armed, setArmed] = useState<string | null>(null)
  const sent = useRef(new Set<string>())
  useEffect(() => {
    if (topId === undefined) return undefined
    const timer = setTimeout(() => setArmed(topId), ARM_MS)
    return () => {
      clearTimeout(timer)
      setArmed(null)
    }
  }, [topId])
  const answer = (cardId: string, allow: boolean) => {
    if (sent.current.has(cardId) || (allow && (cardId !== topId || cardId !== armed))) return
    sent.current.add(cardId)
    void run({ type: 'answer', cardId, allow }).then((result) => {
      if (!result.ok) sent.current.delete(cardId)
    })
  }
  return { armed, answer }
}

function ConfirmCard({ card, index, count, confirm }: { card: CardView; index: number; count: number; confirm: Confirm }) {
  const left = useSecondsLeft(card.expiresAt)
  const top = index === 0
  return (
    <div role="group" aria-label="Waiting for you" className={`as-card${top ? '' : ' behind'}`}>
      <header>
        <strong>Waiting for you</strong>
        {card.live && <Tag tone="live">LIVE</Tag>}
        {count > 1 && <span className="mute">{index + 1} of {count}</span>}
        <span className="expires">Expires in {Math.floor(left / 60)}:{String(left % 60).padStart(2, '0')}</span>
      </header>
      <ul>
        {/* oxlint-disable-next-line react/no-array-index-key -- a card's rows never change or move */}
        {card.rows.map((row, i) => <li key={i}>{row.text}</li>)}
      </ul>
      <div className="answers">
        {top && (
          // aria-disabled, not disabled: the short guard should not flash.
          <button type="button" className="btn primary" aria-disabled={confirm.armed !== card.id} aria-keyshortcuts="Meta+Alt+Enter" onClick={() => confirm.answer(card.id, true)}>
            Allow<span className="kbd" aria-hidden="true">⌘⌥↵</span>
          </button>
        )}
        <button type="button" className="btn" aria-keyshortcuts={top ? 'Meta+Alt+Backspace' : undefined} onClick={() => confirm.answer(card.id, false)}>
          Deny{top && <span className="kbd" aria-hidden="true">⌘⌥⌫</span>}
        </button>
      </div>
    </div>
  )
}

/** Oldest first. Only the top card can be allowed; the others wait dimmed and can be denied. */
export const ConfirmStack = ({ cards, confirm }: { cards: CardView[]; confirm: Confirm }) => (
  <div className="as-cards">
    {cards.map((card, i) => <ConfirmCard key={card.id} card={card} index={i} count={cards.length} confirm={confirm} />)}
  </div>
)

/** Tells screen readers about a new top card. The card itself never takes focus. */
export const Announcer = ({ card }: { card: CardView | undefined }) => (
  <div role="status" className="as-hidden">
    {card && `The assistant is waiting for you. ${card.rows.map(row => row.text).join(' ')} Press Command Option Return to allow, or Command Option Delete to deny.`}
  </div>
)
