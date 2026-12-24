import type { ComponentType, ReactNode } from 'react'
import { Activity } from './Activity'
import { releaseFocus } from './bits'
import { Chat, Composer, ProviderChip } from './Chat'
import { ProposalCard } from './ProposalCard'
import { run, togglePanel, update, useAssistant } from './useAssistant'

/** One entry per tab. The footer sits under the confirm cards. */
const TABS: { id: string; label: string; Body: ComponentType; Footer?: ComponentType }[] = [
  { id: 'assistant', label: 'Assistant', Body: Chat, Footer: Composer },
  { id: 'activity', label: 'Activity', Body: Activity },
]

/** Not a dialog on purpose: App stops the show keys while any dialog is open. */
export function AssistantPanel({ cards }: { cards: ReactNode }) {
  const { view, offline, tab } = useAssistant()
  const current = TABS.find(t => t.id === tab) ?? TABS[0]
  if (!current) return null
  const { Body, Footer } = current
  return (
    <aside id="assistant-panel" className="assistant-panel glass" aria-label="Assistant panel" onClick={releaseFocus}>
      <header>
        {/* Every tab is a Tab stop: the arrow keys belong to the show. */}
        <div className="as-tabs" role="tablist" aria-label="Panel">
          {TABS.map(t => (
            <button key={t.id} type="button" role="tab" id={`assistant-tab-${t.id}`} aria-selected={t === current} aria-controls="assistant-tabpanel"
              onClick={() => update({ tab: t.id, notice: null })}>{t.label}</button>
          ))}
        </div>
        <button type="button" className="as-close" aria-label="Close panel" title="Close (⌘J)" onClick={togglePanel}>×</button>
      </header>
      <div className="as-bar">
        <ProviderChip view={view} offline={offline} />
        <button type="button" className="as-link" disabled={!view.chat.length} onClick={() => void run({ type: 'new_chat' })}>New chat</button>
        <button type="button" className="as-link" onClick={() => update({ settings: true })}>Settings</button>
      </div>
      <div id="assistant-tabpanel" className="as-body" role="tabpanel" aria-labelledby={`assistant-tab-${current.id}`}><Body /></div>
      {view.proposal && <ProposalCard proposal={view.proposal} busy={view.status === 'working'} />}
      {cards}
      {Footer && <Footer />}
    </aside>
  )
}
