// The seam between a door (control window, MCP, a paired device) and the show (ADR-012): may this caller ask for this at
// all? The show's own checks and sentences follow, unchanged. HTTP, revisions and tokens stay with the door.
import { specOf, type Door, type Scope } from '../shared/catalog'
import type { ErrorCode } from '../shared/control-api'
import type { Show } from './outputs'
import { knowsAction } from './show'

export interface Caller {
  door: Door
  /** What the caller may do now. A paired device's are looked up for each request. */
  scopes: readonly Scope[]
  clientId?: string
}

export type Dispatched =
  | { ok: true }
  | { ok: false; code: Extract<ErrorCode, 'action_not_allowed' | 'missing_scope' | 'unknown_action' | 'refused'>; error: string; detail?: string }

const typeOf = (input: unknown): string =>
  typeof input === 'object' && input !== null && 'type' in input && typeof input.type === 'string' ? input.type : ''

export function dispatch(show: Pick<Show, 'act'>, caller: Caller, input: unknown): Dispatched {
  const type = typeOf(input)
  const { doors, scope } = specOf(type)
  if (!doors.includes(caller.door)) return { ok: false, code: 'action_not_allowed', error: 'That can’t be done from here.' }
  if (!caller.scopes.includes(scope)) return { ok: false, code: 'missing_scope', error: 'This device is not allowed to do that. Change its access on the Mac.' }
  // What an MCP client writes stays unverified until the operator reviews it (ADR-007). A paired device is a person.
  const result = show.act(input, caller.door === 'mcp' ? 'assistant' : 'operator')
  return result.ok ? { ok: true } : { ...result, code: knowsAction(type) ? 'refused' : 'unknown_action' }
}
