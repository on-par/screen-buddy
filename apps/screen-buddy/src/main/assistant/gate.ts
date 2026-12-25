// The one way an assistant tool call reaches the show (spec 11.5, 11.8). Allow-list, input check, scripture guard,
// 20 calls a turn, and the operator's OK are all decided here from the show's state. Nothing the model writes can
// approve anything: only `answer`, which the control window sends for a click or a shortcut.
import type { CardView, CommandResult, ProposalView, Risk, ToolStatus } from '../../shared/assistant'
import type { Item, SongItem } from '../../shared/model'
import { warn } from '../../shared/warn'
import { selectedGroup } from '../groups'
import { apply, type ShowState } from '../show'
import type { Show } from '../outputs'
import { isUnverified } from '../songs'
import type { ActivityLog } from './activity'
import type { ToolCall } from './brain'
import { entryFor, quote, type CatalogEntry, type Refusal } from './catalog'
import { effects, slidesChanged, stamp } from './impact'
import { isRecord } from './records'
import { ASSISTANT, codeOf, type Recorder } from './recorder'
import { looksLikeScripture, mayRewrite, sameWords, scriptureSlides, SCRIPTURE_REFUSED } from './scripture-guard'

export const MAX_CALLS = 20
export const CARD_LIFE = 60_000

export type Outcome = { ok: true; data: unknown } | ({ ok: false } & Refusal)

/** One operator message and everything the assistant does about it. */
export interface Turn {
  /** What the operator asked for lately, for the scripture guard. */
  request: string
  calls: number
  /** The 20 call limit is in the log already. */
  limited: boolean
}
export const newTurn = (request: string): Turn => ({ request, calls: 0, limited: false })

/** How a call shows in the chat. */
export interface Row {
  summary: string
  risk: Risk
  status: ToolStatus
  error: string | null
  logId: string | null
}

type Changing = Exclude<CatalogEntry, { risk: 'read' }>
interface Ready {
  call: ToolCall
  entry: Changing
  act: unknown
  text: string
  asks: boolean
  /** The state once this has run, as far as can be told without running it. */
  leaves: ShowState
}

/** One proposed edit. */
interface Step extends Ready {
  request: string
  logId: string
  /** The service it was proposed for. */
  documentId: number
  /** The items and library songs it is about, as they were: a change to one of them ends the proposal. */
  relies: (Item | SongItem)[]
  /** The id of the item it adds. */
  made: string | undefined
}
interface Replay {
  state: ShowState
  steps: Ready[]
  /** What Apply would change for the room. */
  effects: string[]
}
export type DraftEnd = 'applied' | 'discarded' | 'expired'

type Verdict = 'allowed' | 'denied' | 'expired' | 'stale' | 'stopped'
interface Card {
  view: CardView
  still(): boolean
  settle(verdict: Verdict): void
}

const REASONS: Record<Exclude<Verdict, 'allowed'>, Refusal & { status: 'denied' | 'expired' | 'stopped' }> = {
  denied: { status: 'denied', code: 'denied', error: 'You said no. Nothing was changed.' },
  expired: { status: 'expired', code: 'expired', error: 'That request expired. Nothing was changed.' },
  stale: { status: 'expired', code: 'expired', error: 'That request no longer matched what\'s on screen, so it was cancelled.' },
  stopped: { status: 'stopped', code: 'stopped', error: 'Stopped before it ran.' },
}
const LIMIT: Refusal = { code: 'rate_limited', error: `The assistant stops after ${MAX_CALLS} actions in one go.` }
const NOT_APPLIED: Refusal = { code: 'not_applied', error: 'Apply the proposed changes first.' }
const GONE: CommandResult = { ok: false, error: 'Those changes are different now. Read them again.' }
const SKIPPED: Refusal = { code: 'skipped', error: 'Skipped, because the action before it failed.' }

const isRefusal = (value: object): value is Refusal => 'code' in value

/** Refuses text that is, or may be, Bible text the assistant wrote or reworded. */
function breaksScripture(entry: Changing, input: unknown, state: ShowState, request: string): boolean {
  const written = entry.writes?.(input, state)
  if (!written) return false
  const { text, label = '', song, slide, replaces } = written
  if (slide) return !mayRewrite(slide.item, slide.slideId, slide.lines, request)
  if (replaces?.kind === 'song' && scriptureSlides(replaces).length) {
    // Slides that hold scripture may only have their lines broken differently.
    return !sameWords(replaces.sections.flatMap((s) => s.slides.flatMap((one) => one.content.lines)).join('\n'), text)
  }
  return looksLikeScripture(text, { label, request, song: song === true })
}

