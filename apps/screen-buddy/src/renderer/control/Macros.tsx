// Macros (issue 20): the buttons under the service order, the bar while one waits, and the editor.
// A thin adapter: main checks, tries and runs them.
import { useEffect, useRef, useState } from 'react'
import { isMacroInput, MACRO_KEYS, MAX_WAIT, type MacroInput, type MacroRecord, type MacroRehearsal, type MacroStep, type MacroTrigger } from '../../shared/macro'
import type { ControlView, ItemView, MacroView } from '../../shared/view'
import { warn } from '../../shared/warn'
import { act, useNow } from './parts'
import { Preview } from './Preview'
import { SpellInput } from './spelling/SpellField'
import './macros.css'

/** Lets macros and scheduled actions run by themselves, or stops them all at once. */
export function AutoButton({ view }: { view: ControlView }) {
  return (
    <button type="button" className="btn" aria-pressed={view.macrosArmed} data-on={view.macrosArmed}
      title={view.macrosArmed ? 'Actions run by themselves. Turn off to stop them all.' : 'Let macros and scheduled actions run by themselves'}
      onClick={() => void act({ type: 'arm_macros', armed: !view.macrosArmed })}>
      {view.macrosArmed ? 'Auto on' : 'Auto off'}
    </button>
  )
}

/** One press runs a macro. Problems show here, before anyone needs it. */
export function MacroStrip({ view, edit }: { view: ControlView; edit: () => void }) {
  const [error, setError] = useState('')
  const run = async (macro: MacroView) => {
    const result = await act({ type: 'run_macro', macroId: macro.id })
    setError(result?.ok ? '' : (result?.error ?? 'Couldn’t run the macro.'))
  }
  // One switch for all that runs by itself. With a schedule, it is in the status line.
  const automatic = !view.schedule.length && view.macros.some((m) => m.trigger)
  return (
    <section className="macros" aria-label="Macros">
      <header>
        <h3>Macros</h3>
        {automatic && <AutoButton view={view} />}
        <button type="button" className="btn" aria-label="Edit macros" onClick={edit}>Edit</button>
      </header>
      {view.macroRun ? <MacroStatus run={view.macroRun} /> : <div className="macro-list">
        {view.macros.map((macro) => {
          const problem = macro.lines.find((l) => l.problem)?.problem ?? macro.triggerProblem
          return (
            <button key={macro.id} type="button" className="btn macro-run" aria-label={`Run ${macro.name}${problem ? ', needs a fix' : ''}`} data-problem={problem !== undefined}
              title={[...macro.lines.map((l, i) => `${i + 1}. ${l.text}`), ...(macro.when ? [macro.when] : []), ...(problem ? [`Needs a fix: ${problem}`] : [])].join('\n')}
              onClick={() => void run(macro)}>
              <span>{macro.name}</span>
              {problem && <span className="warn-text">!</span>}
              {macro.key && <span className="kbd">{macro.key}</span>}
            </button>
          )
        })}
      </div>}
      {error && <span role="alert" className="warn-text">{error}</span>}
    </section>
  )
}

/** What a waiting macro does next, and Stop. In Show it takes the place of the buttons; elsewhere it floats. */
export function MacroStatus({ run, floating = false }: { run: NonNullable<ControlView['macroRun']>; floating?: boolean }) {
  const now = useNow(true)
  return (
    <div className={`macro-status${floating ? ' floating panel' : ''}`} role="status" aria-label="Macro running">
      <span><strong>{run.name}</strong> <br />{run.next} in {Math.max(0, Math.ceil((run.resumeAt - now) / 1000))} s</span>
      <button type="button" className="btn destructive" onClick={() => void act({ type: 'stop_macro' })}>Stop macro</button>
    </div>
  )
}

const STEP_NAMES: Record<MacroStep['do'], string> = {
  show_item: 'Show an item',
  select_item: 'Get an item ready',
  next: 'Next slide',
  start_timer: 'Start a timer',
  fade_music: 'Fade out the music',
  stop_music: 'Stop the music',
  stage_view: 'Change the Stage view',
  lower_third: 'Show a lower third',
  clear: 'Clear a layer',
  restore: 'Bring back a layer',
  wait: 'Wait',
}
const LAYERS = [['slide', 'Slide'], ['background', 'Background'], ['lowerThird', 'Lower third'], ['overlay', 'Overlay (clock, countdown, message)']] as const
const EVENTS: Record<MacroTrigger['on'], string> = {
  item_shown: 'When an item is shown', media_ended: 'When a video or audio ends', timer_finished: 'When a countdown reaches zero',
}

