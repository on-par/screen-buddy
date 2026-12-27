// Check service (spec 12.5): the panel, its toolbar button, and the reminder before going live. Main finds the problems
// (src/main/check-rules.ts); this lists them and sends each one to its fix.
import { useEffect, useLayoutEffect, useRef, useState, type MouseEvent, type RefObject } from 'react'
import { SOUND_PROBLEM, type AudioView } from '../../shared/audio'
import { blocking, FINDING_GROUPS, firstFixes, type CheckView, type Finding, type FindingGroup } from '../../shared/check-service'
import type { Action, ActionResult, StyleScope } from '../../shared/model'
import { hint } from '../../shared/shortcuts'
import type { ControlView } from '../../shared/view'
import { warn } from '../../shared/warn'
import { runCheck, useCheck } from './check'
import { CheckIcon } from './icons'
import { act, Popover } from './parts'
import { ScreenMenu } from './Screens'
import { openSpellMenu } from './spelling/menu'
import { ToneButton } from './ToneButton'
import './check.css'

const GROUP_NAMES: Record<FindingGroup, string> = { fix: 'Needs a fix', spelling: 'Spelling', look: 'Worth a look' }
const things = (n: number) => `${n} ${n === 1 ? 'thing' : 'things'}`

const Badge = ({ count }: { count: number }) => count > 0 && <span className="check-badge" data-testid="check-count">{count}</span>

/** A mouse click leaves no Check or update control focused, so Space goes on taking cues. A key press (detail 0) keeps the focus. */
export function releaseClicked({ detail, target }: MouseEvent) {
  const button = target instanceof Element ? target.closest<HTMLElement>('button') : null
  if (detail > 0 && button === document.activeElement && !button?.closest('[role="dialog"]')) button?.blur()
}

/** Toolbar button with the live count (AC 79). */
export function CheckButton({ open, onClick }: { open: boolean; onClick: () => void }) {
  const count = useCheck()?.findings.length ?? 0
  return (
    <button type="button" className="btn icon check-button" title={hint('check')} aria-pressed={open}
      aria-label={count ? `Check service, ${things(count)} to check` : 'Check service'} onClick={(event) => {
        releaseClicked(event)
        onClick()
      }}>
      <CheckIcon />
      <Badge count={count} />
    </button>
  )
}

/** Where a click on a finding goes. */
export interface Jump {
  tab: 'build' | 'show' | 'screens'
  itemId?: string
  slideId?: string
  /** Opens the media bin: no item uses the file. */
  media?: true
  /** Opens the Lyric style panel there. */
  style?: StyleScope
  /** Opens the slide's design. */
  design?: true
}

function jumpTo({ kind, group, itemId, slideId, styleScope }: Finding): Jump {
  if (kind === 'font_missing') return { tab: 'show', ...(itemId && { itemId }), ...(styleScope ? { style: styleScope } : { ...(slideId && { slideId }), design: true }) }
  if (kind === 'screen_missing' || (group === 'look' && !itemId)) return { tab: 'screens' }
  if (!itemId) return { tab: 'show', ...(group === 'fix' && { media: true }) }
  return slideId || kind === 'no_slides' ? { tab: 'build', itemId, ...(slideId && { slideId }) } : { tab: 'show', itemId }
}

interface PanelProps {
  view: ControlView
  audio: AudioView | null
  jump: (to: Jump) => void
  toast: (text: string) => void
  onClose: () => void
}

/** The right side panel. Check is its first tab; others join the tablist. */
export function CheckPanel(props: PanelProps) {
  const check = useCheck()
  const count = check?.findings.length ?? 0
  const panel = useRef<HTMLElement>(null)
  useKeptFocus(panel)
  return (
    <aside ref={panel} className="side-panel panel" aria-label="Side panel" onClick={releaseClicked}>
      <header>
        <div className="tabs" role="tablist" aria-label="Side panel">
          <button type="button" role="tab" id="side-tab-check" className="tab" aria-selected="true" aria-controls="side-panel-check">
            Check <Badge count={count} />
          </button>
        </div>
        <button type="button" className="close" aria-label="Close" onClick={props.onClose}>×</button>
      </header>
      <div role="tabpanel" id="side-panel-check" aria-labelledby="side-tab-check" className="check-panel">
        {check && <Findings {...props} check={check} />}
      </div>
    </aside>
  )
}

/**
 * A fixed row goes away with the focus in it. The row that takes its place gets the focus, else the tab, so the next
 * Space stays in the panel instead of taking a live cue.
 */
