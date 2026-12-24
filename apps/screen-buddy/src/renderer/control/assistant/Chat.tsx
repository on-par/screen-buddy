import { useLayoutEffect, useRef, type KeyboardEvent, type ReactNode } from 'react'
import { PROVIDERS, type AssistantView, type ChatEntry, type ToolStatus } from '../../../shared/assistant'
import { Icon, Spinner, Tag, useSecondsLeft } from './bits'
import { ProposalCard } from './ProposalCard'
import { run, sendDraft, update, useAssistant } from './useAssistant'

const STARTERS = ['Add Amazing Grace and a 5 minute countdown', 'Show the clock on the overlay', 'What comes next?']
const COMPOSER_ID = 'assistant-composer'
const MAX_MESSAGE = 8000

const STATUS_LABEL: Record<ToolStatus, string> = {
  running: 'Running', waiting: 'Waiting', done: 'Done', failed: 'Failed', refused: 'Refused',
  denied: 'Denied', expired: 'Expired', stopped: 'Stopped', undone: 'Undone', proposed: 'Proposed', discarded: 'Discarded',
}

const connecting = (view: AssistantView) => view.providers.find(p => p.state === 'connecting')
const activeProvider = (view: AssistantView) => view.providers.find(p => p.id === view.active)
const canType = (view: AssistantView, offline: boolean) => !offline && !connecting(view) && activeProvider(view)?.state === 'connected'
const openSettings = () => update({ settings: true })

export function ProviderChip({ view, offline }: { view: AssistantView; offline: boolean }) {
  const pending = connecting(view)
  const active = activeProvider(view)
  if (pending) return <span className="as-provider"><Spinner />Connecting to {PROVIDERS[pending.id].name}…</span>
  if (!active || active.state === 'off') return <span className="as-provider">Not connected</span>
  const tone = active.state === 'error' ? 'warn' : offline ? '' : 'ok'
  return <span className={`as-provider ${tone}`}><span className="dot" />{PROVIDERS[active.id].name}{offline && ' · Offline'}</span>
}

function ToolRow({ entry }: { entry: Extract<ChatEntry, { kind: 'tool' }> }) {
  const { status, undoId } = entry
  return (
    <li className={`as-tool ${status}`}>
      <div className="line">
        <span className="state">
          {status === 'running' ? <Spinner /> : <Icon name={status === 'done' ? 'check' : status === 'waiting' || status === 'proposed' ? 'clock' : 'cross'} />}
          {(status === 'running' || status === 'done') && <span className="as-hidden">{STATUS_LABEL[status]}</span>}
        </span>
        <code>{entry.action}</code>
        <span className="summary" title={entry.summary}>{entry.summary}</span>
        <Tag tone={entry.risk}>{entry.risk.toUpperCase()}</Tag>
        {status !== 'running' && status !== 'done' && <Tag>{STATUS_LABEL[status]}</Tag>}
        {undoId !== null && <button type="button" className="as-link" aria-label={`Undo ${entry.summary}`} onClick={() => void run({ type: 'undo', id: undoId })}>Undo</button>}
      </div>
      {entry.error && <p>{entry.error}</p>}
    </li>
  )
}

function Entry({ entry }: { entry: ChatEntry }) {
  if (entry.kind === 'tool') return <ToolRow entry={entry} />
  if (!entry.text) return null
  return (
    <li className={`as-bubble ${entry.kind}`}>
      <span className="as-hidden">{entry.kind === 'user' ? 'You: ' : 'Assistant: '}</span>
      {entry.text}
    </li>
  )
}

const Problem = ({ text, children }: { text: ReactNode; children?: ReactNode }) => (
  <div className="as-problem" role="group" aria-label="Assistant problem">
    <p>{text}</p>
    {children && <div className="buttons">{children}</div>}
  </div>
)

const TryAgain = () => <button type="button" className="btn warn" onClick={() => void run({ type: 'retry' })}>Try again</button>

/** Only the first sentence is an alert, or the countdown would be read out every second. */
function Limited({ name, retryAt }: { name: string; retryAt: number }) {
  const left = useSecondsLeft(retryAt)
  return (
    <Problem text={<><span role="alert">{name} is limiting requests.</span> Trying again in {left} s.</>}>
      <button type="button" className="btn warn" onClick={() => void run({ type: 'retry' })}>Try now</button>
      <button type="button" className="btn" onClick={() => void run({ type: 'cancel_retry' })}>Cancel</button>
    </Problem>
  )
}

