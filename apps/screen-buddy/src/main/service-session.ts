// Save, reopen, recover (spec 13.11, 14.6, slice 2). ⌘S writes the `.screenbuddy` file. Unsaved work goes to a
// recovery file 2 seconds after it changes; a clean quit, or a save with no later changes, removes it. A relaunch
// after a crash asks "Restore last session?" once. Quitting while live or with unsaved work asks first (13.4).
// Templates are ordinary `.screenbuddy` files in the data folder's `templates`; the file name is the template's name.
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync } from 'node:fs'
import { basename, join } from 'node:path'
import type { Action, ActionResult, Service } from '../shared/model'
import type { AskView } from '../shared/view'
import { warn } from '../shared/warn'
import type { Show } from './outputs'
import { SAMPLE_NAME } from './sample-service'
import { writeAtomic } from './saved'
import { EXTENSION, fileText, openError, parseFile, type OpenError, type Opened } from './service-file'
import { ImportPresentation, isDirty } from './show'

/** How long after a change unsaved work reaches the recovery file (AC 49: work at most 2 seconds old). */
export const RECOVERY_DELAY_MS = 2000
const SAVE_FAILED = "Couldn't save. Your work is still open."
const TEMPLATE_FAILED = "Couldn't save the template."
const RENAME_FAILED = "Couldn't rename the template."
const DELETE_FAILED = "Couldn't delete the template."
const TEMPLATE_GONE = 'That template is gone.'
/** The recovery file's own field: the service file the work belongs to (null: never saved). */
const BELONGS_TO = 'recoveryFor'

/** The Mac's disk ignores case and how accents are stored: names with the same key are one file. */
const fileKey = (name: string) => name.normalize('NFC').toLowerCase()

