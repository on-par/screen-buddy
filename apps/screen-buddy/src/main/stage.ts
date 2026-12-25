// Stage screens (issue 17): what each one shows for the live cue, and the private message. Nothing here reaches a Full screen.
import type { Action, Screen, Snapshot } from '../shared/model'
import { STAGE_PRESETS } from '../shared/stage'
import { cuesOf, type Cue } from './cues'
import type { ShowState } from './show'
import { forScreen } from './snapshot'
import { streamOf, streamSnapshot } from './stream'

/** A private message on one Stage screen, or on all of them (`screenId` null), until it is dismissed or `until` passes. */
export interface StageMessage {
  text: string
  screenId: string | null
  until: number | null
}

export const fieldsOf = (screen: Pick<Screen, 'stage'>) => screen.stage ?? STAGE_PRESETS.worship

/** The title of the first item with slides after the live one. With nothing live, the item `next` starts. */
function nextItemTitle({ service }: ShowState, next: Cue | null): string | undefined {
  const at = service.items.findIndex((item) => item.id === service.live.itemId)
  if (at === -1) return service.items.find((item) => item.id === next?.itemId)?.title
  return service.items.slice(at + 1).find((item) => cuesOf(item).length > 0)?.title
}

/** The picture for one screen: `full` as it is on a Full screen, the livestream's version of it, or the parts this Stage screen is set to show. */
export function screenSnapshot(state: ShowState, full: Snapshot, next: Cue | null, screen: Screen): Snapshot {
  if (screen.layout === 'stream') return streamSnapshot(full, streamOf(screen))
  const snapshot = forScreen(full, next, screen.layout)
  if (!snapshot.stage) return snapshot
  const fields = fieldsOf(screen)
  const live = state.service.items.find((item) => item.id === state.service.live.itemId)
  const notes = fields.notes && live?.kind === 'text' ? live.notes : undefined
  const nextItem = fields.nextItem ? nextItemTitle(state, next) : undefined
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

/** The message, unless no screen in `screens` can show it any more: the ones it was for are gone or are now Full. */
export const messageOn = (screens: Screen[], message: StageMessage | null): StageMessage | null =>
  message && screens.some((s) => s.layout === 'stage' && (message.screenId === null || s.id === message.screenId)) ? message : null
