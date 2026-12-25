import type { CheckView } from '../shared/check-service'
import { findPassage } from './bible'
import type { LayerKind, SnapshotLayer } from '../shared/model'
import { MAX_LYRICS } from '../shared/lyrics'
import { drawn } from '../shared/hold'
import { positionAt } from '../shared/media'
import { overlayText } from '../shared/overlay'
import { videoView } from './media/media-view'
import { cuesOf, stepCue } from './cues'
import { musicStatus } from './media/music'
import { slideLines } from './media/media-show'
import type { Show } from './outputs'

type Field =
  | { type: 'boolean' }
  | { type: 'integer'; minimum: number; maximum?: number }
  | { type: 'string'; minLength?: number; maxLength?: number; enum?: string[]; pattern?: string; description?: string }

const itemIdSchema: Field = { type: 'string', minLength: 1, description: 'Item ID from get_show.' }
const layer: Field = { type: 'string', enum: ['background', 'slide', 'lowerThird', 'overlay'] satisfies LayerKind[] }
const line: Field = { type: 'string', pattern: '^[^\\r\\n]*$' }
const requiredLine: Field = { ...line, minLength: 1 }
const macroId: Field = { type: 'string', minLength: 1, description: 'Macro ID from list_macros.' }
const reference: Field = { ...requiredLine, description: 'A chapter, verse or verse range, such as John 3:16-18.' }

function valid(field: Field, value: unknown): boolean {
  switch (field.type) {
    case 'boolean': return typeof value === 'boolean'
    case 'integer': return typeof value === 'number' && Number.isSafeInteger(value)
      && value >= field.minimum && value <= (field.maximum ?? Number.MAX_SAFE_INTEGER)
    default: return typeof value === 'string'
      && (!field.minLength || value.trim().length >= field.minLength)
      && (!field.maxLength || value.length <= field.maxLength)
      && (!field.enum || field.enum.includes(value))
      && (!field.pattern || new RegExp(field.pattern).test(value))
  }
}

function tool(name: string, description: string, readOnlyHint: boolean, properties: Record<string, Field> = {}) {
  return {
    name,
    description,
    inputSchema: { type: 'object', properties, required: Object.keys(properties), additionalProperties: false },
    annotations: { readOnlyHint, openWorldHint: false },
  }
}