/** Why a template can't have this name, if so. The name is the file name, so it must be one every disk takes. */
function templateNameError(name: string): string | null {
  if (!name) return 'Name the template.'
  if (/[\\/:*?"<>|\p{Cc}]/u.test(name) || name.startsWith('.')) return 'Use a name without \\ / : * ? " < > | or a leading dot.'
  return name.length > 80 ? 'Use a shorter name.' : null
}

/** Reads and checks a service file; the door `open_service` reads through. */
export function readServiceFile(path: string): Opened | OpenError {
  let text: string
  try {
    text = readFileSync(path, 'utf8')
  } catch (error) {
    warn('service-open', error)
    return openError('READ_FAILED')
  }
  const opened = parseFile(text, path)
  if ('code' in opened) console.warn(`[screen-buddy] service-open failed code=${opened.code}`)
  return opened
}

export interface Session {
  /** At launch: offers the last session after a crash, else reopens the last service file. */
  start(): void
  /** ⌘S, or Save as with a path. False when the service has no file yet (main asks where) or the write failed. */
  save(path?: string): boolean
  /** Try again after a failed save: the same place. False when there is none (main asks where). */
  retrySave(): boolean
  /** Whether ⌘S has a file to write to. */
  hasFile(): boolean
  /** ⌘O: opens a service file, asking first if this one has unsaved changes. */
  open(path: string): void
  importPortable(service: Service): void
  /** ⌘N: a new empty service, asking first if this one has unsaved changes. */
  create(): void
  /** The sample Sunday service, asking first if this one has unsaved changes. */
  openSample(): void
  /** Saves this service as a named template, asking first if that name is taken. The open service and its file stay as they are. */
  saveTemplate(name: string): ActionResult
  /** Gives a template another name. A name another template has is refused. */
  renameTemplate(from: string, to: string): ActionResult
  /** Deletes a template, after asking. */
  deleteTemplate(name: string): void
  /** A new unsaved service from a template, asking first if this one has unsaved changes. */
  createFromTemplate(name: string): void
  /** The operator's answer to the open question. */
  answer(askId: number, answer: string): void
  /** True when the app may quit now; otherwise it asks (live, or unsaved work) and quits on Quit, or does `leave` (an update's restart). */
  mayQuit(leave?: () => void): boolean
  /** A clean quit: the recovery file goes, unless the operator has not said yet what to do with it. */
  ended(): void
  /** The service's name: its file's name once saved. */
  name(): string
  /** Unsaved changes. */
  dirty(): boolean
  /** The service part of the window title: its name, with a dot for unsaved changes (13.11). */
  title(): string
  stop(): void
}

/** Work in the recovery file: offered at launch after a crash, and again when the file it belongs to is missing or can't be opened. */
interface Autosave { kind: 'restore' | 'autosave'; belongsTo: string | null; extra: Opened['extra'] }
type Pending = { kind: 'quit'; leave: () => void } | { kind: 'discard'; action: Action | ImportPresentation } | { kind: 'replace-template' | 'delete-template'; name: string } | { kind: 'info' } | Autosave

/**
 * `folder` is the app's data folder: the recovery file is `recovery/session.json` there (Q-G). `legacy` is a service an
 * older build left in service.json, offered once as the last session. `quit` really quits, after the operator said so.
 */
export function serviceSession(show: Show, folder: string, legacy: Service | null, quit: () => void): Session {
  const recovery = join(folder, 'recovery', 'session.json')
  const templates = join(folder, 'templates')
  const templatePath = (template: string) => join(templates, `${template}.${EXTENSION}`)
  let timer: ReturnType<typeof setTimeout> | undefined
  let pending: Pending | null = null
  /** The question about the recovery file, until it is answered: the file must outlive it, and another question only delays it. */
  let offer: { pending: Autosave; view: Omit<AskView, 'id'> } | null = null
  let quitting = false
  let warnedRecovery = false
  /** Where the last failed save was going, and for which service. */
  let failed: { path: string; documentId: number } | null = null

  const notice = (text: string) => show.setFile({ notice: { id: (show.state().notice?.id ?? 0) + 1, text } })
  const saveFailed = () => show.setFile({ notice: { id: (show.state().notice?.id ?? 0) + 1, text: SAVE_FAILED, saveFailed: true } })

  const ask = (next: Pending, view: Omit<AskView, 'id'>) => {
    pending = next
    if (next.kind === 'restore' || next.kind === 'autosave') offer = { pending: next, view }
    show.setFile({ ask: { id: (show.state().ask?.id ?? 0) + 1, ...view } })
  }

  const removeRecovery = () => {
    try {
      rmSync(recovery, { force: true })
    } catch (error) {
      warn('recovery-remove', error)
    }
  }

  const setAsideRecovery = () => {
    try {
      renameSync(recovery, recovery + '.bad')
    } catch (error) {
      warn('recovery-set-aside', error)
    }
  }

  const writeRecovery = () => {
    timer = undefined
    const { service, file } = show.state()
    try {
      mkdirSync(join(folder, 'recovery'), { recursive: true })
      writeAtomic(recovery, fileText(service, recovery, { ...file.extra, [BELONGS_TO]: file.path }))
    } catch (error) {
      warn('recovery-write', error)
      // Spec 14.6: an autosave failure shows the save toast once.
      if (!warnedRecovery) saveFailed()
      warnedRecovery = true
    }
  }

  const name = () => {
    const { file, service } = show.state()
    return file.path ? basename(file.path, '.' + EXTENSION) : service.name
  }

  const offerAutosave = (autosave: Autosave, title: string, why: string) =>
    ask({ ...autosave, kind: 'autosave' }, {
      title,
      detail: `${why} Screen Buddy still has the work you had not saved.`.trim(),
      answers: [{ id: 'ok', label: 'OK', tone: 'plain' }, { id: 'autosave', label: 'Open last autosave', tone: 'primary' }],
    })

  /**
   * Runs a create or open; a file that can't be opened is said in a dialog and left as it is (AC 50, 51). `autosave` is
   * unsaved work still in the recovery file: when it belongs to that file, the dialog offers it.
   */
  const run = (action: Action | ImportPresentation, autosave?: Autosave) => {
    const result = show.act(action)
    if (result.ok) return
    if (result.detail === undefined) notice(result.error)
    else if (autosave && action.type === 'open_service' && action.path === autosave.belongsTo) {
      offerAutosave(autosave, result.error, result.detail)
    } else ask({ kind: 'info' }, { title: result.error, detail: result.detail, answers: [{ id: 'ok', label: 'OK', tone: 'primary' }] })
  }

  const request = (action: Extract<Action, { type: 'create_service' | 'open_service' }> | ImportPresentation) => {
    const state = show.state()
    if (state.onAir || !isDirty(state)) return run(action)
    ask({ kind: 'discard', action: action instanceof ImportPresentation ? new ImportPresentation(action.service, true) : { ...action, discard: true } }, {
      title: 'Discard unsaved changes?',
      detail: `Changes to ${name()} are not saved.`,
      answers: [{ id: 'stay', label: 'Cancel', tone: 'plain' }, { id: 'discard', label: 'Discard changes', tone: 'destructive' }],
    })
  }

  const listTemplates = () => {
    if (!existsSync(templates)) return
    try {
      const names = readdirSync(templates).filter(file => file.endsWith('.' + EXTENSION)).map(file => basename(file, '.' + EXTENSION))
      show.setFile({ templates: names.toSorted((a, b) => a.localeCompare(b)) })
    } catch (error) {
      warn('templates-list', error)
    }
  }

  /** The template that has this name now, one copied in since launch included. */
  const takenBy = (template: string) => {
    listTemplates()
    return show.state().templates.find(t => fileKey(t) === fileKey(template))
  }

  const removeTemplate = (template: string) => {
    try {
      rmSync(templatePath(template))
      notice(`Deleted template ${template}.`)
    } catch (error) {
      warn('template-delete', error)
      notice(DELETE_FAILED)
    }
    listTemplates()
  }

  const writeTemplate = (template: string): ActionResult => {
    const { service, file } = show.state()
    const path = templatePath(template)
    try {
      mkdirSync(templates, { recursive: true })
      writeAtomic(path, fileText({ ...service, name: template }, path, file.extra))
    } catch (error) {
      warn('template-save', error)
      return { ok: false, error: TEMPLATE_FAILED }
    }
    listTemplates()
    notice(`Saved template ${template}.`)
    return { ok: true }
  }

  const openLast = (autosave?: Autosave) => {
    const last = show.state().recent[0]
    if (last && existsSync(last)) run({ type: 'open_service', path: last }, autosave)
    const missing = autosave?.belongsTo
    if (missing && !existsSync(missing)) {
      offerAutosave(autosave, `${basename(missing, '.' + EXTENSION)} was not found.`,
        `It is not at ${missing}. If it is on another drive, connect that drive and open it again.`)
    }
  }

  const restore = ({ belongsTo, extra }: Autosave) => {
    const { recent } = show.state()
    const result = show.act({ type: 'open_service', path: recovery, discard: true })
    if (!result.ok) {
      // On air, for one. The work is not on screen, so its file is kept.
      setAsideRecovery()
      notice(result.error)
      return
    }
    // The restored work is unsaved: it belongs to its own file (or none), not to the recovery file.
    show.setFile({ file: { path: belongsTo, saved: '', extra }, recent })
  }

  const save = (path = show.state().file.path ?? undefined): boolean => {
    if (!path) return false
    const target = path.endsWith('.' + EXTENSION) ? path : `${path}.${EXTENSION}`
    const { service, file, recent } = show.state()
    const text = fileText(service, target, file.extra)
    try {
      writeAtomic(target, text)
    } catch (error) {
      warn('service-save', error)
      failed = { path: target, documentId: show.state().documentId }
      saveFailed()
      return false
    }
    failed = null
    show.setFile({ file: { path: target, saved: text, extra: file.extra }, recent: [target, ...recent.filter((p) => p !== target)].slice(0, 10) })
    return true
  }

  /** After every change: unsaved work reaches the recovery file within 2 s; with nothing unsaved there is none. */
  const changed = () => {
    if (offer) return // the recovery file waits for the operator's answer
    if (!isDirty(show.state())) {
      clearTimeout(timer)
      timer = undefined
      removeRecovery()
      return
    }
    timer ??= setTimeout(writeRecovery, RECOVERY_DELAY_MS)
  }
  // Listed before watching for changes: a change before `start` would remove a crash's recovery file.
  listTemplates()
  const unsubscribe = show.onChange(changed)

  return {
    start() {
      if (legacy && !existsSync(recovery)) {
        try {
          mkdirSync(join(folder, 'recovery'), { recursive: true })
          writeAtomic(recovery, fileText(legacy, recovery, { [BELONGS_TO]: null }))
        } catch (error) {
          warn('recovery-write', error)
        }
      }
      if (!existsSync(recovery)) return openLast()
      const found = readServiceFile(recovery)
      if ('code' in found) {
        setAsideRecovery()
        return openLast()
      }
      const { [BELONGS_TO]: belongsTo, ...extra } = found.extra
      ask({ kind: 'restore', belongsTo: typeof belongsTo === 'string' ? belongsTo : null, extra }, {
        title: 'Restore last session?',
        detail: 'Screen Buddy did not quit normally. Restore brings back the work you had not saved.',
        answers: [{ id: 'discard', label: "Don't restore", tone: 'plain' }, { id: 'restore', label: 'Restore', tone: 'primary' }],
      })
    },
    save,
    retrySave() {
      // Another service opened since must never be written over that file.
      const path = failed?.documentId === show.state().documentId ? failed.path : show.state().file.path
      if (path) save(path)
      return Boolean(path)
    },
    hasFile: () => show.state().file.path !== null,
    importPortable: service => request(new ImportPresentation(service)),
    open: (path) => request({ type: 'open_service', path }),
    create: () => request({ type: 'create_service', name: 'Untitled service' }),
    openSample: () => request({ type: 'create_service', name: SAMPLE_NAME, sample: true }),
    saveTemplate(input) {
      const template = input.trim()
      const error = templateNameError(template)
      if (error) return { ok: false, error }
      const taken = takenBy(template)
      if (taken === undefined) return writeTemplate(template)
      ask({ kind: 'replace-template', name: taken }, {
        title: `Replace the template ${taken}?`,
        detail: 'The saved template changes to match this service. Services already made from it stay as they are.',
        answers: [{ id: 'stay', label: 'Cancel', tone: 'plain' }, { id: 'replace', label: 'Replace', tone: 'destructive' }],
      })
      return { ok: true }
    },
    renameTemplate(from, input) {
      const to = input.trim()
      const error = templateNameError(to)
      if (error) return { ok: false, error }
      const taken = takenBy(to)
      // Only a listed name becomes a path.
      if (!show.state().templates.includes(from)) return { ok: false, error: TEMPLATE_GONE }
      // Another case or accent of its own name is still its own.
      if (taken !== undefined && taken !== from) return { ok: false, error: `There is already a template named ${taken}.` }
      try {
        renameSync(templatePath(from), templatePath(to))
      } catch (failure) {
        warn('template-rename', failure)
        return { ok: false, error: RENAME_FAILED }
      } finally {
        listTemplates()
      }
      return { ok: true }
    },
    deleteTemplate(template) {
      if (!show.state().templates.includes(template)) return notice(TEMPLATE_GONE)
      ask({ kind: 'delete-template', name: template }, {
        title: `Delete the template ${template}?`,
        detail: "You can't undo this. Services already made from it stay as they are.",
        answers: [{ id: 'stay', label: 'Cancel', tone: 'plain' }, { id: 'delete', label: 'Delete', tone: 'destructive' }],
      })
    },
    createFromTemplate(template) {
      // Only a listed name becomes a path.
      if (show.state().templates.includes(template)) request({ type: 'open_service', path: templatePath(template), template: true })
      else notice(TEMPLATE_GONE)
    },
    answer(askId, answer) {
      const asked = pending
      if (!asked || show.state().ask?.id !== askId) return
      show.setFile({ ask: null })
      if (asked.kind === 'restore') {
        if (answer === 'restore') restore(asked)
        // The work waits in its file until the saved service is open: that one may be damaged or missing.
        else openLast(asked)
        if (pending !== asked) {
          if (pending?.kind === 'autosave') return
          offer = null
          removeRecovery()
          return
        }
        pending = null
        offer = null
        if (answer !== 'restore') removeRecovery()
        changed()
        return
      }
      if (asked.kind === 'autosave') {
        if (answer === 'autosave') restore(asked)
        else setAsideRecovery()
        pending = null
        offer = null
        changed()
        return
      }
      pending = null
      if (asked.kind === 'quit' && answer === 'quit') {
        quitting = true
        // 13.4: every screen goes black before the app quits.
        if (show.state().onAir) show.act({ type: 'end_show' })
        asked.leave()
        return
      }
      if (asked.kind === 'discard' && answer === 'discard') run(asked.action)
      else if (asked.kind === 'replace-template' && answer === 'replace') {
        const result = writeTemplate(asked.name)
        if (!result.ok) notice(result.error)
      } else if (asked.kind === 'delete-template' && answer === 'delete') removeTemplate(asked.name)
      if (offer && !show.state().ask) ask(offer.pending, offer.view)
    },
    mayQuit(leave = quit) {
      if (quitting) return true
      const state = show.state()
      const answers: AskView['answers'] = [{ id: 'stay', label: 'Stay', tone: 'plain' }, { id: 'quit', label: 'Quit', tone: 'destructive' }]
      if (state.onAir) ask({ kind: 'quit', leave }, { title: "You're live. Quit and black out every screen?", detail: '', answers })
      else if (isDirty(state)) ask({ kind: 'quit', leave }, { title: 'Quit without saving?', detail: `Changes to ${name()} are not saved.`, answers })
      else return true
      return false
    },
    ended() {
      clearTimeout(timer)
      if (!offer) removeRecovery()
    },
    name,
    dirty: () => isDirty(show.state()),
    title: () => name() + (isDirty(show.state()) ? ' •' : ''),
    stop() {
      clearTimeout(timer)
      unsubscribe()
    },
  }
}
