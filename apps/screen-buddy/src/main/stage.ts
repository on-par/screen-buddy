// Stage screens (issue 17): what each one shows for the live cue, and the private message. Nothing here reaches a Full screen.
import type { Action, Screen, Snapshot } from '../shared/model'
import { STAGE_PRESETS } from '../shared/stage'
import { cuesOf, type Cue } from './cues'
import type { ShowState } from './show'
import { forScreen } from './snapshot'

/** A private message on one Stage screen, or on all of them (`screenId` null), until it is dismissed or `until` passes. */
export interface StageMessage {
  text: string
  screenId: string | null
  until: number | null
}

export const fieldsOf = (screen: Pick<Screen, 'stage'>) => screen.stage ?? STAGE_PRESETS.worship

/** The title of the first item with slides after the live one (or after the selected one, before the first cue). */
function nextItemTitle({ service, selectedItemId }: ShowState): string | undefined {
  const at = service.items.findIndex((item) => item.id === (service.live.itemId ?? selectedItemId))
  return service.items.slice(at + 1).find((item) => cuesOf(item).length > 0)?.title
}

/** The picture for one screen: `full` as it is on a Full screen, or the parts this Stage screen is set to show. */
export function screenSnapshot(state: ShowState, full: Snapshot, next: Cue | null, screen: Screen): Snapshot {
  const snapshot = forScreen(full, next, screen.layout)
  if (!snapshot.stage) return snapshot
  const fields = fieldsOf(screen)
  const live = state.service.items.find((item) => item.id === state.service.live.itemId)
  const notes = fields.notes && live?.kind === 'text' ? live.notes : undefined
  const nextItem = fields.nextItem ? nextItemTitle(state) : undefined
  const message = state.stageMessage
  const forThis = message && (message.screenId === null || message.screenId === screen.id)
  return {
    ...snapshot,
    layers: snapshot.layers.filter((l) => fields.countdown || l.kind !== 'overlay' || l.overlay.type !== 'countdown'),
    stage: {
      ...snapshot.stage,
      next: fields.next ? snapshot.stage.next : null,
      clock: fields.clock,
      ...(notes?.length && { notes }),
      ...(nextItem && { nextItem }),
      ...(forThis && { message: message.text }),
    },
  }
}

/** The message `set_stage_message` asks for, or why it can't be sent. */
export function stageMessageFor(
  action: Extract<Action, { type: 'set_stage_message' }>, screens: Screen[], now: number,
): StageMessage | string {
  const text = action.text.replace(/\s+/g, ' ').trim()
  if (!text) return 'Type a message.'
  const stages = screens.filter((s) => s.layout === 'stage')
  if (!stages.length) return 'Add a Stage screen first.'
  if (action.screenId !== null && !stages.some((s) => s.id === action.screenId)) return 'Choose a Stage screen.'
  return { text, screenId: action.screenId, until: action.seconds ? now + action.seconds * 1000 : null }
}

/** Takes the message down when no Stage screen is left to show it, so it can't come back by itself later. */
export function keepStageMessage(state: ShowState): ShowState {
  const { stageMessage, screens } = state
  if (!stageMessage) return state
  const shown = screens.some((s) => s.layout === 'stage' && (stageMessage.screenId === null || stageMessage.screenId === s.id))
  return shown ? state : { ...state, stageMessage: null }
}