export const tools = [
  tool('get_show', 'Read on-air status, last cue, next cue, layers and service order.', true),
  tool('list_screens', 'Read output layouts and connection status, and detected non-operator displays.', true),
  tool('list_cues', 'Read one item’s cues in play order, including repeated sections and zero-based indices.', true, { itemId: itemIdSchema }),
  tool('check_service', 'Check the service before going live, without changing it. Lists misspelled words with suggestions, missing or unplayable media, text that is too long, empty slides, screens with no display, and lyrics you added or changed that the operator has not reviewed.', true),
  tool('search_library', 'Find songs by title or first line. Use an empty query to list all songs.', true, { query: line }),
  tool('add_library_song', 'Insert a library song after the selection and select it without taking it live.', false, {
    libraryId: { type: 'string', minLength: 1, description: 'Library ID from search_library.' },
  }),
  tool('add_song_from_lyrics', 'Save a song in the library and insert it after the selection without taking it live. Use blank lines or section labels to split lyrics.', false, {
    title: requiredLine, lyrics: { type: 'string', minLength: 1, maxLength: MAX_LYRICS }, linesPerSlide: { type: 'integer', minimum: 1, maximum: 4 },
  }),
  tool('preview_scripture', 'Read a Bible passage from the bundled Berean Standard Bible, split into slides. Changes nothing.', true, { reference }),
  tool('add_scripture', 'Insert a Bible passage as slides after the selection and select it without taking it live.', false, { reference }),
  tool('set_lower_third', 'Show a lower third immediately on live full and stream screens. Use an empty subtitle for title only.', false, {
    title: requiredLine, subtitle: line,
  }),
  tool('list_lower_thirds', 'List the lower thirds saved on the presentation Mac, with the seconds after which each hides itself, if any.', true),
  tool('show_saved_lower_third', 'Show a saved lower third immediately on live full and stream screens, replacing the current one.', false, {
    lowerThirdId: { type: 'string', minLength: 1, description: 'Lower third ID from list_lower_thirds.' },
  }),
  tool('set_message', 'Replace the live overlay with a one-line message immediately, on full screens and on stream screens set to show messages. For the team only, use set_stage_message.', false, {
    text: requiredLine, placement: { type: 'string', enum: ['chip', 'banner'] },
  }),
  tool('set_clock', 'Replace the live overlay with the presentation Mac’s clock immediately, on full screens and on stream screens set to show it.', false, {
    hour24: { type: 'boolean' },
  }),
  tool('set_stream_running', 'Stop or start one Stream screen’s output to the livestream. The room and Stage screens carry on. Read screen IDs with list_screens.', false, {
    screenId: { type: 'string', minLength: 1, description: 'ID of a Stream screen from list_screens.' }, running: { type: 'boolean' },
  }),
  tool('set_stage_message', 'Show a private one-line message on every Stage screen. It never reaches Full or Stream screens. Use 0 seconds to keep it until cleared.', false, {
    text: requiredLine, seconds: { type: 'integer', minimum: 0, maximum: 86_400 },
  }),
  tool('clear_stage_message', 'Take the private message off the Stage screens.', false),
  tool('start_countdown', 'Replace the live overlay with a countdown on full and stage screens, and on stream screens set to show it, starting now.', false, {
    seconds: { type: 'integer', minimum: 1 },
  }),
  tool('start_service_timer', 'Start a saved countdown item on the overlay, replacing the current overlay.', false, { itemId: itemIdSchema }),
  tool('set_countdown_paused', 'Pause or resume a duration countdown. Fixed local deadlines cannot be paused.', false, { paused: { type: 'boolean' } }),
  tool('control_media', 'Control the active audio or video cue. Off air, play queues audio for Go Live.', false, {
    command: { type: 'string', enum: ['play', 'pause', 'restart'] },
  }),
  tool('seek_media', 'Move the active audio or video cue to a position in whole seconds.', false, {
    itemId: itemIdSchema, seconds: { type: 'integer', minimum: 0 },
  }),
  tool('control_music', 'Control the music bed that plays across slides. fade_out takes 5 seconds, keep cancels a fade, stop is immediate silence and also cancels music waiting for Go Live.', false, {
    command: { type: 'string', enum: ['fade_out', 'keep', 'stop'] },
  }),
  tool('go_to_cue', 'Take a cue immediately. Changes live outputs when on air and may start media.', false, {
    itemId: itemIdSchema, cueIndex: { type: 'integer', minimum: 0 },
  }),
  tool('next', 'Take the next cue immediately, including on live outputs. May start media.', false),
  tool('prev', 'Take the previous cue immediately, including on live outputs. May start media.', false),
  tool('list_macros', 'List this service’s macros with their steps and any problem that would stop them, whether macros may start by themselves, what is running, and the latest runs.', true),
  tool('preview_macro', 'Work out what a macro would do now, step by step, and what Full screens would show at the end. Changes nothing.', true, { macroId }),
  tool('run_macro', 'Run a macro now, including on live outputs. Its steps cannot start or end the show. If it has waits, this returns at the first one: follow it with list_macros.', false, { macroId }),
  tool('stop_macro', 'Cancel the steps a waiting macro has left. Steps that already ran stay.', false),
  tool('list_schedule', 'List this service’s scheduled actions, soonest first, with their next time, conflicts and problems, whether they may run by themselves (Auto), and how the latest ones went.', true),
  tool('preview_schedule', 'Run the next scheduled day on a copy of the show by a clock of its own: each action, how it goes, and what Full screens would show. Changes nothing.', true),
  tool('skip_scheduled_action', 'Leave out one date of a scheduled action, or put it back with skip false. Only the operator can turn Auto on or change the schedule itself.', false, {
    scheduleId: { type: 'string', minLength: 1, description: 'Schedule ID from list_schedule.' },
    date: { type: 'string', pattern: '^\\d{4}-\\d\\d-\\d\\d$', description: 'The date from list_schedule, such as 2026-12-27.' }, skip: { type: 'boolean' },
  }),
  tool('clear_layer', 'Hide one layer immediately, including on live outputs.', false, { layer }),
  tool('restore_layer', 'Show a cleared layer immediately, including on live outputs.', false, { layer }),
  tool('clear_all', 'Hide all layers immediately, including on live outputs. The show stays running.', false),
]

