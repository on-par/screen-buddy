import { useCallback, useEffect, useState } from 'react'
import { cardView, checkAnswer, nextCard, type UpdateCard as Card } from '../../shared/update'
import { warn } from '../../shared/warn'
import { releaseClicked } from './CheckPanel'
import './update.css'

/** The update card's state. The answer to "Check for Updates…" is a toast when there is nothing to install. */
export function useUpdates(toast: (text: string) => void): { card: Card | null; later: () => void } {
  const [card, setCard] = useState<Card | null>(null)
  useEffect(() => window.updates.onUpdate((event) => {
    setCard((now) => nextCard(now, event))
    const answer = checkAnswer(event)
    if (answer) toast(answer)
  }), [toast])
  const later = useCallback(() => setCard((now) => now && { ...now, open: false }), [])
  return { card, later }
}

const run = (does: 'download' | 'install') =>
  void (does === 'install' ? window.updates.installUpdate() : window.updates.downloadUpdate()).catch((error: unknown) => warn(`update-${does}`, error))

/** A new version (ADR-013). Not a dialog: the show's keys keep working while it is open. */
export function UpdateCard({ card, onLater }: { card: Card; onLater: () => void }) {
  if (!card.open) return null
  const { title, text, action, bar } = cardView(card)
  const { notes, url } = card.info
  return (
    <section className="update-card panel" aria-label="Software update" onClick={releaseClicked}>
      <div role="status"><h2>{title}</h2></div>
      <p>{text}</p>
      {bar !== null && <progress aria-label="Download progress" max={100} {...(bar !== 'unknown' && { value: bar })} />}
      <h3>What’s new</h3>
      {notes.length > 0
        ? <ul tabIndex={0} aria-label="Release notes">{notes.map((line, index) => <li key={`${index} ${line}`}>{line}</li>)}</ul>
        : <p>See {url}</p>}
      <div className="buttons">
        <button type="button" className="btn" onClick={onLater}>Later</button>
        {action && <button type="button" className="btn primary" onClick={() => run(action.does)}>{action.label}</button>}
      </div>
    </section>
  )
}