/** The items a step or trigger can use. */
export const itemsFor = (items: ItemView[], use: MacroStep['do'] | MacroTrigger['on']): ItemView[] =>
  items.filter((i) => use === 'start_timer' || use === 'timer_finished' ? i.kind === 'countdown'
    : use === 'media_ended' ? i.cues.some((c) => c.media === 'video' || c.media === 'audio') : i.cues.length > 0)

export function ItemPicker({ items, value, onChange, label }: { items: ItemView[]; value: string; onChange: (id: string) => void; label: string }) {
  return (
    <select aria-label={label} value={value} onChange={(e) => onChange(e.target.value)}>
      {!items.some((i) => i.id === value) && <option value={value}>{value ? 'Missing item: choose another' : 'Choose…'}</option>}
      {items.map((i) => <option key={i.id} value={i.id}>{i.title}</option>)}
    </select>
  )
}

function newStep(kind: string, view: ControlView): MacroStep | null {
  switch (kind) {
    case 'show_item':
    case 'select_item':
    case 'start_timer': return { do: kind, itemId: itemsFor(view.items, kind)[0]?.id ?? '' }
    case 'next':
    case 'fade_music':
    case 'stop_music': return { do: kind }
    case 'stage_view': return { do: kind, view: 'worship', screen: null }
    case 'lower_third': {
      const saved = view.lowerThirds[0]
      return { do: kind, content: saved ? { title: saved.title, subtitle: saved.subtitle, ...(saved.hideAfter && { hideAfter: saved.hideAfter }) } : { title: '', subtitle: '' } }
    }
    case 'clear':
    case 'restore': return { do: kind, layer: 'overlay' }
    case 'wait': return { do: kind, seconds: 5 }
    default: return null
  }
}

function StepFields({ step, view, change }: { step: MacroStep; view: ControlView; change: (step: MacroStep) => void }) {
  switch (step.do) {
    case 'show_item':
    case 'select_item':
    case 'start_timer':
      return <ItemPicker label="Item" items={itemsFor(view.items, step.do)} value={step.itemId} onChange={(itemId) => change({ ...step, itemId })} />
    case 'stage_view': {
      const stages = view.screens.filter((s) => s.layout === 'stage')
      const { screen } = step
      return <>
        <select aria-label="Stage screen" value={screen ?? ''} onChange={(e) => change({ ...step, screen: e.target.value || null })}>
          <option value="">All Stage screens</option>
          {screen !== null && !stages.some((s) => s.name === screen) && <option value={screen}>{screen}</option>}
          {stages.map((s) => <option key={s.id} value={s.name}>{s.name}</option>)}
        </select>
        <select aria-label="Stage view" value={step.view} onChange={(e) => change({ ...step, view: e.target.value === 'sermon' ? 'sermon' : 'worship' })}>
          <option value="worship">Worship</option>
          <option value="sermon">Sermon</option>
        </select>
      </>
    }
    case 'lower_third': {
      const { content } = step
      return <>
        <SpellInput aria-label="Title" placeholder="Name" list="macro-lower-thirds" value={content.title} onChange={(e) => {
          const title = e.target.value
          const saved = view.lowerThirds.find((l) => l.title === title)
          // The time to hide belongs to the saved one: other words don't take it along.
          change({ ...step, content: { title, subtitle: (saved ?? content).subtitle, ...(saved?.hideAfter && { hideAfter: saved.hideAfter }) } })
        }} />
        <SpellInput aria-label="Subtitle" placeholder="Role" value={content.subtitle} onChange={(e) => change({ ...step, content: { ...content, subtitle: e.target.value } })} />
        <datalist id="macro-lower-thirds">{view.lowerThirds.map((l) => <option key={l.id} value={l.title}>{l.subtitle}</option>)}</datalist>
      </>
    }
    case 'clear':
    case 'restore':
      return (
        <select aria-label="Layer" value={step.layer} onChange={(e) => {
          const layer = LAYERS.find(([kind]) => kind === e.target.value)?.[0]
          if (layer) change({ ...step, layer })
          else if (step.do === 'clear') change({ ...step, layer: 'all' })
        }}>
          {LAYERS.map(([kind, name]) => <option key={kind} value={kind}>{name}</option>)}
          {step.do === 'clear' && <option value="all">Everything</option>}
        </select>
      )
    case 'wait':
      return (
        <label className="seconds">
          <input type="number" aria-label="Seconds" min={1} max={MAX_WAIT} value={step.seconds || ''}
            onChange={(e) => change({ ...step, seconds: Math.min(MAX_WAIT, Math.max(0, Math.round(e.target.valueAsNumber || 0))) })} />
          seconds
        </label>
      )
    default: return null
  }
}