function useKeptFocus(panel: RefObject<HTMLElement | null>) {
  const last = useRef<{ button: Element; row: number } | null>(null)
  useEffect(() => {
    const listening = new AbortController()
    const { signal } = listening
    document.addEventListener('focusin', ({ target }) => {
      const el = panel.current
      last.current = target instanceof HTMLButtonElement && el?.contains(target) && target.matches(':focus-visible')
        ? { button: target, row: [...el.querySelectorAll('.check-row')].findIndex((row) => row.contains(target)) } : null
    }, { signal })
    // The mouse has taken over: the panel must not take the focus back.
    document.addEventListener('pointerdown', () => { last.current = null }, { signal, capture: true })
    return () => listening.abort()
  }, [panel])
  useLayoutEffect(() => {
    if (!last.current || last.current.button.isConnected) return
    const { row } = last.current
    last.current = null
    if (document.activeElement !== document.body) return
    const rows = panel.current?.querySelectorAll<HTMLElement>('.check-row .go')
    const next = row < 0 ? undefined : rows?.[Math.min(row, rows.length - 1)]
    ;(next ?? panel.current?.querySelector<HTMLElement>('[role="tab"]'))?.focus()
  })
}

/** "just now", or the time of the last pass. */
function When({ at }: { at: number }) {
  const [now, setNow] = useState(Date.now)
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 10_000)
    return () => clearInterval(timer)
  }, [])
  return now - at < 60_000 ? 'checked just now' : `checked at ${new Date(at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}`
}

function Findings({ check, view, audio, jump, toast }: PanelProps & { check: CheckView }) {
  const { findings, checking, at, spellingUnavailable } = check
  const fixes = firstFixes(findings)
  const report = (result: ActionResult | null) => {
    if (result && !result.ok) toast(result.error)
  }
  const send = (action: Action) => void act(action).then(report)
  const relink = (path: string) => void window.media.relink(path).then((result) => {
    report(result)
    runCheck()
  }, (error: unknown) => warn('media-relink', error))
  return <>
    <div className="check-head">
      <h2 role="status">{checking ? 'Checking…' : findings.length ? `${things(findings.length)} to check` : 'All clear. Nothing to fix.'}</h2>
      <span className="mute">{at !== null && !checking && <>Before you go live · <When at={at} /></>}</span>
      <button type="button" className="btn" disabled={checking} onClick={runCheck}>Check again</button>
    </div>
    {spellingUnavailable && <p className="warn-text">Spell check isn&apos;t available for {spellingUnavailable}.</p>}
    <div className="check-groups">
      {FINDING_GROUPS.map((group) => {
        const rows = findings.filter((f) => f.group === group)
        return rows.length > 0 && (
          <section key={group} aria-label={GROUP_NAMES[group]}>
            <h3>{GROUP_NAMES[group]} <span className="mono mute">{rows.length}</span></h3>
            <ul>
              {rows.map((finding) => <Row key={finding.id} finding={finding} view={view} jump={jump} send={send} relink={relink} />)}
            </ul>
          </section>
        )
      })}
      <section aria-label="Sound" className="check-sound">
        <h3>Sound</h3>
        <span className={audio?.status === 'ok' ? 'mute' : 'warn-text'}>
          {audio?.status === 'ok' ? audio.label || 'Selected device' : audio?.status === 'stopped' ? SOUND_PROBLEM.stopped : 'Sound output unavailable or not selected'}
        </span>
        {audio && <ToneButton audio={audio} live={view.onAir} />}
      </section>
    </div>
    {(fixes.length > 0 || (findings.length > 0 && !view.onAir && view.screens.length > 0)) && (
      <footer>
        {fixes.length > 0 && (
          <button type="button" className="btn primary" onClick={() => send({ type: 'fix_spelling', documentId: view.documentId, fixes })}>
            Fix {fixes.length} spelling {fixes.length === 1 ? 'mistake' : 'mistakes'}
          </button>
        )}
        {!view.onAir && view.screens.length > 0 && <button type="button" className="btn" onClick={() => send({ type: 'go_live' })}>Go Live anyway</button>}
      </footer>
    )}
  </>
}

interface RowProps {
  finding: Finding
  view: ControlView
  jump: (to: Jump) => void
  send: (action: Action) => void
  relink: (path: string) => void
}

