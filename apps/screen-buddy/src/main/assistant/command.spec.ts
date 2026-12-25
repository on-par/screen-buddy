import { describe, expect, it } from 'vitest'
import { parseCommand } from './command'

const GOOD = [
  { type: 'send', text: 'hello' }, { type: 'stop' }, { type: 'retry' }, { type: 'cancel_retry' }, { type: 'new_chat' },
  { type: 'answer', cardId: 'card-1', allow: true }, { type: 'apply', proposalId: 'proposal-1' }, { type: 'discard', proposalId: 'proposal-1' }, { type: 'undo', id: 'a1' },
  { type: 'connect', provider: 'grok', key: 'k' }, { type: 'disconnect', provider: 'claude' },
  { type: 'model', provider: 'chatgpt', model: null }, { type: 'model', provider: 'chatgpt', model: 'small' }, { type: 'let_step', on: false },
]

describe('the commands the panel may send', () => {
  it.each(GOOD)('takes $type as it is, and refuses it with a field it does not have', (command) => {
    expect(parseCommand(command)).toEqual(command)
    expect(parseCommand({ ...command, extra: 1 })).toBeNull()
  })

  it.each([
    { type: 'quit' }, { type: '' }, null, 'stop', { type: 'answer', cardId: 'card-1', allow: 'yes' }, { type: 'connect', provider: 'other', key: 'k' },
    { type: 'connect', provider: 'claude', key: '' }, { type: 'connect', provider: 'claude', key: 'k'.repeat(1001) },
    { type: 'send', text: 'x'.repeat(20_001) }, { type: 'model', provider: 'claude', model: 'm'.repeat(201) }, { type: 'undo', id: 'a'.repeat(101) },
  ])('refuses %j', (command) => {
    expect(parseCommand(command)).toBeNull()
  })
})