const STATUS: Record<MacroRecord['status'], string> = { running: 'Running', done: 'Done', failed: 'Failed', stopped: 'Stopped', skipped: 'Skipped' }

function History({ log }: { log: MacroRecord[] }) {
  if (!log.length) return null
  return (
    <details className="macro-history">
      <summary>Recent runs</summary>
      <ul>
        {log.map((r) => (
          <li key={r.id}>
            <strong>{r.name}</strong> <span className="mute">{new Date(r.at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}{r.trigger && ` · ${r.trigger}`}</span>
            <div className={r.status === 'failed' ? 'warn-text' : undefined}>{STATUS[r.status]} · {r.ran.length} of {r.total} steps{r.detail && `. ${r.detail}`}</div>
            {r.status !== 'done' && r.ran.length > 0 && <div className="mute">Ran: {r.ran.join(', ')}</div>}
          </li>
        ))}
      </ul>
    </details>
  )
}

function Rehearsal({ result }: { result: MacroRehearsal }) {
  return (
    <section className="macro-preview" aria-label="Preview">
      <ol>
        {result.steps.map((s, i) => (
          <li key={i}>
            {s.text} <span className="mute">{s.after > 0 && `after ${s.after} s`}</span>
            {s.note && <span className="mute"> {s.note}</span>}
            {s.problem && <div className="warn-text" role="alert">{s.problem}</div>}
          </li>
        ))}
      </ol>
      <figure>
        <Preview snapshot={result.snapshot} label="Screens at the end" />
        <figcaption className="mute">{result.ok ? 'Screens at the end. Nothing changed for real.' : 'It would stop at the problem. Nothing changed for real.'}</figcaption>
      </figure>
    </section>
  )
}

function MacroForm({ macro, view, saved }: { macro: MacroView | null; view: ControlView; saved: (name: string | null) => void }) {
  const [name, setName] = useState(macro?.name ?? '')
  const [key, setKey] = useState(macro ? macro.key ?? '' : MACRO_KEYS.find((k) => !view.macros.some((m) => m.key === k)) ?? '')
  const [trigger, setTrigger] = useState<MacroTrigger | null>(macro?.trigger ?? null)
  // Steps can repeat, so each keeps a number of its own while it is edited and moved.
  const [steps, setSteps] = useState<{ id: number; step: MacroStep }[]>(() => (macro?.steps ?? []).map((step, id) => ({ id, step })))
  const nextId = useRef(steps.length)
  const [error, setError] = useState('')
  const [preview, setPreview] = useState<MacroRehearsal | null>(null)
  const [deleting, setDeleting] = useState(false)
  const draft: MacroInput = { name, ...(key && { key }), ...(trigger && { trigger }), steps: steps.map((s) => s.step) }
  const edit = (next: typeof steps) => {
    setSteps(next)
    setPreview(null)
  }
  const move = (at: number, by: 1 | -1) => {
    const next = [...steps]
    const [moved] = next.splice(at, 1)
    if (moved) next.splice(at + by, 0, moved)
    edit(next)
  }
  const usable = () => {
    const ok = isMacroInput(draft)
    setError(ok ? '' : `Waits last 1 to ${MAX_WAIT} seconds.`)
    return ok
  }
  const save = async () => {
    if (!usable()) return
    const result = await act({ type: 'save_macro', ...(macro && { macroId: macro.id }), macro: draft })
    if (result?.ok) saved(name.trim())
    else setError(result?.error ?? 'Couldn’t save the macro.')
  }
  const tryIt = () => {
    if (usable()) window.macros.rehearse(draft).then(setPreview, (reason: unknown) => warn('macro-rehearse', reason))
  }
  return (
    <form className="macro-form" onSubmit={(event) => { event.preventDefault(); void save() }}>
      <div className="macro-top">
        <label>Name<input value={name} autoFocus={!macro} placeholder="Start worship" onChange={(e) => setName(e.target.value)} /></label>
        <label>Key
          <select value={key} onChange={(e) => setKey(e.target.value)}>
            <option value="">None</option>
            {MACRO_KEYS.map((k) => <option key={k} value={k}>{k}</option>)}
          </select>
        </label>
      </div>
      <ol className="macro-steps" aria-label="Steps">
        {steps.map(({ id, step }, i) => {
          const problem = JSON.stringify(macro?.steps[i]) === JSON.stringify(step) ? macro?.lines[i]?.problem : undefined
          return (
            <li key={id} aria-label={`Step ${i + 1}`}>
              <span className="number">{i + 1}</span>
              <span className="step-name">{STEP_NAMES[step.do]}</span>
              <div className="fields">
                <StepFields step={step} view={view} change={(next) => edit(steps.map((s) => (s.id === id ? { id, step: next } : s)))} />
                {problem && <span className="warn-text">{problem}</span>}
              </div>
              <button type="button" className="btn" aria-label={`Move step ${i + 1} up`} disabled={i === 0} onClick={() => move(i, -1)}>↑</button>
              <button type="button" className="btn" aria-label={`Move step ${i + 1} down`} disabled={i === steps.length - 1} onClick={() => move(i, 1)}>↓</button>
              <button type="button" className="btn" aria-label={`Remove step ${i + 1}`} onClick={() => edit(steps.filter((s) => s.id !== id))}>×</button>
            </li>
          )
        })}
      </ol>
      <select className="add-step" aria-label="Add a step" value="" onChange={(e) => {
        const step = newStep(e.target.value, view)
        if (step) edit([...steps, { id: nextId.current++, step }])
      }}>
        <option value="">+ Add a step…</option>
        {Object.entries(STEP_NAMES).map(([kind, label]) => <option key={kind} value={kind}>{label}</option>)}
      </select>
      <div className="macro-top">
        <label>Start it
          <select value={trigger?.on ?? ''} onChange={(e) => {
            const on = (['item_shown', 'media_ended', 'timer_finished'] as const).find((event) => event === e.target.value)
            setTrigger(on ? { on, itemId: itemsFor(view.items, on)[0]?.id ?? '' } : null)
          }}>
            <option value="">Only when I press it</option>
            {Object.entries(EVENTS).map(([on, label]) => <option key={on} value={on}>{label}</option>)}
          </select>
        </label>
        {trigger && <label>Which
          <ItemPicker label="Which item" items={itemsFor(view.items, trigger.on)} value={trigger.itemId} onChange={(itemId) => setTrigger({ ...trigger, itemId })} />
        </label>}
      </div>
      {trigger && <span className="mute">It starts by itself only while <strong>Auto</strong> is on. Auto is off each time a service opens.
        {trigger.on === 'media_ended' && ' It then takes the place of the cue’s At end setting.'}</span>}
      {preview && <Rehearsal result={preview} />}
      {error && <span role="alert" className="warn-text">{error}</span>}
      <footer>
        {macro && <button type="button" className="btn destructive" onClick={() => {
          if (!deleting) setDeleting(true)
          else void act({ type: 'delete_macro', macroId: macro.id }).then(() => saved(null))
        }}>{deleting ? 'Delete for good' : 'Delete'}</button>}
        <span className="spacer" />
        <button type="button" className="btn" disabled={!steps.length} onClick={tryIt}>Preview</button>
        <button type="submit" className="btn primary">Save macro</button>
      </footer>
    </form>
  )
}

/** Makes, changes, tries and deletes macros. Nothing here changes the screens. */
export function MacroEditor({ view, onClose }: { view: ControlView; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null)
  useEffect(() => { dialog.current?.showModal() }, [])
  const [editing, setEditing] = useState<string | null>(view.macros[0]?.id ?? null)
  // A save or a delete starts the form again from what was kept.
  const [round, setRound] = useState(0)
  const macro = view.macros.find((m) => m.id === editing || `name:${m.name}` === editing) ?? null
  return (
    <dialog ref={dialog} className="macro-editor panel" aria-label="Edit macros" onCancel={onClose}>
      <header>
        <h2>Macros</h2>
        <button type="button" className="btn" onClick={onClose}>Done</button>
      </header>
      <div className="macro-body">
        <nav aria-label="This service’s macros">
          {view.macros.map((m) => (
            <button key={m.id} type="button" className="btn" aria-pressed={m.id === macro?.id} onClick={() => setEditing(m.id)}>
              <span>{m.name}</span>{m.key && <span className="kbd">{m.key}</span>}
            </button>
          ))}
          <button type="button" className="btn" aria-pressed={!macro} onClick={() => setEditing(null)}>+ New macro</button>
        </nav>
        <div>
          {!macro && <p className="mute">A macro runs several actions in order with one press. It is saved with this service and its templates. It can’t start or end the show.</p>}
          <MacroForm key={`${macro?.id ?? 'new'}-${round}`} macro={macro} view={view} saved={(name) => {
            setEditing(name === null ? null : `name:${name}`)
            setRound(round + 1)
          }} />
          <History log={view.macroLog} />
        </div>
      </div>
    </dialog>
  )
}