function Row({ finding, ...rest }: RowProps) {
  const { title, location, kind } = finding
  return (
    <li className="check-row" data-kind={kind} data-group={finding.group}>
      <button type="button" className="go" onClick={() => rest.jump(jumpTo(finding))}>
        <strong>{title}</strong>
        <small className="mute">{location}</small>
        {kind === 'media_unplayable' && <small>This Mac can&apos;t play this file. Convert it to MP4, MP3 or PNG, then add it again.</small>}
        {kind === 'font_missing' && <small>Inter shows instead. Install the font on this Mac, or choose another.</small>}
      </button>
      <span className="buttons"><Fixes finding={finding} {...rest} /></span>
    </li>
  )
}

/** The buttons that put one finding right (spec 12.5). */
function Fixes({ finding, view, jump, send, relink }: RowProps) {
  const [choosing, setChoosing] = useState(false)
  const { kind, title, itemId, slideId, slideIds, screenId, path, spelling, styleScope } = finding
  const go = (label: string) => <button type="button" className="btn" onClick={() => jump(jumpTo(finding))}>{label}</button>
  switch (kind) {
    case 'misspelled': {
      if (!spelling) return null
      const { place, start, word, suggestions: [best] } = spelling
      const fix = (replacement: string) => send({ type: 'fix_spelling', documentId: view.documentId, fixes: [{ place, start, word, replacement }] })
      return <>
        {best && <button type="button" className="btn" title={`Change to ${best}`} aria-label={`Fix ${title}: ${best}`} onClick={() => fix(best)}>{best}</button>}
        <button type="button" className="btn icon" aria-haspopup="menu" aria-label={`More for ${title}`} onClick={(event) => {
          const { left, bottom } = event.currentTarget.getBoundingClientRect()
          openSpellMenu({ word, x: left, y: bottom, within: document.body, pick: fix })
        }}>⋯</button>
      </>
    }
    case 'media_missing':
      return path ? <button type="button" className="btn" disabled={view.onAir} onClick={() => relink(path)}>Find file…</button> : null
    case 'empty_slide':
      return itemId && slideId ? <button type="button" className="btn" onClick={() => send({ type: 'delete_slide', documentId: view.documentId, itemId, slideId })}>Delete slide</button> : null
    case 'screen_missing': {
      const screen = view.screens.find((s) => s.id === screenId)
      return <>
        <button type="button" className="btn" onClick={() => setChoosing(true)}>Choose display</button>
        {choosing && screen && <ScreenMenu view={view} screen={screen} displayOnly onClose={() => setChoosing(false)} />}
      </>
    }
    case 'text_too_long':
    case 'no_slides':
      return go('Open in Build')
    case 'font_missing':
      return go(styleScope ? 'Open Lyric style' : 'Open design')
    case 'countdown_no_time':
      return go('Open')
    case 'unverified_lyrics':
      return itemId && slideIds ? <button type="button" className="btn" onClick={() => send({ type: 'mark_lyrics_reviewed', documentId: view.documentId, itemId, slideIds })}>Mark reviewed</button> : null
    case 'layer_unseen':
    case 'no_screens':
      return go('Open Screens')
    case 'media_unplayable':
      break
  }
  return null
}

/**
 * Go Live, with one reminder per show when something needs a fix or is misspelled (AC 81). It uses the latest results
 * and never waits for a pass. `documentId` starts a new show when another service opens.
 */
export function useGoLive(view: ControlView) {
  const count = blocking(useCheck()?.findings ?? []).length
  const [asking, setAsking] = useState(false)
  const asked = useRef<number | null>(null)
  const { onAir, documentId } = view
  // Nothing left to ask about: closed for good, or the next misspelling would bring it back in the middle of typing.
  if (asking && (onAir || !count)) setAsking(false)
  const wasOnAir = useRef(onAir)
  useEffect(() => {
    if (wasOnAir.current && !onAir) asked.current = null
    wasOnAir.current = onAir
  }, [onAir])
  const go = () => {
    setAsking(false)
    void act({ type: 'go_live' })
  }
  return {
    count,
    asking,
    dismiss: () => setAsking(false),
    go,
    press: () => {
      if (asked.current === documentId || !count) {
        go()
        return
      }
      asked.current = documentId
      setAsking(true)
    },
  }
}

export function GoLiveReminder({ count, onClose, onCheck, onGo }: { count: number; onClose: () => void; onCheck: () => void; onGo: () => void }) {
  return (
    <Popover label="Before you go live" className="right go-live-reminder" onClose={onClose}>
      <h3>{things(count)} to look at before you go live.</h3>
      <div className="buttons">
        <button type="button" className="btn" onClick={onGo}>Go Live anyway</button>
        <button type="button" className="btn primary" autoFocus onClick={onCheck}>Check service</button>
      </div>
    </Popover>
  )
}
