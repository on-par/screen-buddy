// The schedule (issue 21): what is coming up, in Show's status line, and the editor with a rehearsal and the history.
// A thin adapter: main works out the times, runs the actions and rehearses them.
import { useCallback, useEffect, useRef, useState } from 'react'
import { dateText, isScheduleInput, localDate, timeText, WEEKDAYS, type ScheduleAction, type ScheduleInput, type ScheduleRecord, type ScheduleRehearsal } from '../../shared/schedule'
import type { ControlView, ScheduledView } from '../../shared/view'
import { warn } from '../../shared/warn'
import { AutoButton, ItemPicker, itemsFor } from './Macros'
import { act, useNow } from './parts'
import { Preview } from './Preview'
import './schedule.css'

const NEAR = 60 * 60_000

/** "8:30 AM" today, "Sun, Jan 3, 8:30 AM" on another day. */
const momentText = (at: number, now: number) => (localDate(at) === localDate(now) ? timeText(at) : `${dateText(localDate(at))}, ${timeText(at)}`)

function untilText(at: number, now: number): string {
  const seconds = Math.max(0, Math.ceil((at - now) / 1000))
  return `in ${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`
}

/** The one thing worth saying about the whole schedule now. */
function advice(view: ControlView, now: number): string {
  const next = view.schedule.find((e) => e.next && !e.next.skipped)?.next
  if (!view.schedule.some((e) => e.next)) return 'Every scheduled time has passed. Is this the right service?'
  if (!view.schedule.some((e) => e.next && localDate(e.next.at) === localDate(now))) return 'Nothing more is scheduled today. Is this the right service?'
  if (!view.macrosArmed) return 'Auto is off, so nothing runs by itself.'
  return next && !view.onAir ? 'Not live yet. Press Go Live so people see it.' : ''
}

function SkipButton({ event, onError }: { event: ScheduledView; onError: (text: string) => void }) {
  const { next } = event
  if (!next) return null
  return (
    <button type="button" className="btn" aria-label={`${next.skipped ? 'Put back' : 'Skip'} ${event.name}, ${dateText(next.date)}`}
      title={next.skipped ? 'Run it after all' : 'Leave it out this one time'}
      onClick={() => void act({ type: 'skip_scheduled', scheduleId: event.id, date: next.date, skip: !next.skipped })
        .then((result) => onError(result?.ok ? '' : result?.error ?? 'Couldn’t change the schedule.'))}>
      {next.skipped ? 'Put back' : 'Skip'}
    </button>
  )
}

/** The next action, with Skip and the Auto switch, always in sight in Show. The rest is in the editor. */
export function ScheduleBar({ view }: { view: ControlView }) {
  const now = useNow(view.schedule.length > 0)
  const [editing, setEditing] = useState(false)
  const [error, setError] = useState('')
  const coming = view.schedule.find((e) => e.next && !e.next.skipped)
  const trouble = view.schedule.find((e) => e.problem ?? e.conflict)
  const note = error || advice(view, now)
  return (
    <section className="schedule" aria-label="Schedule">
      <button type="button" className="btn" title="Run actions at set times" onClick={() => setEditing(true)}>
        Schedule{trouble && <span className="warn-text" role="img" aria-label={`${trouble.name}: ${trouble.problem ?? trouble.conflict ?? ''}`}>!</span>}
      </button>
      {view.schedule.length > 0 && <>
        <span className="what">
          {coming?.next && <span>{coming.name} <small>{momentText(coming.next.at, now)}{coming.next.at - now < NEAR && ` · ${untilText(coming.next.at, now)}`}</small></span>}
          {note && <small role={error ? 'alert' : undefined}>{note}</small>}
        </span>
        {coming && <SkipButton event={coming} onError={setError} />}
        <AutoButton view={view} />
      </>}
      {editing && <ScheduleEditor view={view} onClose={() => setEditing(false)} />}
    </section>
  )
}

