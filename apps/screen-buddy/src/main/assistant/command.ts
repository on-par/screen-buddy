// The schema edge of the panel's door: a command is checked here before the assistant acts on it.
import { z } from 'zod'
import { PROVIDER_IDS, type AssistantCommand } from '../../shared/assistant'

const provider = z.enum(PROVIDER_IDS)
const id = z.string().max(100)
const COMMAND = z.discriminatedUnion('type', [
  z.strictObject({ type: z.literal('send'), text: z.string().max(20_000) }),
  z.strictObject({ type: z.literal('stop') }),
  z.strictObject({ type: z.literal('retry') }),
  z.strictObject({ type: z.literal('cancel_retry') }),
  z.strictObject({ type: z.literal('new_chat') }),
  z.strictObject({ type: z.literal('answer'), cardId: id, allow: z.boolean() }),
  z.strictObject({ type: z.literal('apply'), proposalId: id }),
  z.strictObject({ type: z.literal('discard'), proposalId: id }),
  z.strictObject({ type: z.literal('undo'), id }),
  z.strictObject({ type: z.literal('connect'), provider, key: z.string().min(1).max(1000) }),
  z.strictObject({ type: z.literal('disconnect'), provider }),
  z.strictObject({ type: z.literal('model'), provider, model: z.string().max(200).nullable() }),
  z.strictObject({ type: z.literal('let_step'), on: z.boolean() }),
])

export function parseCommand(input: unknown): AssistantCommand | null {
  const parsed = COMMAND.safeParse(input)
  return parsed.success ? parsed.data : null
}
