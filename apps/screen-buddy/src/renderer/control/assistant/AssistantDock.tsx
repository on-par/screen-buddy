// Everything App renders for the assistant: the panel, the confirm cards, its settings and its shortcuts.
import { useEffect } from 'react'
import { hint } from '../../../shared/shortcuts'
import './assistant.css'
import { AssistantPanel } from './AssistantPanel'
import { SettingsDialog } from './AssistantSettings'
import { Icon, releaseFocus } from './bits'
import { Announcer, ConfirmStack, useConfirm, type Confirm } from './ConfirmCard'
import { togglePanel, useAssistant } from './useAssistant'

/** The Allow button can be seen. A shortcut must not answer a card that a sheet covers. */
function allowShows(): boolean {
  const button = document.querySelector('.as-card:not(.behind) .answers .primary')
  if (!button) return false
  const { x, y, width, height } = button.getBoundingClientRect()
  return button.contains(document.elementFromPoint(x + width / 2, y + height / 2))
}

/**
 * ⌘J, and ⌘⌥↵ / ⌘⌥⌫ while a card waits. They work while typing, so they listen first (capture) and stop there;
 * every other key passes untouched to the show.
 */
function useShortcuts(topId: string | undefined, { answer }: Confirm) {
  // No dependency list: the listener must always answer the card on screen now.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (!event.metaKey || event.ctrlKey || event.shiftKey) return
      const take = () => {
        event.preventDefault()
        event.stopImmediatePropagation()
      }
      if (!event.altKey && event.key.toLowerCase() === 'j') {
        if (document.querySelector('dialog[open]:not(.assistant-dialog)')) return
        take()
        if (!event.repeat) togglePanel()
      } else if (event.altKey && topId !== undefined && (event.key === 'Enter' || event.key === 'Backspace')) {
        take()
        const allow = event.key === 'Enter'
        if (!event.repeat && (!allow || allowShows())) answer(topId, allow)
      }
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  })
}

export function AssistantDock() {
  const { view, open, settings } = useAssistant()
  const top = view.cards[0]
  const confirm = useConfirm(top?.id)
  useShortcuts(top?.id, confirm)
  const cards = top && <ConfirmStack cards={view.cards} confirm={confirm} />
  return (
    <>
      {open && <AssistantPanel cards={!settings && cards} />}
      {!open && !settings && cards && <div className="assistant-float" onClick={releaseFocus}>{cards}</div>}
      {settings
        ? <SettingsDialog><Announcer card={top} />{cards}</SettingsDialog>
        : <Announcer card={top} />}
    </>
  )
}

/** The toolbar button. Icon only: the toolbar is full at 1280 wide. */
export function AssistantToggle() {
  const { view, open } = useAssistant()
  const waiting = view.cards.length + (view.proposal ? 1 : 0)
  return (
    <button type="button" className="btn assistant-toggle" aria-label={waiting ? `Assistant, ${waiting} waiting` : 'Assistant'} aria-expanded={open}
      aria-keyshortcuts="Meta+J" title={hint('assistant')} onClick={(event) => {
        togglePanel()
        releaseFocus(event)
      }}>
      <Icon name="assistant" size={16} />
      {waiting > 0 && <span className="count">{waiting}<span className="word"> waiting</span></span>}
    </button>
  )
}
