// The panel's small store: main's view plus what only this window knows (open, tab, draft).
// Module-level so the toolbar toggle and the dock share it without App holding any of it.
import { useSyncExternalStore } from 'react'
import { PROVIDER_IDS, type AssistantCommand, type AssistantView, type CommandResult } from '../../../shared/assistant'
import { warn } from '../../../shared/warn'

interface PanelState {
  view: AssistantView
  /** No internet, as this window or main's last request saw it. */
  offline: boolean
  open: boolean
  tab: string
  settings: boolean
  /** Kept here so closing the panel does not lose half a message. */
  draft: string
  /** Why the last command from the panel was turned down. */
  notice: string | null
}

let state: PanelState = {
  view: {
    providers: PROVIDER_IDS.map(id => ({ id, state: 'off', ending: null, model: null, models: [], error: null })),
    active: null, letStep: false, chat: [], status: 'idle', problem: null, unsent: null, cards: [], proposal: null, activity: [],
  },
  offline: !navigator.onLine,
  open: false,
  tab: 'assistant',
  settings: false,
  draft: '',
  notice: null,
}
const listeners = new Set<() => void>()
let started = false
let requestOffline = false
let lastUnsent: number | null = null

export function update(patch: Partial<PanelState>): void {
  state = { ...state, ...patch }
  for (const listener of listeners) listener()
}

function receive(view: AssistantView): void {
  // Main keeps the last problem until the next request, so "offline" counts once and ends when the network returns.
  const wasOffline = state.view.problem?.kind === 'offline'
  requestOffline = view.problem?.kind === 'offline' && (requestOffline || !wasOffline)
  const returned = view.unsent && view.unsent.id !== lastUnsent ? view.unsent : null
  if (returned) lastUnsent = returned.id
  // A retry took the message that was put back: it is in the chat now, unless the operator changed it.
  const taken = state.view.unsent !== null && view.unsent === null && state.draft === state.view.unsent.text
  update({
    view,
    offline: requestOffline || !navigator.onLine,
    ...(taken && { draft: '' }),
    ...(returned && !state.draft.trim() && { draft: returned.text }),
  })
}

function start(): void {
  let pushed = false
  window.assistant.onView((view) => {
    pushed = true
    receive(view)
  })
  // A push that beat the first answer is newer than it.
  window.assistant.view().then(view => { if (!pushed) receive(view) }, (error: unknown) => warn('assistant-view', error))
  window.addEventListener('online', () => {
    requestOffline = false
    update({ offline: false })
  })
  window.addEventListener('offline', () => update({ offline: true }))
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener)
  if (!started) {
    started = true
    start()
  }
  return () => {
    listeners.delete(listener)
  }
}

export const useAssistant = (): PanelState => useSyncExternalStore(subscribe, () => state)

/** Sends a command to main. A failure logs its type and a code only: a command can hold a key. */
export async function command(request: AssistantCommand): Promise<CommandResult> {
  try {
    const result = await window.assistant.command(request)
    if (!result.ok) warn(`assistant ${request.type}`, Object.assign(new Error('refused'), { code: 'REFUSED' }))
    return result
  } catch (error: unknown) {
    warn(`assistant ${request.type}`, error)
    return { ok: false, error: 'That didn\'t work. Try again.' }
  }
}

/** A command from the panel itself: a refusal shows above the composer. */
export async function run(request: AssistantCommand): Promise<CommandResult> {
  update({ notice: null })
  const result = await command(request)
  if (!result.ok) update({ notice: result.error })
  return result
}

export async function sendDraft(): Promise<void> {
  const text = state.draft.trim()
  if (!text) return
  update({ draft: '' })
  const result = await run({ type: 'send', text })
  if (!result.ok && !state.draft.trim()) update({ draft: text })
}

export const togglePanel = (): void => update({ open: !state.open, notice: null })