function ProblemCard({ view, offline }: { view: AssistantView; offline: boolean }) {
  const { problem } = view
  const active = activeProvider(view)
  const name = active ? PROVIDERS[active.id].name : 'The provider'
  if (offline) {
    return (
      <Problem text={<span role="alert">You're offline. The assistant needs the internet. Everything else still works.</span>}>
        {/* The Mac says it is online but the request found no network: only a retry can tell. */}
        {problem?.kind === 'offline' && navigator.onLine && <TryAgain />}
      </Problem>
    )
  }
  const fix = <button type="button" className="btn warn" onClick={openSettings}>Fix in Settings</button>
  switch (problem?.kind) {
    case 'auth':
      return <Problem text={<span role="alert">{active?.error ?? `${name} didn't accept that key.`}</span>}>{fix}</Problem>
    case 'unreachable':
      return <Problem text={<span role="alert">Can't reach {name}. Check your internet and try again.</span>}><TryAgain /></Problem>
    case 'provider':
      return <Problem text={<span role="alert">{name} had a problem. Try again in a moment.</span>}><TryAgain /></Problem>
    case 'limited':
      return problem.retryAt === null
        ? <Problem text={<span role="alert">{name} is limiting requests. Try again in a moment.</span>}><TryAgain /></Problem>
        : <Limited name={name} retryAt={problem.retryAt} />
    default:
      return active?.state === 'error' ? <Problem text={<span role="alert">{active.error ?? `${name} isn't connected.`}</span>}>{fix}</Problem> : null
  }
}

const ConnectCard = () => (
  <div className="as-connect">
    <h3>Connect an assistant</h3>
    <p>Pick a provider and add your own key.</p>
    <ul>{Object.values(PROVIDERS).map(p => <li key={p.name}><strong>{p.name}</strong><span className="mute">{p.company}</span></li>)}</ul>
    <button type="button" className="btn primary" onClick={openSettings}>Open settings</button>
  </div>
)

const Starters = () => (
  <div className="as-starters" role="group" aria-label="Ideas to start with">
    {STARTERS.map(text => (
      <button key={text} type="button" className="btn" onClick={() => {
        update({ draft: text })
        document.getElementById(COMPOSER_ID)?.focus()
      }}>{text}</button>
    ))}
  </div>
)

export function Chat() {
  const { view, offline } = useAssistant()
  const scroller = useRef<HTMLDivElement>(null)
  // Follow the newest entry until the user scrolls up to read.
  const following = useRef(true)
  const last = view.chat.at(-1)
  const ownId = last?.kind === 'user' ? last.id : null
  // Sending a message goes back to the newest.
  useLayoutEffect(() => {
    if (ownId !== null) following.current = true
  }, [ownId])
  useLayoutEffect(() => {
    const el = scroller.current
    if (el && following.current) el.scrollTop = el.scrollHeight
  })
  const writing = last?.kind === 'assistant' && last.streaming && last.text !== ''
  return (
    <div className="as-scroll" ref={scroller} onScroll={({ currentTarget: el }) => {
      following.current = el.scrollHeight - el.scrollTop - el.clientHeight < 40
    }}>
      {view.chat.length > 0 && <ul className="as-chat" aria-label="Chat" aria-live="polite" aria-busy={last?.kind === 'assistant' && last.streaming}>{view.chat.map(entry => <Entry key={entry.id} entry={entry} />)}</ul>}
      {view.status === 'working' && !writing && (
        <div className="as-dots" role="status"><span className="as-hidden">Working…</span><i /><i /><i /></div>
      )}
      {view.active === null && !connecting(view) && <ConnectCard />}
      <ProblemCard view={view} offline={offline} />
      {/* Scrolls with the chat, so a long proposal and a confirm card both fit in a small window. */}
      {view.proposal && <ProposalCard proposal={view.proposal} busy={view.status === 'working'} />}
      {view.chat.length === 0 && view.status === 'idle' && !view.problem && canType(view, offline) && <Starters />}
    </div>
  )
}

export function Composer() {
  const { view, offline, draft, notice } = useAssistant()
  const enabled = canType(view, offline)
  const idle = view.status === 'idle'

  function onKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key === 'Escape') {
      // Esc leaves the field; it must not reach the show, where it clears the screens.
      event.stopPropagation()
      if (!event.nativeEvent.isComposing) event.currentTarget.blur()
      return
    }
    if (event.key !== 'Enter' || event.shiftKey || event.metaKey || event.altKey || event.ctrlKey || event.nativeEvent.isComposing) return
    event.preventDefault()
    if (idle && enabled && !event.repeat) void sendDraft()
  }

  return (
    <form className="as-composer" onSubmit={(event) => {
      event.preventDefault()
      if (idle && enabled) void sendDraft()
    }}>
      {notice && <p role="alert" className="as-error">{notice}</p>}
      <div className="field">
        <textarea id={COMPOSER_ID} rows={1} aria-label="Message to the assistant" placeholder="Ask the assistant…" maxLength={MAX_MESSAGE}
          disabled={!enabled} value={draft} onChange={event => update({ draft: event.target.value })} onKeyDown={onKeyDown} />
        {idle
          ? <button type="submit" className="btn primary" disabled={!enabled || !draft.trim()}>Send</button>
          : <button type="button" className="btn" onClick={() => void run({ type: 'stop' })}>Stop</button>}
      </div>
      <p className="mute">It sees your service text and screen list. You apply its changes, and it asks before anything goes on screen.</p>
    </form>
  )
}