interface ToolResult {
  content: { type: 'text'; text: string }[]
  isError?: boolean
}

const success = (data: unknown): ToolResult => ({ content: [{ type: 'text', text: JSON.stringify(data) }] })
const failure = (text: string): ToolResult => ({ content: [{ type: 'text', text }], isError: true })

/** A layer without the path of its file: clients get the name only. */
function withoutPath(picture: SnapshotLayer) {
  if (picture.kind === 'media') return { ...picture, media: { kind: picture.media.kind, name: picture.media.name } }
  if (picture.kind !== 'background' || picture.media.type !== 'media' || picture.media.ref.type !== 'file') return picture
  const { kind, name } = picture.media.ref
  return { ...picture, media: { type: 'media', ref: { type: 'file', kind, name } } }
}

/** Runs the Check service pass and answers with what it found. */
export type RunCheck = () => Promise<CheckView>

export function callTool(show: Show, check: RunCheck, toolName: string, args: Record<string, unknown>): ToolResult | Promise<ToolResult> {
  const entry = tools.find(t => t.name === toolName)
  if (!entry) return failure('Unknown tool.')
  const { properties, required } = entry.inputSchema
  if (Object.keys(args).length !== required.length) {
    return failure('Arguments do not match the tool schema.')
  }
  for (const [key, field] of Object.entries(properties)) {
    if (!Object.hasOwn(args, key) || !valid(field, args[key])) return failure('Missing or invalid argument: ' + key)
  }

  const { itemId } = args
  function act(action: unknown): ToolResult {
    const result = show.act(action, 'assistant')
    return result.ok ? success(result) : failure(result.error)
  }

  switch (toolName) {
    case 'get_show': {
      const { onAir, service, selectedItemId } = show.state()
      const next = stepCue(service, selectedItemId, 1)
      const media = videoView(show.state())
      const overlay = service.layers.find(candidate => candidate.kind === 'overlay')?.content
      const now = Date.now()
      return success({
        onAir, selectedItemId, live: { itemId: service.live.itemId, cueIndex: service.live.cueIndex },
        media: media && {
          itemId: media.itemId, kind: media.audioOnly ? 'audio' : 'video', duration: media.duration,
          position: positionAt(media.clock, media.duration, now), queued: !!media.queued,
          end: media.end,
          playing: media.clock.playing && (!!media.clock.loop || now < media.clock.startAt + media.duration * 1000),
        },
        music: musicStatus(show.state(), now),
        timer: overlay?.type === 'countdown'
          ? { remaining: overlayText(overlay, now), paused: overlay.pausedAt !== undefined, until: overlay.until } : null,
        next: next && { itemId: next.itemId, cueIndex: next.cueIndex },
        layers: service.layers.map(({ kind, cleared, content }) => ({ kind, cleared, empty: content === null })),
        items: service.items.map(({ id, kind, title }) => ({ itemId: id, kind, title })),
      })
    }
    case 'check_service':
      // The same findings as the Check panel, without file paths.
      return check().then(({ findings, spellingUnavailable }) => success({
        clear: !findings.length, spellingUnavailable,
        findings: findings.map(({ group, kind, title, location, itemId: id, slideId, screenId, spelling }) => ({
          group, kind, title, location, itemId: id, slideId, screenId,
          ...(spelling && { word: spelling.word, suggestions: spelling.suggestions }),
        })),
      }))
    case 'list_screens': {
      const { screens, displays } = show.view()
      return success({
        screens: screens.map(({ id, name, kind, layout, status, port }) => ({ id, name, kind, layout, status, port })),
        displays,
      })
    }
    case 'list_cues': {
      const item = show.state().service.items.find(candidate => candidate.id === itemId)
      if (!item) return failure('No such service item.')
      return success(cuesOf(item).map(({ cueIndex, sectionName, slide }) => ({
        itemId, cueIndex, section: sectionName, lines: slideLines(slide),
      })))
    }
    case 'search_library': {
      const query = String(args.query).trim().toLowerCase()
      return success(show.view().library
        .filter(song => [song.title, song.firstLine].some(value => value.toLowerCase().includes(query)))
        .map(({ id, title, firstLine }) => ({ libraryId: id, title, firstLine })))
    }
    case 'preview_scripture': {
      const passage = findPassage(String(args.reference))
      return typeof passage === 'string' ? failure(passage) : success(passage)
    }
    case 'add_scripture':
    case 'add_library_song':
    case 'add_song_from_lyrics': {
      const result = show.act({ ...args, type: toolName }, 'assistant')
      return result.ok ? success({ itemId: show.state().selectedItemId }) : failure(result.error)
    }
    case 'set_lower_third':
      return act({ type: 'set_layer_content', layer: 'lowerThird', content: args })
    case 'list_lower_thirds':
      return success(show.state().lowerThirds.map(({ id, ...content }) => ({ lowerThirdId: id, ...content })))
    case 'show_saved_lower_third': {
      const content = show.state().lowerThirds.find(saved => saved.id === args.lowerThirdId)
      return content ? act({ type: 'set_layer_content', layer: 'lowerThird', content }) : failure('No such lower third.')
    }
    case 'start_service_timer':
      return act({ type: 'set_layer_content', layer: 'overlay', content: { type: 'countdown', itemId, nextDay: true } })
    case 'list_macros': {
      const { macros, macrosArmed, macroRun, macroLog } = show.view()
      return success({
        automatic: macrosArmed,
        running: macroRun && { macroId: macroRun.macroId, name: macroRun.name, next: macroRun.next, seconds: Math.max(0, Math.ceil((macroRun.resumeAt - Date.now()) / 1000)) },
        macros: macros.map(({ id, name, when, triggerProblem, lines }) => ({ macroId: id, name, startsBy: when ?? null, ...(triggerProblem && { startProblem: triggerProblem }), steps: lines })),
        recent: macroLog.map(({ name, trigger, status, ran, total, detail }) => ({ name, startedBy: trigger, status, ran, total, ...(detail && { detail }) })),
      })
    }
    case 'preview_macro': {
      const macro = show.state().service.macros?.find(candidate => candidate.id === args.macroId)
      const rehearsal = macro && show.rehearse(macro)
      if (!rehearsal) return failure('No such macro.')
      const { steps, ok, snapshot } = rehearsal
      return success({ ok, steps, fullScreens: drawn(snapshot).layers.map(withoutPath) })
    }
    case 'list_schedule': {
      const { schedule, scheduleLog, macrosArmed } = show.view()
      return success({
        automatic: macrosArmed,
        scheduled: schedule.map(({ id, name, when, next, problem, conflict }) => ({
          scheduleId: id, name, when, next: next && { date: next.date, at: new Date(next.at).toISOString(), skipped: next.skipped }, ...(problem && { problem }), ...(conflict && { conflict }),
        })),
        recent: scheduleLog.map(({ name, at, status, detail }) => ({ name, at: new Date(at).toISOString(), status, ...(detail && { detail }) })),
      })
    }
    case 'preview_schedule': {
      const { date, steps } = show.rehearseDay(null)
      return success({ date, steps: steps.map(({ snapshot, at, ...step }) => ({ at: new Date(at).toISOString(), ...step, fullScreens: drawn(snapshot).layers.map(withoutPath) })) })
    }
    case 'skip_scheduled_action':
      return act({ ...args, type: 'skip_scheduled' })
    case 'control_media':
      return act({ type: String(args.command) + '_video' })
    case 'control_music':
      return act({ type: String(args.command) + '_music' })
    case 'seek_media': {
      const video = show.state().video
      if (!video || video.itemId !== itemId) return failure('That media cue is not active.')
      return act({ type: 'seek_video', itemId, slideId: video.slideId, seconds: args.seconds })
    }
    case 'set_message':
    case 'set_clock':
    case 'start_countdown': {
      const type = toolName === 'set_message' ? 'message' : toolName === 'set_clock' ? 'clock' : 'countdown'
      return act({ type: 'set_layer_content', layer: 'overlay', content: { type, ...args } })
    }
    case 'set_stage_message':
      return act({ type: toolName, text: args.text, screenId: null, ...(args.seconds !== 0 && { seconds: args.seconds }) })
    case 'set_stream_running':
    case 'clear_stage_message':
    case 'run_macro':
    case 'stop_macro':
    case 'set_countdown_paused':
    case 'go_to_cue':
    case 'next':
    case 'prev':
    case 'clear_layer':
    case 'restore_layer':
    case 'clear_all':
      return act({ ...args, type: toolName })
    default:
      return failure('Unknown tool.')
  }
}
