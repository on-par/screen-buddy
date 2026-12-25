// Macros (issue 20): several built-in actions run in order by one press, one key or one event. Pure shapes and checks;
// src/main/macros.ts runs them. There is no step to start or end the show: that stays with the operator.
import type { KeyPress } from './keys'
import { isHideAfter, type Action, type LayerKind, type LowerThird, type Snapshot } from './model'
import type { StagePreset } from './stage'

/** Steps name what they act on by item id, or by screen name, so moving or editing things never re-aims them. */
export type MacroStep =
  | { do: 'show_item'; itemId: string }
  /** Selects it, so its slides are open for the operator to click. The screens, and what Next goes to, stay with the live slide. */
  | { do: 'select_item'; itemId: string }
  | { do: 'next' }
  | { do: 'start_timer'; itemId: string }
  | { do: 'fade_music' }
  | { do: 'stop_music' }
  /** `screen` null: every Stage screen. */
  | { do: 'stage_view'; view: StagePreset; screen: string | null }
  | { do: 'lower_third'; content: LowerThird }
  | { do: 'clear'; layer: LayerKind | 'all' }
  | { do: 'restore'; layer: LayerKind }
  | { do: 'wait'; seconds: number }

export interface MacroTrigger {
  on: 'item_shown' | 'media_ended' | 'timer_finished'
  itemId: string
}

export interface MacroInput {
  name: string
  /** One of 1 to 9. */
  key?: string
  /** Runs by itself on this event, only while automatic macros are on. */
  trigger?: MacroTrigger
  steps: MacroStep[]
}

/** Macros belong to the service, so a template brings its macros along. */
export interface Macro extends MacroInput {
  id: string
}

export type MacroStatus = 'running' | 'done' | 'failed' | 'stopped' | 'skipped'

/** One line of the run history. It lasts until the app closes or another service opens. */
export interface MacroRecord {
  id: number
  at: number
  name: string
  /** The event or scheduled time that started it, in words; null when a person or MCP did. */
  trigger: string | null
  status: MacroStatus
  /** The steps that ran, in words. */
  ran: string[]
  total: number
  /** Why it failed, stopped or was skipped. */
  detail?: string
}

/** What a macro would do now, worked out without touching the show. */
export interface MacroRehearsal {
  /** `after`: seconds from the start. A step past the first problem has not been tried. */
  steps: { text: string; after: number; problem?: string; note?: string }[]
  ok: boolean
  /** The audience picture at the end. */
  snapshot: Snapshot
}

export const MACRO_KEYS = ['1', '2', '3', '4', '5', '6', '7', '8', '9']
export const MAX_WAIT = 600
export const MAX_STEPS = 50

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null
const isText = (value: unknown): value is string => typeof value === 'string'
const LAYERS: unknown[] = ['background', 'slide', 'lowerThird', 'overlay'] satisfies LayerKind[]
const EVENTS: unknown[] = ['item_shown', 'media_ended', 'timer_finished'] satisfies MacroTrigger['on'][]

function isStep(value: unknown): value is MacroStep {
  if (!isRecord(value)) return false
  switch (value['do']) {
    case 'show_item':
    case 'select_item':
    case 'start_timer': return isText(value['itemId'])
    case 'next':
    case 'fade_music':
    case 'stop_music': return true
    case 'stage_view': return (value['view'] === 'worship' || value['view'] === 'sermon') && (value['screen'] === null || isText(value['screen']))
    case 'lower_third': {
      const content = value['content']
      return isRecord(content) && isText(content['title']) && isText(content['subtitle']) &&
        (content['hideAfter'] === undefined || isHideAfter(content['hideAfter']))
    }
    case 'clear': return value['layer'] === 'all' || LAYERS.includes(value['layer'])
    case 'restore': return LAYERS.includes(value['layer'])
    case 'wait': return typeof value['seconds'] === 'number' && Number.isInteger(value['seconds']) && value['seconds'] >= 1 && value['seconds'] <= MAX_WAIT
    default: return false
  }
}

export const isMacroInput = (value: unknown): value is MacroInput =>
  isRecord(value) && isText(value['name']) &&
  (value['key'] === undefined || (isText(value['key']) && MACRO_KEYS.includes(value['key']))) &&
  (value['trigger'] === undefined || (isRecord(value['trigger']) && EVENTS.includes(value['trigger']['on']) && isText(value['trigger']['itemId']))) &&
  Array.isArray(value['steps']) && value['steps'].length <= MAX_STEPS && value['steps'].every(isStep)

export const isMacro = (value: unknown): value is Macro => isMacroInput(value) && 'id' in value && isText(value.id)

/** Every item the macros name. A new item never takes one of these ids, so a macro can't end up aimed at the wrong thing. */
export const macroItemIds = (macros: MacroInput[] = []): string[] =>
  macros.flatMap(({ trigger, steps }) => [
    ...(trigger ? [trigger.itemId] : []),
    ...steps.flatMap((step) => ('itemId' in step ? [step.itemId] : [])),
  ])

/** The macro on a number key pressed by itself. */
export function macroKey(press: KeyPress, macros: { id: string; key?: string }[]): Action | null {
  if (press.metaKey || press.altKey || press.ctrlKey || press.shiftKey) return null
  const macro = macros.find((m) => m.key === press.key)
  return macro ? { type: 'run_macro', macroId: macro.id } : null
}