/** The item one edit adds, if it adds one. */
const newItem = (before: ShowState, after: ShowState): string | undefined =>
  after.service.items.find((i) => i.id === after.selectedItemId && !before.service.items.some((b) => b.id === i.id))?.id

const itemIdOf = (call: ToolCall): string | undefined => {
  const itemId = isRecord(call.input) ? call.input['itemId'] : undefined
  return typeof itemId === 'string' ? itemId : undefined
}

export type Gate = ReturnType<typeof createGate>

export function createGate(options: {
  show: Show
  log: ActivityLog
  recorder: Recorder
  /** "Let the assistant press Next and Prev without asking". */
  letStep: () => boolean
  onChange: () => void
  /** What became of a proposal, with the log row of an Apply. */
  onDraft?: (end: DraftEnd, applied: { summary: string; logId: string } | null) => void
  now?: () => number
}) {
  const { show, log, recorder, letStep, onChange, onDraft = () => undefined, now = Date.now } = options
  let cards: Card[] = []
  let nextCard = 1
  /** The proposed edits, in order. Nothing in the show knows about them. */
  let draft: Step[] = []
  /** The item new ones go after, or the section they go into, as it was when the proposal began: looking around must not move them. */
  let from: Pick<ShowState, 'selectedItemId' | 'selectedGroupId'> = { selectedItemId: null, selectedGroupId: null }
  let shown = { key: '', id: '' }
  let nextProposal = 1
  let replayed: { real: ShowState | null; draft: Step[]; result: Replay | null } = { real: null, draft, result: null }
  const applyAll = (steps: Ready[]) => ({ type: 'apply_edits', from: from.selectedItemId, fromGroup: from.selectedGroupId, actions: steps.map((step) => step.act) })

  /** Works out what a call would do from `state`, and whether the operator must OK it. Changes nothing. */
  function prepare(call: ToolCall, entry: Changing, state: ShowState, request: string, at: number): Ready | Refusal {
    const parsed = entry.input.safeParse(call.input ?? {})
    if (!parsed.success) {
      const [issue] = parsed.error.issues
      return { code: 'invalid', error: `Check ${issue?.path.join('.') || 'the input'}: ${issue?.message ?? 'not valid'}.` }
    }
    if (breaksScripture(entry, parsed.data, state, request)) return { code: 'scripture_refused', error: SCRIPTURE_REFUSED }
    const plan = entry.plan(parsed.data, state)
    if (isRefusal(plan)) return plan
    const tried = entry.untried ? { ok: true as const, state } : apply(state, plan.act, at, undefined, 'assistant')
    if (!tried.ok) return { code: codeOf(tried.error), error: tried.error }

    const starts = call.name === 'go_live' || call.name === 'end_show'
    const changes = starts ? [] : effects(state, tried.state)
    const step = call.name === 'next' || call.name === 'prev'
    const asks = entry.asks === true
      || (state.onAir && ((entry.risk === 'live' && !(step && letStep())) || (!step && changes.length > 0) || entry.interrupts === true))
    // A proposal says once what all of its edits change together.
    const where = !state.onAir || starts || entry.staged ? '' : ` ${changes.join(' ') || 'No screen changes.'}`
    return { call, entry, act: plan.act, text: plan.text + where, asks, leaves: tried.state }
  }

  /** The proposed edits worked out again on the show as it is now, or null when they would no longer do what they say. */
  function replay(): Replay | null {
    const real = show.state()
    // Asked for on every push to the panel: worked out once for each state of the show and the proposal.
    if (replayed.real !== real || replayed.draft !== draft) replayed = { real, draft, result: workOut(real) }
    return replayed.result
  }

  function workOut(real: ShowState): Replay | null {
    const { selectedItemId, selectedGroupId } = from
    if (selectedItemId !== null && !real.service.items.some((i) => i.id === selectedItemId)) return null
    if (selectedGroupId !== null && !real.service.groups?.some((g) => g.id === selectedGroupId)) return null
    let state: ShowState = { ...real, ...from }
    const here = new Set<Item | SongItem>([...real.service.items, ...real.library])
    const steps: Ready[] = []
    for (const step of draft) {
      if (step.documentId !== real.documentId || step.relies.some((one) => !here.has(one))) return null
      const again = prepare(step.call, step.entry, state, step.request, now())
      // An id that now goes to something else would send the edits after it to the wrong item.
      if (isRefusal(again) || again.text !== step.text || newItem(state, again.leaves) !== step.made) return null
      steps.push(again)
      state = again.leaves
    }
    const applied = apply(real, applyAll(steps), now(), undefined, 'assistant')
    return applied.ok ? { state, steps, effects: effects(real, applied.state) } : null
  }

  const proposed = (): ShowState => (draft.length ? replay()?.state : undefined) ?? show.state()

  /** The call names an item that is only in the proposal. */
  function onlyProposed(call: ToolCall): boolean {
    const itemId = itemIdOf(call)
    return itemId !== undefined && !show.state().service.items.some((i) => i.id === itemId) && proposed().service.items.some((i) => i.id === itemId)
  }

  function stage(ready: Ready, onto: ShowState, request: string, logId: string): void {
    const real = show.state()
    if (!draft.length) from = { selectedItemId: real.selectedItemId, selectedGroupId: selectedGroup(real)?.id ?? null }
    const { input } = ready.call
    const itemId = itemIdOf(ready.call)
    const relies = [
      ...real.service.items.filter((i) => i.id === itemId),
      ...real.library.filter((song) => isRecord(input) && song.id === input['libraryId']),
    ]
    draft = [...draft, { ...ready, request, logId, relies, documentId: real.documentId, made: newItem(onto, ready.leaves) }]
  }

  function dropDraft(result: 'discarded' | 'expired'): void {
    const dropped = draft
    draft = []
    for (const { logId } of dropped) log.settle(logId, result, result, REASONS[result === 'expired' ? 'stale' : 'denied'].error)
    onDraft(result, null)
    onChange()
  }

  function proposal(): ProposalView | null {
    const again = draft.length ? replay() : null
    if (!again) return null
    const real = show.state()
    let before: ShowState = real
    const rows = again.steps.map((step) => {
      const row = { action: step.call.name, text: step.text, ...slidesChanged(before, step.leaves) }
      before = step.leaves
      return row
    })
    const view = {
      rows, effects: again.effects, onAir: real.onAir,
      unverified: again.state.service.items.some((item) => isUnverified(item) && !real.service.items.includes(item)),
    }
    const key = JSON.stringify(view)
    if (key !== shown.key) shown = { key, id: `proposal-${nextProposal++}` }
    return { id: shown.id, ...view }
  }

  /** The operator's Apply: every edit at once, as one step for Undo. */
  function applyDraft(proposalId: string): CommandResult {
    const again = proposal()?.id === proposalId ? replay() : null
    if (!again) return GONE
    const steps = draft
    // Emptied first: the show tells its listeners before `act` returns.
    draft = []
    const rows = steps.map((step) => step.logId)
    const summary = `Apply ${steps.length} ${steps.length === 1 ? 'change' : 'changes'}. ${steps.map((step) => step.text).join(' ')}`
    let logId = ''
    const result = recorder.perform(applyAll(again.steps), (r) => {
      logId = log.add({ actor: ASSISTANT, action: 'apply_changes', summary, result: r.ok ? 'done' : 'failed', errorCode: r.ok ? null : codeOf(r.error), detail: r.ok ? null : r.error })
      return logId
    }, 'assistant', rows)
    if (!result.ok) {
      draft = steps
      onChange()
      return { ok: false, error: result.error }
    }
    for (const row of rows) log.settle(row, 'done')
    onDraft('applied', { summary, logId })
    onChange()
    return { ok: true }
  }

  function dismiss(card: Card, verdict: Verdict): void {
    if (!cards.includes(card)) return
    cards = cards.filter((c) => c !== card)
    card.settle(verdict)
    onChange()
  }

  /** Puts up one card for `group` and waits for the operator, the clock, a change that makes it untrue, or Stop. */
  function askOperator(group: Ready[], before: ShowState, turn: Turn, signal: AbortSignal): Promise<Verdict> {
    const at = now()
    const basis = stamp(before)
    const items = new Map(before.service.items.map((i) => [i.id, i]))
    const targets = group.flatMap(({ call }) => itemIdOf(call) ?? [])
    const replaces = group.some(({ call }) => call.name === 'create_service' || call.name === 'open_service')
    const travels = group.some(({ call }) => call.name === 'undo' || call.name === 'redo')
    /** The card still says exactly what would happen: same basis, same items, and the same sentences when worked out again. */
    const still = (): boolean => {
      let state = show.state()
      if (stamp(state) !== basis || (replaces && state.service !== before.service)) return false
      // "The last change" must still be the one the operator was asked about.
      if (travels && (state.undo !== before.undo || state.redo !== before.redo)) return false
      if (targets.some((id) => state.service.items.find((i) => i.id === id) !== items.get(id))) return false
      return group.every((ready) => {
        const again = prepare(ready.call, ready.entry, state, turn.request, at)
        if (isRefusal(again) || again.text !== ready.text) return false
        state = again.leaves
        return true
      })
    }
    return new Promise((resolve) => {
      const card: Card = {
        view: {
          id: `card-${nextCard++}`,
          live: before.onAir || group.some(({ call }) => call.name === 'go_live'),
          rows: group.map(({ call, text }) => ({ action: call.name, text })),
          expiresAt: at + CARD_LIFE,
        },
        still,
        settle(verdict) {
          clearTimeout(timer)
          signal.removeEventListener('abort', stop)
          resolve(verdict)
        },
      }
      const stop = () => dismiss(card, 'stopped')
      const timer = setTimeout(() => dismiss(card, 'expired'), CARD_LIFE)
      signal.addEventListener('abort', stop)
      cards = [...cards, card]
      onChange()
    })
  }

  const offShow = show.onChange(() => {
    for (const card of cards) if (!card.still()) dismiss(card, 'stale')
    if (draft.length && !replay()) dropDraft('expired')
  })

  /** Runs one turn step's calls in order and answers every one of them. */
  async function run(calls: ToolCall[], turn: Turn, signal: AbortSignal, onRow: (call: ToolCall, row: Row) => void): Promise<Outcome[]> {
    const outcomes: Outcome[] = []

    const refuse = (call: ToolCall, risk: Risk, why: Refusal, status: 'failed' | 'refused', summary: string) => {
      const logId = log.add({ actor: ASSISTANT, action: call.name, summary, inputs: call.input, result: status, errorCode: why.code, detail: why.error })
      onRow(call, { summary, risk, status, error: why.error, logId })
      outcomes.push({ ok: false, ...why })
    }

    /** Runs a prepared action. `waiting` is its log row, if it was on a card. */
    const perform = ({ call, entry, act, text }: Ready, waiting?: string): boolean => {
      let logId = ''
      const result = recorder.perform(act, (r) => {
        const failure = r.ok ? null : { code: codeOf(r.error), error: r.error }
        logId = waiting ?? log.add({ actor: ASSISTANT, action: call.name, summary: text, inputs: call.input, result: r.ok ? 'done' : 'failed', errorCode: failure?.code ?? null, detail: failure?.error ?? null })
        if (waiting) log.settle(waiting, r.ok ? 'done' : 'failed', failure?.code ?? null, failure?.error ?? null)
        return logId
      }, 'assistant')
      onRow(call, { summary: text, risk: entry.risk, status: result.ok ? 'done' : 'failed', error: result.ok ? null : result.error, logId })
      outcomes.push(result.ok
        ? { ok: true, data: { done: text, ...entry.result?.(show.state()) } }
        : { ok: false, code: codeOf(result.error), error: result.error })
      return result.ok
    }

    while (outcomes.length < calls.length) {
      const call = calls[outcomes.length]
      if (!call) break
      const entry = entryFor(call.name)
      const label = call.name.replaceAll('_', ' ')
      const summary = `${label.charAt(0).toUpperCase()}${label.slice(1)}`
      if (signal.aborted) {
        onRow(call, { summary, risk: 'risk' in entry ? entry.risk : 'read', status: 'stopped', error: null, logId: null })
        outcomes.push({ ok: false, code: 'stopped', error: REASONS.stopped.error })
        continue
      }
      if (turn.calls >= MAX_CALLS) {
        // One row says it: a model that keeps going must not push everything else out of the log.
        if (turn.limited) outcomes.push({ ok: false, ...LIMIT })
        else refuse(call, 'risk' in entry ? entry.risk : 'read', LIMIT, 'refused', summary)
        turn.limited = true
        continue
      }
      turn.calls++
      if (isRefusal(entry)) {
        refuse(call, 'read', entry, entry.code === 'invalid' ? 'refused' : 'failed', quote(call.name, 60))
        continue
      }
      if (entry.risk === 'read') {
        const parsed = entry.input.safeParse(call.input ?? {})
        if (!parsed.success) {
          refuse(call, 'read', { code: 'invalid', error: 'Check the input.' }, 'failed', entry.summary)
          continue
        }
        const data = entry.read(parsed.data, { state: show.state(), proposed: proposed(), changes: draft.map((step) => step.text), now: now(), log: log.entries(), pending: cards.length })
        if (data === null) {
          refuse(call, 'read', { code: 'not_found', error: 'No such item.' }, 'failed', entry.summary)
          continue
        }
        const logId = log.add({ actor: ASSISTANT, action: call.name, summary: entry.summary, inputs: parsed.data, result: 'done' })
        onRow(call, { summary: entry.summary, risk: 'read', status: 'done', error: null, logId })
        outcomes.push({ ok: true, data })
        continue
      }

      const before = show.state()
      // An edit builds on the edits already proposed. Everything else acts on the show as it is.
      const onto = entry.staged ? proposed() : before
      const first = prepare(call, entry, onto, turn.request, now())
      if (isRefusal(first)) {
        const why = !entry.staged && onlyProposed(call) ? NOT_APPLIED : first
        refuse(call, entry.risk, why, why.code === 'scripture_refused' ? 'refused' : 'failed', summary)
        continue
      }
      if (entry.staged) {
        const logId = log.add({ actor: ASSISTANT, action: call.name, summary: first.text, inputs: call.input, result: 'proposed' })
        stage(first, onto, turn.request, logId)
        onRow(call, { summary: first.text, risk: entry.risk, status: 'proposed', error: null, logId })
        outcomes.push({ ok: true, data: { proposed: first.text, note: 'Not in the service yet. The operator applies or discards it.', ...entry.result?.(first.leaves) } })
        onChange()
        continue
      }
      if (!first.asks) {
        perform(first)
        continue
      }

      // One card holds this call and the asking calls right after it, each worked out from the state the last one leaves.
      const group = [first]
      for (const following of calls.slice(outcomes.length + 1)) {
        const nextEntry = entryFor(following.name)
        if (turn.calls >= MAX_CALLS || isRefusal(nextEntry) || nextEntry.risk === 'read' || nextEntry.staged) break
        const ready = prepare(following, nextEntry, group.at(-1)?.leaves ?? before, turn.request, now())
        if (isRefusal(ready) || !ready.asks) break
        turn.calls++
        group.push(ready)
      }
      const waiting = group.map((ready) => {
        const logId = log.add({ actor: ASSISTANT, action: ready.call.name, summary: ready.text, inputs: ready.call.input, result: 'waiting' })
        onRow(ready.call, { summary: ready.text, risk: ready.entry.risk, status: 'waiting', error: null, logId })
        return logId
      })
      const verdict = await askOperator(group, before, turn, signal)
      let going = verdict === 'allowed'
      for (const [i, ready] of group.entries()) {
        const logId = waiting[i] ?? ''
        if (going) {
          going = perform(ready, logId)
          continue
        }
        const { status, code, error } = verdict === 'allowed' ? { ...SKIPPED, status: 'failed' as const } : REASONS[verdict]
        // The log has no "stopped": the operator ended it, so it was not allowed.
        log.settle(logId, status === 'stopped' ? 'denied' : status, code, error)
        onRow(ready.call, { summary: ready.text, risk: ready.entry.risk, status, error, logId })
        outcomes.push({ ok: false, code, error })
      }
    }
    return outcomes
  }

  return {
    run,
    cards: (): CardView[] => cards.map((c) => c.view),
    proposal,
    apply: applyDraft,
    discard(proposalId?: string): CommandResult {
      if (proposalId !== undefined && proposal()?.id !== proposalId) return GONE
      if (draft.length) dropDraft('discarded')
      return { ok: true }
    },
    /** The operator's answer. An Allow counts only while the card is on time and still true. */
    answer(cardId: string, allow: boolean): CommandResult {
      const card = cards.find((c) => c.view.id === cardId)
      if (!card) {
        warn('assistant-answer', Object.assign(new Error('gone'), { code: 'NO_CARD' }))
        return { ok: false, error: REASONS.expired.error }
      }
      if (!allow) dismiss(card, 'denied')
      else if (now() >= card.view.expiresAt) dismiss(card, 'expired')
      else dismiss(card, card.still() ? 'allowed' : 'stale')
      return { ok: true }
    },
    stop(): void {
      offShow()
      for (const card of cards) dismiss(card, 'stopped')
    },
  }
}
