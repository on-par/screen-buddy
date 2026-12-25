// Which doors each show action may come in by, and what a caller needs for it (ADR-012). `dispatch` (src/main/dispatch.ts)
// enforces it. The assistant's own catalog and the MCP tool list still choose what they offer; this can only refuse.
import type { Capabilities, Capability, TokenScope, UpdateSlideTextAction } from './control-api'
import type { Action } from './model'

/** The control window, an MCP client, or a paired device. */
export type Door = 'ipc' | 'mcp' | 'lan'
export type Scope = TokenScope

export interface ActionSpec {
  scope: Scope
  doors: readonly Door[]
  /** What a device looks at to know whether to offer it. Null when no device may use it. */
  capability: Capability | null
  /**
   * What must not have changed since the device's `baseRevision`. `live`: it acts on whatever is live now. `service`: it
   * names something in the service. `none`: it means the same whenever it arrives.
   */
  guard: 'none' | 'live' | 'service'
}

type Listed = Action['type'] | UpdateSlideTextAction['type']

const ALL = ['ipc', 'mcp', 'lan'] as const
/** Main has no MCP tool for these. */
const NOT_MCP = ['ipc', 'lan'] as const
/** Starting and ending the show stays at the Mac. */
const MAC_ONLY: ActionSpec = { scope: 'live', doors: ['ipc'], capability: null, guard: 'none' }
/** Starting and stopping the livestream is not for devices either. An MCP client still can. */
const NOT_LAN: ActionSpec = { scope: 'live', doors: ['ipc', 'mcp'], capability: null, guard: 'none' }
const live = (capability: Capability, guard: ActionSpec['guard'], doors: readonly Door[] = ALL): ActionSpec => ({ scope: 'live', doors, capability, guard })

/** The actions a paired device can use, and the three that run the show but never come from one. The rest: `specOf`. */
export const CATALOG = {
  go_live: MAC_ONLY,
  end_show: MAC_ONLY,
  next: live('cues', 'live'),
  prev: live('cues', 'live'),
  go_to_cue: live('cues', 'service'),
  clear_layer: live('layers', 'none'),
  restore_layer: live('layers', 'none'),
  clear_all: live('layers', 'none'),
  set_hold: live('hold', 'none', NOT_MCP),
  set_layer_content: live('graphics', 'service'),
  set_countdown_paused: live('countdownPause', 'none'),
  play_video: live('video', 'live'),
  pause_video: live('video', 'live'),
  restart_video: live('video', 'live'),
  seek_video: live('video', 'live'),
  // Silence is never refused as late.
  fade_out_music: live('music', 'none'),
  keep_music: live('music', 'none'),
  stop_music: live('music', 'none'),
  set_stage_message: live('stageMessage', 'none'),
  clear_stage_message: live('stageMessage', 'none'),
  set_stream_running: NOT_LAN,
  run_macro: live('macros', 'service'),
  stop_macro: live('macros', 'none'),
  // Reserved: `show.ts` does not know it yet. Its own `stateRevision` guards it, so an edit elsewhere never blocks it.
  update_slide_text: { scope: 'edit', doors: ['lan'], capability: 'slideText', guard: 'none' },
} as const satisfies Partial<Record<Listed, ActionSpec>>

const SPECS = new Map<string, ActionSpec>(Object.entries(CATALOG))
/** An action nobody listed is an edit that never comes from the LAN, so a new one is safe by default. */
const UNLISTED: ActionSpec = { scope: 'edit', doors: ['ipc', 'mcp'], capability: null, guard: 'none' }

export const specOf = (type: string): ActionSpec => SPECS.get(type) ?? UNLISTED

export const lanActionsWithScope = (scope: Scope): string[] =>
  [...SPECS].flatMap(([type, spec]) => (spec.scope === scope && spec.doors.includes('lan') ? [type] : []))

/** What this version can do: a capability is on once devices have actions for it and the show knows them all. */
export function computeCapabilities(knowsAction: (type: string) => boolean): Capabilities {
  const has = (capability: Capability) => {
    const needed = [...SPECS].filter(([, spec]) => spec.capability === capability)
    return needed.length > 0 && needed.every(([type]) => knowsAction(type))
  }
  return {
    cues: has('cues'),
    layers: has('layers'),
    hold: has('hold'),
    graphics: has('graphics'),
    countdownPause: has('countdownPause'),
    video: has('video'),
    music: has('music'),
    stageMessage: has('stageMessage'),
    stream: has('stream'),
    macros: has('macros'),
    slideText: has('slideText'),
  }
}
