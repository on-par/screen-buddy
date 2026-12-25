import { describe, expect, it } from 'vitest'
import { TOKEN_SCOPES } from '../shared/control-api'
import { amazingGraceService } from './amazing-grace.fixture'
import { dispatch, type Caller } from './dispatch'
import { FakeDisplays } from './fake-displays'
import { runShow } from './outputs'

const bounds = { x: 0, y: 0, width: 1512, height: 982 }

function setUp() {
  const control = { getBounds: () => bounds, setBounds: () => undefined }
  const windows = { open: () => ({ show: () => undefined, close: () => undefined }) }
  return runShow(new FakeDisplays([{ id: '1', label: 'Built-in', bounds }]), windows, control, amazingGraceService(), () => 1000)
}
const operator: Caller = { door: 'ipc', scopes: TOKEN_SCOPES }
const mcp: Caller = { door: 'mcp', scopes: TOKEN_SCOPES }
const ipad: Caller = { door: 'lan', scopes: ['read', 'live'], clientId: 'ipad' }
const editor: Caller = { ...ipad, scopes: TOKEN_SCOPES }
const LYRICS = { type: 'add_song_from_lyrics', title: 'New song', lyrics: 'One line' }
const slideEdit = { type: 'update_slide_text', itemId: 'amazing-grace', slideId: 'amazing-grace-s1-1', lines: ['Changed'], stateRevision: 'x' }
/** Adds a song as `caller`, and says which of its slides are marked unverified. */
const marks = (caller: Caller) => {
  const show = setUp()
  expect(dispatch(show, caller, LYRICS)).toEqual({ ok: true })
  return show.view().items.find((item) => item.title === 'New song')?.cues.map((cue) => cue.unverified)
}