/** When an action comes up next, and leaving that one time out. */
function NextTime({ event }: { event: ScheduledView }) {
  const now = useNow(true)
  const [error, setError] = useState('')
  const { next, following } = event
  return (
    <div className="next-time">
      <span>{!next ? 'It will not run again.' : `${next.skipped ? 'Skipped' : 'Next'}: ${momentText(next.at, now)}`}
        {following !== null && <span className="mute"> · then {momentText(following, now)}</span>}</span>
      <SkipButton event={event} onError={setError} />
      {error && <span role="alert" className="warn-text">{error}</span>}
    </div>
  )
}

const RUN_NAMES: Record<ScheduleAction['do'], string> = {
  show_item: 'Show an item', select_item: 'Get an item ready', start_timer: 'Start a timer', macro: 'Run a macro',
}

function firstRun(kind: string, view: ControlView): ScheduleAction {
  if (kind === 'macro') return { do: 'macro', macroId: view.macros[0]?.id ?? '' }
  const step = kind === 'select_item' || kind === 'start_timer' ? kind : 'show_item'
  return { do: step, itemId: itemsFor(view.items, step)[0]?.id ?? '' }
}

function RunPicker({ run, view, change }: { run: ScheduleAction; view: ControlView; change: (run: ScheduleAction) => void }) {
  return (
    <div className="macro-top">
      <label>Do this
        <select value={run.do} onChange={(e) => change(firstRun(e.target.value, view))}>
          {Object.entries(RUN_NAMES).map(([kind, label]) => <option key={kind} value={kind}>{label}</option>)}
        </select>
      </label>
      <label>Which
        {run.do === 'macro' ? (
          <select value={run.macroId} onChange={(e) => change({ do: 'macro', macroId: e.target.value })}>
            {!view.macros.some((m) => m.id === run.macroId) && <option value={run.macroId}>{run.macroId ? 'Missing macro: choose another' : 'Make a macro first'}</option>}
            {view.macros.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
          </select>
        ) : <ItemPicker label="Which" items={itemsFor(view.items, run.do)} value={run.itemId} onChange={(itemId) => change({ ...run, itemId })} />}
      </label>
    </div>
  )
}

const THIS_MAC = Intl.DateTimeFormat().resolvedOptions().timeZone
const ZONES = Intl.supportedValuesOf('timeZone')

function EventForm({ event, view, saved }: { event: ScheduledView | null; view: ControlView; saved: (when: 'saved' | 'deleted') => void }) {
  const [today] = useState(() => localDate(Date.now()))
  const [run, setRun] = useState<ScheduleAction>(() => event?.run ?? firstRun('show_item', view))
  const [time, setTime] = useState(event?.time ?? '')
  const [weekly, setWeekly] = useState(event ? 'weekdays' in event.repeat : true)
  const [weekdays, setWeekdays] = useState<number[]>(event && 'weekdays' in event.repeat ? event.repeat.weekdays : [0])
  const [until, setUntil] = useState(event && 'weekdays' in event.repeat ? event.repeat.until ?? '' : '')
  const [on, setOn] = useState(event && 'on' in event.repeat ? event.repeat.on : today)
  const [timeZone, setTimeZone] = useState(event?.timeZone ?? '')
  const [skip, setSkip] = useState(event?.skip ?? [])
  const [error, setError] = useState('')
  const [deleting, setDeleting] = useState(false)
  const save = async () => {
    const draft: ScheduleInput = {
      run, time, ...(timeZone && { timeZone }), repeat: weekly ? { weekdays, ...(until && { until }) } : { on }, ...(weekly && skip.length && { skip }),
    }
    if (!isScheduleInput(draft)) {
      setError('Choose a time and a date.')
      return
    }
    const result = await act({ type: 'save_scheduled', ...(event && { scheduleId: event.id }), event: draft })
    if (result?.ok) saved('saved')
    else setError(result?.error ?? 'Couldn’t save it.')
  }
  return (
    <form className="macro-form" onSubmit={(e) => { e.preventDefault(); void save() }}>
      {event && <NextTime event={event} />}
      {event?.problem && <span className="warn-text">{event.problem}</span>}
      {event?.conflict && <span className="warn-text">{event.conflict}</span>}
      <RunPicker run={run} view={view} change={setRun} />
      {run.do === 'select_item' && <span className="mute">Its slides open for you. The screens change only when you click one.</span>}
      <div className="macro-top">
        <label>At<input type="time" value={time} onChange={(e) => setTime(e.target.value)} /></label>
        <label>Repeat
          <select value={weekly ? 'weekly' : 'once'} onChange={(e) => setWeekly(e.target.value === 'weekly')}>
            <option value="weekly">Every week</option>
            <option value="once">Once</option>
          </select>
        </label>
        {!weekly && <label>On<input type="date" min={today} value={on} onChange={(e) => setOn(e.target.value)} /></label>}
      </div>
      {weekly && <div className="weekdays" role="group" aria-label="Days">
        {WEEKDAYS.map((day, n) => (
          <button key={day} type="button" className="btn" aria-label={day} aria-pressed={weekdays.includes(n)}
            onClick={() => setWeekdays(weekdays.includes(n) ? weekdays.filter((d) => d !== n) : [...weekdays, n])}>{day.slice(0, 3)}</button>
        ))}
      </div>}
      <details className="more-options" open={Boolean(event?.timeZone ?? until) || skip.length > 0}>
        <summary>More options</summary>
        <div className="macro-top">
          <label>Time zone
            <select value={timeZone} onChange={(e) => setTimeZone(e.target.value)}>
              <option value="">This Mac’s time ({THIS_MAC.replaceAll('_', ' ')})</option>
              {timeZone && !ZONES.includes(timeZone) && <option value={timeZone}>{timeZone}</option>}
              {ZONES.map((zone) => <option key={zone} value={zone}>{zone.replaceAll('_', ' ')}</option>)}
            </select>
          </label>
          {weekly && <label>Last day<input type="date" min={today} value={until} onChange={(e) => setUntil(e.target.value)} /></label>}
          {weekly && <label>Skip a date
            <input type="date" min={today} value="" onChange={(e) => {
              const date = e.target.value
              if (date && !skip.includes(date)) setSkip([...skip, date].toSorted((a, b) => a.localeCompare(b)))
            }} />
          </label>}
        </div>
        {weekly && skip.length > 0 && <div className="skipped" role="group" aria-label="Skipped dates">
          {skip.map((date) => <button key={date} type="button" className="btn" title="Put this date back" onClick={() => setSkip(skip.filter((d) => d !== date))}>{dateText(date)} ×</button>)}
        </div>}
      </details>
      {error && <span role="alert" className="warn-text">{error}</span>}
      <footer>
        {event && <button type="button" className="btn destructive" onClick={() => {
          if (!deleting) setDeleting(true)
          else void act({ type: 'delete_scheduled', scheduleId: event.id }).then(() => saved('deleted'))
        }}>{deleting ? 'Delete for good' : 'Delete'}</button>}
        <span className="spacer" />
        <button type="submit" className="btn primary">Save</button>
      </footer>
    </form>
  )
}

const STATUS: Record<ScheduleRecord['status'], string> = { running: 'Running', done: 'Done', failed: 'Failed', stopped: 'Stopped', skipped: 'Skipped', missed: 'Missed' }
const bad = (status: ScheduleRecord['status']) => (status === 'failed' || status === 'missed' ? 'warn-text' : undefined)

function History({ log }: { log: ScheduleRecord[] }) {
  if (!log.length) return null
  return (
    <details className="macro-history">
      <summary>History</summary>
      <ul>
        {log.map((r) => (
          <li key={r.key}>
            <strong>{r.name}</strong> <span className="mute">{dateText(localDate(r.at))}, {timeText(r.at)} · {r.service}</span>
            <div className={bad(r.status)}>{STATUS[r.status]}{r.detail && `. ${r.detail}`}</div>
          </li>
        ))}
      </ul>
    </details>
  )
}

/** A day of the schedule run on a copy of the show: pick a line to see the screens at that moment. */
function Rehearsal() {
  const [result, setResult] = useState<ScheduleRehearsal | null>(null)
  const [at, setAt] = useState(0)
  const load = useCallback((date: string | null) => {
    window.schedule.rehearse(date).then((day) => {
      setResult(day)
      setAt(0)
    }, (reason: unknown) => warn('schedule-rehearse', reason))
  }, [])
  useEffect(() => load(null), [load])
  if (!result) return null
  const { days, date, steps } = result
  const step = steps[at]
  if (!step) return <p className="mute">Nothing is coming up, so there is nothing to rehearse.</p>
  return (
    <section className="rehearsal" aria-label="Rehearsal">
      <div className="macro-form">
        <div className="macro-top">
          <label>Day
            <select value={date ?? ''} onChange={(e) => load(e.target.value)}>
              {days.map((day) => <option key={day} value={day}>{dateText(day)}</option>)}
            </select>
          </label>
        </div>
      </div>
      <figure>
        <Preview snapshot={step.snapshot} label={`Screens at ${timeText(step.at)}`} />
        <figcaption>
          <button type="button" className="btn" disabled={at === 0} onClick={() => setAt(at - 1)}>Back</button>
          <span className="mute">{timeText(step.at)}. Nothing changes for real.</span>
          <button type="button" className="btn" disabled={at === steps.length - 1} onClick={() => setAt(at + 1)}>Forward</button>
        </figcaption>
      </figure>
      <ol>
        {steps.map((s, i) => (
          <li key={i}>
            <button type="button" className="btn" aria-pressed={i === at} onClick={() => setAt(i)}>
              <span className="time">{timeText(s.at)}</span>
              <span className="what"><span>{s.name}</span>{s.status !== 'done' && <small className={bad(s.status)}>{STATUS[s.status]}{s.detail && `. ${s.detail}`}</small>}</span>
            </button>
          </li>
        ))}
      </ol>
    </section>
  )
}

/** Makes, changes and rehearses scheduled actions. Nothing here changes the screens. */
export function ScheduleEditor({ view, onClose }: { view: ControlView; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null)
  useEffect(() => { dialog.current?.showModal() }, [])
  const [editing, setEditing] = useState<string | null>(null)
  const [rehearsing, setRehearsing] = useState(false)
  // A save starts the form again from what was kept; after a new one, an empty form is ready for the next.
  const [round, setRound] = useState(0)
  const event = view.schedule.find((e) => e.id === editing) ?? null
  const choose = (id: string | null) => {
    setRehearsing(false)
    setEditing(id)
  }
  return (
    <dialog ref={dialog} className="macro-editor schedule-editor panel" aria-label="Edit schedule" onCancel={onClose}>
      <header>
        <h2>Schedule</h2>
        <span className="buttons">
          {view.schedule.length > 0 && <button type="button" className="btn" aria-pressed={rehearsing} onClick={() => setRehearsing(!rehearsing)}>Rehearse</button>}
          <button type="button" className="btn" onClick={onClose}>Done</button>
        </span>
      </header>
      <div className="macro-body">
        <nav aria-label="Scheduled actions">
          {view.schedule.map((e) => (
            <button key={e.id} type="button" className="btn" aria-pressed={!rehearsing && e.id === event?.id} onClick={() => choose(e.id)}>
              <span className="what"><span>{e.name}{(e.problem ?? e.conflict) && <span className="warn-text"> !</span>}</span><small>{e.when}{!e.next && ' · over'}</small></span>
            </button>
          ))}
          <button type="button" className="btn" aria-pressed={!rehearsing && !event} onClick={() => choose(null)}>+ New action</button>
        </nav>
        <div>
          {rehearsing ? <Rehearsal key={round} /> : <>
            {!event && <p className="mute">It runs at its time while Screen Buddy is open and <strong>Auto</strong> is on. Auto is off each time a service opens. The schedule can’t start or end the show.</p>}
            {!view.items.length ? <p>Add something to the service first.</p>
              : <EventForm key={`${event?.id ?? 'new'}-${round}`} event={event} view={view} saved={(how) => {
                if (how === 'deleted') setEditing(null)
                setRound(round + 1)
              }} />}
            <History log={view.scheduleLog} />
          </>}
        </div>
      </div>
    </dialog>
  )
}
