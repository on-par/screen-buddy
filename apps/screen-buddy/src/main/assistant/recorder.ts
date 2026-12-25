// Runs show actions and writes them in the Activity log, with Undo while an edit is still the show's latest (spec 11.6).
import type { CommandResult } from '../../shared/assistant'
import type { ActionResult } from '../../shared/model'
import type { Show } from '../outputs'
import type { ShowState } from '../show'
import type { Author } from '../unverified'
import type { ActivityLog, Entry } from './activity'
import { entryFor } from './catalog'
import { isRecord } from './records'

type Edit = ShowState['undo'][number]
type Actor = Entry['actor']

export const YOU: Actor = { kind: 'operator', name: 'You' }
export const ASSISTANT: Actor = { kind: 'assistant', name: 'Assistant' }

/** The show's reason as a short code (spec 10.7). */
export function codeOf(error: string): string {
  if (/^no such |not found/i.test(error)) return 'not_found'
  if (/on screen/i.test(error)) return 'in_use'
  if (/^end the show/i.test(error)) return 'show_live_blocked'
  if (/not connected|^add a screen first|can't find|unavailable/i.test(error)) return 'unavailable'
  return 'invalid'
}

/** A plain summary of an action that came in by another door. */
function summaryOf(type: string, action: Record<string, unknown>, state: ShowState): string {
  const entry = entryFor(type)
  const { type: _, ...input } = action
  if ('risk' in entry && entry.risk !== 'read' && entry.input.safeParse(input).success) {
    const plan = entry.plan(input, state)
    if ('text' in plan) return plan.text
  }
  const words = type.replaceAll('_', ' ')
  return words.charAt(0).toUpperCase() + words.slice(1)
}

export type Recorder = ReturnType<typeof recorder>

export function recorder(show: Show, log: ActivityLog) {
  /** The edit each row made. It can be undone while that edit is on top of the undo stack. */
  const edits = new Map<string, Edit>()
  /** The rows of the edits a row applied together: they are undone with it. */
  const parts = new Map<string, string[]>()

  /** Runs `action` as `by` and remembers its edit under the row `log` answers. */
  function perform(action: unknown, row: (result: ActionResult) => string, by: Author, together: string[] = []): ActionResult {
    const { undo: before, macros } = show.state()
    const result = show.act(action, by)
    const edit = show.state().undo.at(-1)
    const id = row(result)
    // An undo leaves an older edit on top: that one is not this row's. A macro makes an edit for each step, so no
    // single Undo takes all of it back.
    const ranMacro = show.state().macros.log[0]?.id !== macros.log[0]?.id
    if (result.ok && edit && !before.includes(edit) && !ranMacro) {
      edits.set(id, edit)
      parts.set(id, together)
    }
    return result
  }

  const canUndo = (id: string): boolean => {
    const edit = edits.get(id)
    return edit !== undefined && show.state().undo.at(-1) === edit
  }

  return {
    perform,
    canUndo,
    undo(id: string): CommandResult {
      if (!canUndo(id)) return { ok: false, error: 'That can\'t be undone any more.' }
      const result = show.act({ type: 'undo' })
      if (!result.ok) return { ok: false, error: result.error }
      edits.delete(id)
      for (const row of [id, ...parts.get(id) ?? []]) log.settle(row, 'undone')
      return { ok: true }
    },
    /** The same show for another door, with its actions logged: all of them, or only the types in `only`. */
    door(actor: Actor, only?: ReadonlySet<string>): Show {
      return {
        ...show,
        act(action, by = 'operator') {
          const type = isRecord(action) ? action['type'] : null
          if (!isRecord(action) || typeof type !== 'string' || (only && !only.has(type))) return show.act(action, by)
          const summary = summaryOf(type, action, show.state())
          return perform(action, (result) => log.add({
            actor, action: type, summary, inputs: { ...action, type: undefined },
            ...(result.ok ? { result: 'done' } : { result: 'failed', errorCode: codeOf(result.error), detail: result.error }),
          }), by)
        },
      }
    },
  }
}