describe('dispatch', () => {
  it.each([operator, mcp, ipad])('takes a cue for a caller at the $door door', (caller) => {
    const show = setUp()
    expect(dispatch(show, caller, { type: 'go_to_cue', itemId: 'amazing-grace', cueIndex: 2 })).toEqual({ ok: true })
    expect(show.view().live).toEqual({ itemId: 'amazing-grace', cueIndex: 2 })
  })

  it('does the same for every door, down to the words of a refusal', () => {
    const actions = [
      { type: 'next' }, { type: 'next' }, { type: 'prev' }, { type: 'go_to_cue', itemId: 'amazing-grace', cueIndex: 3 },
      { type: 'go_to_cue', itemId: 'gone', cueIndex: 0 }, { type: 'clear_layer', layer: 'slide' }, { type: 'restore_layer', layer: 'slide' },
      { type: 'set_layer_content', layer: 'lowerThird', content: { title: 'Sam', subtitle: '' } },
      { type: 'set_stage_message', text: 'Hi', screenId: null }, { type: 'set_countdown_paused', paused: true }, { type: 'clear_all' }, { type: 'stop_macro' },
    ]
    const run = (caller: Caller) => {
      const show = setUp()
      return { results: actions.map((action) => dispatch(show, caller, action)), state: show.state() }
    }
    const expected = run(operator)
    expect(expected.results.map((result) => result.ok)).toContain(false)
    expect(expected.state.service.live).toEqual({ itemId: 'amazing-grace', cueIndex: 3 })
    for (const caller of [mcp, ipad]) expect(run(caller), caller.door).toEqual(expected)
  })

  it('stops the livestream for the operator and an MCP client, never for a device', () => {
    const show = setUp()
    show.act({ type: 'add_screen', name: 'Stream', layout: 'stream', target: { type: 'window' } })
    const [screen] = show.view().screens
    const stop = { type: 'set_stream_running', screenId: screen?.id, running: false }
    expect(dispatch(show, editor, stop)).toMatchObject({ code: 'action_not_allowed' })
    expect(show.view().screens[0]?.status).toBe('ready')
    for (const caller of [operator, mcp]) {
      expect(dispatch(show, caller, stop)).toEqual({ ok: true })
      expect(show.view().screens[0]?.status).toBe('stopped')
      expect(dispatch(show, caller, { ...stop, running: true })).toEqual({ ok: true })
    }
  })

  it.each([operator, mcp, ipad])('takes a cue at the $door door only while the slide it names is still there', (caller) => {
    const show = setUp()
    const cue = show.view().items.find((item) => item.id === 'amazing-grace')?.cues[2]
    const go = { type: 'go_to_cue', itemId: 'amazing-grace', cueIndex: 2 }
    expect(dispatch(show, caller, { ...go, slideId: 'amazing-grace-s1-1' })).toEqual({ ok: false, code: 'refused', error: 'That slide has moved. Choose it again.' })
    expect(dispatch(show, caller, { ...go, slideId: 7 })).toMatchObject({ code: 'refused' })
    expect(show.view().live).toBeNull()
    expect(dispatch(show, caller, { ...go, slideId: cue?.slideId })).toEqual({ ok: true })
    expect(show.view().live).toEqual({ itemId: 'amazing-grace', cueIndex: 2 })
  })

  it('covers the audience screens with Black for the operator and a device alike, and lets go', () => {
    for (const caller of [operator, ipad]) {
      const show = setUp()
      show.act({ type: 'add_screen', name: 'Main', target: { type: 'window' } })
      expect(dispatch(show, caller, { type: 'set_hold', hold: 'black' })).toEqual({ ok: true })
      expect(show.view().screens[0]?.label).toBe('Black')
      expect(dispatch(show, caller, { type: 'set_hold', hold: 'logo' })).toEqual({ ok: false, code: 'refused', error: 'Choose a logo in Settings first.' })
      expect(dispatch(show, caller, { type: 'set_hold', hold: null })).toEqual({ ok: true })
      expect(show.view().hold).toBeNull()
    }
  })

  it('refuses a paired device everything that is not for devices, whatever its scopes', () => {
    const show = setUp()
    const before = show.state().service
    for (const action of [
      { type: 'go_live' }, { type: 'end_show' }, { type: 'delete_item', itemId: 'amazing-grace' }, { type: 'create_service', name: 'x', discard: true }, { type: 'undo' },
      { type: 'update_slide', itemId: 'amazing-grace', slideId: 'amazing-grace-s1-1', lines: ['x'] },
      { type: 'apply_edits', from: null, actions: [] }, { type: 'made_up' }, { type: 4 }, {}, null, 'next',
    ]) {
      expect(dispatch(show, editor, action), JSON.stringify(action)).toEqual({ ok: false, code: 'action_not_allowed', error: 'That can’t be done from here.' })
    }
    expect(show.state().service).toBe(before)
  })

  it('ends the show for the operator, never for a device or an MCP client', () => {
    const show = setUp()
    show.act({ type: 'add_screen', name: 'Main', target: { type: 'window' } })
    expect(dispatch(show, operator, { type: 'go_live' })).toEqual({ ok: true })
    for (const caller of [editor, mcp]) expect(dispatch(show, caller, { type: 'end_show' })).toMatchObject({ code: 'action_not_allowed' })
    expect(show.view().onAir).toBe(true)
    expect(dispatch(show, operator, { type: 'end_show' })).toEqual({ ok: true })
    expect(show.view().onAir).toBe(false)
  })

  it('checks the scopes a device has now', () => {
    const show = setUp()
    expect(dispatch(show, { ...ipad, scopes: ['read'] }, { type: 'next' })).toMatchObject({ ok: false, code: 'missing_scope' })
    expect(show.view().live).toBeNull()
    expect(dispatch(show, ipad, slideEdit)).toMatchObject({ ok: false, code: 'missing_scope' })
  })

  it('says a reserved slide edit does not exist yet, and changes nothing', () => {
    const show = setUp()
    const before = show.state().service
    expect(dispatch(show, editor, slideEdit)).toEqual({ ok: false, code: 'unknown_action', error: 'Unknown action.' })
    expect(dispatch(show, operator, slideEdit)).toMatchObject({ code: 'action_not_allowed' })
    expect(show.state().service).toBe(before)
  })

  it('passes on the show’s own reason, word for word', () => {
    const show = setUp()
    expect(dispatch(show, operator, { type: 'go_live' })).toEqual({ ok: false, code: 'refused', error: 'Add a screen first' })
    expect(dispatch(show, ipad, { type: 'prev' })).toEqual({ ok: false, code: 'refused', error: 'Start of service' })
    expect(dispatch(show, ipad, { type: 'go_to_cue' })).toEqual({ ok: false, code: 'refused', error: 'Unknown action.' })
    expect(dispatch(show, operator, { type: 'made_up' })).toEqual({ ok: false, code: 'unknown_action', error: 'Unknown action.' })
    // The detail stays with the reason, for the control window's dialog.
    expect(dispatch(show, operator, { type: 'open_service', path: '/missing.screenbuddy' })).toEqual({
      ...show.act({ type: 'open_service', path: '/missing.screenbuddy' }), code: 'refused',
    })
  })

  it('leaves an MCP client’s lyrics unverified, and the operator’s not', () => {
    expect(marks(mcp)).toEqual([true])
    expect(marks(operator)).toEqual([undefined])
  })
})
