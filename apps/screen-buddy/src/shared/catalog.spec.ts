import { describe, expect, it } from 'vitest'
import { tools } from '../main/mcp-tools'
import { knowsAction } from '../main/show'
import { CATALOG, computeCapabilities, lanActionsWithScope, specOf } from './catalog'
import { CAPABILITIES, TOKEN_SCOPES } from './control-api'

const listed = Object.keys(CATALOG)

describe('the action catalog', () => {
  it('lists only actions the show has, apart from the reserved slide edit', () => {
    expect(listed.filter((type) => !knowsAction(type))).toEqual(['update_slide_text'])
  })

  it('lets a paired device make one edit only: the words of one slide', () => {
    expect(lanActionsWithScope('edit')).toEqual(['update_slide_text'])
    expect(lanActionsWithScope('read')).toEqual([])
  })

  it('gives a device with live control the running of the show, and nothing else', () => {
    expect(lanActionsWithScope('live').toSorted()).toEqual([
      'clear_all', 'clear_layer', 'clear_stage_message', 'end_show', 'fade_out_music', 'go_live', 'go_to_cue', 'keep_music', 'next',
      'pause_video', 'play_video', 'prev', 'restart_video', 'restore_layer', 'run_macro', 'seek_video', 'set_countdown_paused', 'set_hold',
      'set_layer_content', 'set_stage_message', 'set_stream_running', 'stop_macro', 'stop_music',
    ])
  })

  it('keeps an action nobody listed off the LAN, and lets it in by the doors it has today', () => {
    for (const type of ['delete_item', 'open_service', 'apply_edits', 'undo', 'set_logo', 'update_slide', 'made_up', 'constructor', '']) {
      expect(specOf(type), type).toEqual({ scope: 'edit', doors: ['ipc', 'mcp'], capability: null, guard: 'none' })
    }
  })

  it('answers with an action’s own entry', () => {
    expect(specOf('next')).toEqual({ scope: 'live', doors: ['ipc', 'mcp', 'lan'], capability: 'cues', guard: 'live' })
    expect(specOf('go_to_cue').guard).toBe('service')
    expect(specOf('update_slide_text')).toEqual({ scope: 'edit', doors: ['lan'], capability: 'slideText', guard: 'none' })
  })

  it('keeps every MCP tool that is named after an action working', () => {
    const acting = tools.map((tool) => tool.name).filter(knowsAction)
    expect(acting).toContain('next')
    for (const name of acting) expect(specOf(name).doors, name).toContain('mcp')
  })

  it('tells a device what it needs for each LAN action', () => {
    for (const scope of TOKEN_SCOPES) for (const type of lanActionsWithScope(scope)) expect(specOf(type).capability, type).not.toBeNull()
  })
})

describe('capabilities', () => {
  it('has everything but slide edits with the show as it is', () => {
    const now = computeCapabilities(knowsAction)
    expect(CAPABILITIES.filter((capability) => !now[capability])).toEqual(['slideText'])
  })

  it('turns slide edits on once the show knows them', () => {
    expect(computeCapabilities((type) => type === 'update_slide_text' || knowsAction(type)).slideText).toBe(true)
  })

  it('needs every action of a capability', () => {
    expect(computeCapabilities((type) => type !== 'prev')).toMatchObject({ cues: false, layers: true })
  })
})
