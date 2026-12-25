// The assistant's action catalog (spec 10.6): the only things it can do. An entry reads state, or turns its input into
// one of the show's own actions. Anything not here is refused, and nothing here reaches a key, a client or a setting.
import { basename } from 'node:path'
import { z } from 'zod'
import type { Risk } from '../../shared/assistant'
import { MAX_LYRICS } from '../../shared/lyrics'
import { MAX_NOTES_CHARS } from '../../shared/notes'
import { overlayText } from '../../shared/overlay'
import { findReferences } from '../../shared/scripture'
import type { Action, Item, Layer } from '../../shared/model'
import { cuesOf, findCue, stepCue, type Cue } from '../cues'
import { selectedGroup, startItemId } from '../groups'
import { slideLines } from '../media/media-show'
import { isDirty, joinNames, statusOf, type ShowState } from '../show'
import { layersFor } from '../snapshot'
import type { Entry as LogEntry } from './activity'
import type { ToolSpec } from './brain'

export interface Reading {
  state: ShowState
  /** The show as it would be with the proposed edits. The same as `state` when there are none. */
  proposed: ShowState
  /** What is proposed, one sentence each. */
  changes: string[]
  now: number
  log: LogEntry[]
  pending: number
}

export type Refusal = { code: string; error: string }
/** What an input becomes: a show action, and the plain sentence for the operator. */
export type Plan = { act: Action; text: string } | Refusal

interface Base {
  description: string
  input: z.ZodType
}
export type CatalogEntry = Base & (
  | { risk: 'read'; summary: string; read(input: unknown, reading: Reading): unknown }
  | {
      risk: Exclude<Risk, 'read'>
      plan(input: unknown, state: ShowState): Plan
      /** Text the action would put in the service or on a screen, for the scripture guard. `label` is shown with it. */
      writes?(input: unknown, state: ShowState): { text: string; label?: string; song?: boolean; replaces?: Item | undefined; slide?: { item: Item; slideId: string; lines: string[] } } | null
      /** An edit of the service's items: it goes in the proposal, and the operator applies them all at once. */
      staged?: boolean
      /** Asks off air too: it can't be part of a proposal, or it starts or ends the show. */
      asks?: boolean
      /** Covers the operator's window, so it asks while on air. */
      interrupts?: boolean
      /** The show reads a file for it, so it can't be tried out first. */
      untried?: boolean
      result?(state: ShowState): Record<string, unknown>
    }
)

const id = z.string().min(1).max(200)
const title = z.string().trim().min(1).max(300).regex(/^[^\r\n]*$/, 'one line only')
const line = z.string().max(500).regex(/^[^\r\n]*$/, 'one line only')
const linesPerSlide = z.union([z.literal(1), z.literal(2), z.literal(3), z.literal(4)])
const after = id.optional().describe('Item id to insert after. Leave out to insert after the selected item. A song or text item added on an empty slot (kind slot) takes its place.')
const layer = z.enum(['background', 'slide', 'lowerThird', 'overlay'])

const LAYER_NAMES = { background: 'Background', slide: 'Slide', lowerThird: 'Lower third', overlay: 'Overlay' }

/** Text from the service inside a sentence for the operator: one line, short, in quotes. */
export function quote(text: string, max = 70): string {
  const flat = text.replace(/[\p{Cc}\p{Cf}]+/gu, ' ').replace(/\s+/g, ' ').replace(/[“”"]/g, '\'').trim()
  return `"${flat.length > max ? `${flat.slice(0, max).trimEnd()}…` : flat}"`
}

/** For words that go straight to the screens: the operator must be able to read all of them before Allow. */
const WHOLE = 1000

const itemOf = (state: ShowState, itemId: string): Item | undefined => state.service.items.find((i) => i.id === itemId)
const nameOf = (state: ShowState, itemId: string): string => quote(itemOf(state, itemId)?.title ?? itemId)
const NO_ITEM: Refusal = { code: 'not_found', error: 'No such item.' }

/** Where a new item goes: said on the card, and refused when it is after nothing. A countdown never `fills` an empty slot. */
function placeOf(state: ShowState, anchor: string | undefined, fills = true): string | null {
  if (anchor !== undefined && !itemOf(state, anchor)) return null
  const at = anchor ?? state.selectedItemId
  const group = selectedGroup(state)
  if (at === null) return group ? ` to the section ${quote(group.name)}` : ''
  const kind = itemOf(state, at)?.kind
  if (kind === 'slot' && fills) return ` in the empty slot ${nameOf(state, at)}`
  return kind ? ` after ${nameOf(state, at)}` : ''
}

function cueText(state: ShowState, cue: Cue): string {
  const words = slideLines(cue.slide).join(' / ')
  return `${quote(cue.sectionName, 40)} of ${nameOf(state, cue.itemId)}${words ? `, which reads ${quote(words)}` : ''}`
}

const cueView = (cue: Cue | null | undefined) =>
  cue ? { itemId: cue.itemId, slideId: cue.slide.id, cueIndex: cue.cueIndex, section: cue.sectionName, lines: slideLines(cue.slide) } : null

/** An entry whose input is checked by `schema` before `plan` sees it. */
function change<S extends z.ZodType>(entry: {
  risk: 'edit' | 'live'
  description: string
  input: S
  plan: (input: z.output<S>, state: ShowState) => Plan
  writes?: (input: z.output<S>, state: ShowState) => ReturnType<NonNullable<Extract<CatalogEntry, { risk: 'edit' | 'live' }>['writes']>>
  staged?: boolean
  asks?: boolean
  interrupts?: boolean
  untried?: boolean
  result?: (state: ShowState) => Record<string, unknown>
}): CatalogEntry {
  const { plan, writes, ...rest } = entry
  // The gate parses once; parsing again here keeps an unchecked input out whoever calls.
  return {
    ...rest,
    plan: (input, state) => plan(entry.input.parse(input), state),
    ...(writes && { writes: (input: unknown, state: ShowState) => writes(entry.input.parse(input), state) }),
  }
}

function read<S extends z.ZodType>(description: string, summary: string, input: S, answer: (input: z.output<S>, reading: Reading) => unknown): CatalogEntry {
  return { risk: 'read', description, summary, input, read: (value, reading) => answer(input.parse(value), reading) }
}

const nothing = z.strictObject({})
const added = (state: ShowState) => ({ itemId: state.selectedItemId })

function layerView(state: ShowState, l: Layer, now: number) {
  const base = { layer: l.kind, cleared: l.cleared, opacity: l.opacity }
  switch (l.kind) {
    case 'lowerThird': return { ...base, content: l.content }
    case 'overlay': return { ...base, content: l.content && { type: l.content.type, text: overlayText(l.content, now) } }
    case 'slide': return { ...base, content: l.content && { itemId: l.content.itemId, slideId: l.content.slideId } }
    default: {
      const media = l.content?.media
      return { ...base, content: !media ? null : media.type === 'color' ? media.value : media.ref.type === 'file' ? media.ref.name : media.ref.id }
    }
  }
}

const screensView = (state: ShowState) => state.screens.map((s) => ({
  id: s.id, name: s.name, layout: s.layout, status: statusOf(s, state),
  display: s.target.type === 'display' ? s.target.displayKey.label : 'Window on this Mac',
  layers: layersFor(s),
}))

const displaysView = (state: ShowState) => state.world.displays.map((d) => ({
  id: d.id, label: d.label, operator: d.id === state.world.operatorId,
  usedBy: state.screens.find((s) => s.target.type === 'display' && s.target.displayKey.id === d.id)?.name ?? null,
}))

/** One item with its slides. Media files show by title only, and speaker notes stay out. */
function itemView(item: Item) {
  const base = { id: item.id, kind: item.kind, title: item.title }
  switch (item.kind) {
    case 'countdown': return { ...base, ...(item.mode === 'duration' ? { seconds: item.seconds } : { until: item.until }) }
    case 'slot': return base
    case 'media': return { ...base, slides: item.slides.map((s) => ({ id: s.id, media: s.content.media.kind })) }
    default: return {
      ...base,
      ...(item.kind === 'song' && { linesPerSlide: item.linesPerSlide }),
      sections: item.sections.map((s) => ({
        id: s.id, name: s.name,
        slides: s.slides.map((slide) => ({ id: slide.id, lines: slide.content.lines, ...(slide.reference && { scripture: slide.reference }) })),
      })),
      arrangement: item.arrangement,
    }
  }
}

const recentName = (path: string) => basename(path)

export const CATALOG: Record<string, CatalogEntry> = {
  get_state: read('The show right now: service order, on air or not, live and next cue, layers, screens, timers.', 'Read the show', nothing, (_, { state, proposed, changes, now, pending }) => {
    const { service, onAir, selectedItemId } = state
    const { itemId, cueIndex } = service.live
    return {
      service: { id: service.id, name: service.name, unsavedChanges: isDirty(state) },
      recentServices: state.recent.map(recentName),
      items: service.items.map((i) => ({ id: i.id, kind: i.kind, title: i.title, cues: cuesOf(i).length })),
      selectedItemId, onAir, transition: service.transition,
      live: itemId === null || cueIndex === null ? null : cueView(findCue(service, { itemId, cueIndex })),
      next: cueView(stepCue(service, startItemId(state), 1)),
      layers: service.layers.map((l) => layerView(state, l, now)),
      screens: screensView(state), displays: displaysView(state),
      waitingForOperator: pending,
      ...(changes.length && { proposedAndNotApplied: { changes, items: proposed.service.items.map((i) => ({ id: i.id, kind: i.kind, title: i.title })) } }),
    }
  }),
  get_service: read('The whole service, with proposed edits in it. Set includeSlides to read every slide.', 'Read the service', z.strictObject({ includeSlides: z.boolean().optional() }), ({ includeSlides }, { proposed: { service } }) => ({
    id: service.id, name: service.name, transition: service.transition,
    items: service.items.map((i) => (includeSlides ? itemView(i) : { id: i.id, kind: i.kind, title: i.title, cues: cuesOf(i).length })),
  })),
  get_item: read('One item with its sections and slides, and its cues in play order, with proposed edits in it.', 'Read an item', z.strictObject({ itemId: id }), ({ itemId }, { proposed }) => {
    const item = itemOf(proposed, itemId)
    return item ? { ...itemView(item), cues: cuesOf(item).map((c) => ({ cueIndex: c.cueIndex, slideId: c.slide.id })) } : null
  }),
  list_screens: read('Screens with their status and the layers each carries.', 'Read the screens', nothing, (_, { state }) => screensView(state)),
  list_displays: read('Connected displays and which screen uses each.', 'Read the displays', nothing, (_, { state }) => displaysView(state)),
  get_activity: read('Recent Activity log entries, newest first.', 'Read the activity log', z.strictObject({ limit: z.int().min(1).max(100).optional(), since: z.iso.datetime({ offset: true }).optional() }), ({ limit = 20, since }, { log }) =>
    log.filter((e) => !since || e.at >= Date.parse(since)).slice(-limit).toReversed().map((e) => ({
      at: new Date(e.at).toISOString(), actor: e.actor.name, action: e.action, summary: e.summary, result: e.result, errorCode: e.errorCode,
    }))),
  search_library: read('Find songs saved on this Mac by title or first line. An empty query lists all. Look here before adding a song from lyrics.', 'Searched the song library', z.strictObject({ query: line }), ({ query }, { state }) => {
    const wanted = query.trim().toLowerCase()
    return state.library
      .map((song) => ({ libraryId: song.id, title: song.title, firstLine: song.sections[0]?.slides[0]?.content.lines[0] ?? '' }))
      .filter((song) => [song.title, song.firstLine].some((text) => text.toLowerCase().includes(wanted))).slice(0, 50)
  }),

  create_service: change({
    risk: 'edit', asks: true, description: 'Start a new empty service. Not possible while on air.', input: z.strictObject({ name: title }),
    writes: ({ name }) => ({ text: name }),
    plan: ({ name }, state) => {
      const dirty = isDirty(state)
      return { act: { type: 'create_service', name, ...(dirty && { discard: true }) }, text: `Start a new service called ${quote(name)}.${dirty ? ` Unsaved changes to ${quote(state.service.name)} will be lost.` : ''}` }
    },
  }),
  open_service: change({
    risk: 'edit', asks: true, untried: true, description: 'Open a service this Mac used recently. path is a name from recentServices in get_state. Not possible while on air.', input: z.strictObject({ path: line.min(1) }),
    plan: ({ path }, state) => {
      if (state.onAir) return { code: 'show_live_blocked', error: 'End the show before opening another service.' }
      const known = state.recent.filter((p) => recentName(p) === path)
      const [file] = known
      if (!file || known.length > 1) return { code: 'not_found', error: 'Only a service from the recent list can be opened here.' }
      const dirty = isDirty(state)
      return { act: { type: 'open_service', path: file, ...(dirty && { discard: true }) }, text: `Open ${quote(path)}.${dirty ? ` Unsaved changes to ${quote(state.service.name)} will be lost.` : ''}` }
    },
  }),
  add_library_song: change({
    risk: 'edit', staged: true, description: 'Add a song from the library after the selected item.', input: z.strictObject({ libraryId: id }), result: added,
    plan: ({ libraryId }, state) => {
      const song = state.library.find((s) => s.id === libraryId)
      return song ? { act: { type: 'add_library_song', libraryId }, text: `Add the song ${quote(song.title)}${placeOf(state, undefined)}.` } : { code: 'not_found', error: 'Song not found.' }
    },
  }),
  add_song_from_lyrics: change({
    risk: 'edit', staged: true, description: 'Add a song. Use blank lines or labels like Verse 1 and Chorus to split the lyrics. Never for Bible text.', result: added,
    input: z.strictObject({ title, lyrics: z.string().trim().min(1).max(MAX_LYRICS), linesPerSlide: linesPerSlide.optional(), after }),
    writes: (a) => ({ text: a.lyrics, label: a.title, song: true }),
    plan: ({ title: name, lyrics, linesPerSlide: per, after: at }, state) => {
      const place = placeOf(state, at)
      return place === null ? NO_ITEM : { act: { type: 'add_song_from_lyrics', title: name, lyrics, ...(per && { linesPerSlide: per }), ...(at && { after: at }) }, text: `Add the song ${quote(name)}${place}.` }
    },
  }),
  add_text_item: change({
    risk: 'edit', staged: true, description: 'Add a text item. Each block between blank lines is one slide. Never for Bible text: name the passage only.', result: added,
    input: z.strictObject({ title, text: z.string().trim().min(1).max(20_000), after }),
    writes: (a) => ({ text: a.text, label: a.title }),
    plan: ({ title: name, text, after: at }, state) => {
      const place = placeOf(state, at)
      return place === null ? NO_ITEM : { act: { type: 'add_text_item', title: name, text, ...(at && { after: at }) }, text: `Add the text item ${quote(name)}${place}.` }
    },
  }),
  add_countdown: change({
    risk: 'edit', staged: true, description: 'Add a countdown item to the service. Give seconds, or until as a 24 hour time like 09:30. It does not start by itself.', result: added,
    input: z.strictObject({ title, seconds: z.int().min(1).max(86_400).optional(), until: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/).optional(), after }),
    writes: (a) => ({ text: a.title }),
    plan: ({ title: name, seconds, until, after: at }, state) => {
      const place = placeOf(state, at, false)
      return place === null ? NO_ITEM : { act: { type: 'add_countdown', title: name, ...(seconds !== undefined && { seconds }), ...(until !== undefined && { until }), ...(at && { after: at }) }, text: `Add the countdown ${quote(name, WHOLE)}${place}.` }
    },
  }),
  import_notes: change({
    risk: 'edit', interrupts: true, description: 'Open notes in the review sheet. Adds nothing: the operator reviews and adds them.',
    input: z.strictObject({ name: title, text: z.string().trim().min(1).max(MAX_NOTES_CHARS), format: z.enum(['txt', 'md', 'paste']).optional() }),
    writes: (a) => ({ text: a.text, label: a.name }),
    plan: ({ name, text, format }, state) => (state.review
      ? { code: 'in_use', error: 'Notes are already open for review.' }
      : { act: { type: 'import_notes', name, text, ...(format && { format }) }, text: `Open the notes ${quote(name)} for review.` }),
  }),
  update_slide: change({
    risk: 'edit', staged: true, description: 'Replace the text of one slide in this service. Slides marked scripture cannot be reworded.',
    input: z.strictObject({ itemId: id, slideId: id, lines: z.array(line).min(1).max(12) }),
    writes: ({ itemId, slideId, lines }, state) => {
      const item = itemOf(state, itemId)
      return item ? { text: lines.join('\n'), slide: { item, slideId, lines } } : null
    },
    plan: ({ itemId, slideId, lines }, state) => ({ act: { type: 'update_slide', scope: 'service', itemId, slideId, lines }, text: `Change a slide of ${nameOf(state, itemId)} to ${quote(lines.join(' / '))}.` }),
  }),
  edit_lyrics: change({
    risk: 'edit', staged: true, description: 'Replace all slides of a song in this service with new lyrics.',
    input: z.strictObject({ itemId: id, lyrics: z.string().trim().min(1).max(MAX_LYRICS), linesPerSlide }),
    writes: ({ itemId, lyrics }, state) => ({ text: lyrics, label: itemOf(state, itemId)?.title ?? '', song: true, replaces: itemOf(state, itemId) }),
    plan: ({ itemId, lyrics, linesPerSlide: per }, state) => ({ act: { type: 'edit_lyrics', scope: 'service', itemId, lyrics, linesPerSlide: per }, text: `Replace every slide of ${nameOf(state, itemId)} with new lyrics.` }),
  }),
  rename_item: change({
    risk: 'edit', staged: true, description: 'Rename an item in this service.', input: z.strictObject({ itemId: id, title }),
    // A Bible reference as the new title would present the item's own words as that passage.
    writes: ({ itemId, title: name }, state) => {
      const item = itemOf(state, itemId)
      const slides = item?.kind === 'text' || item?.kind === 'song' ? item.sections.flatMap((s) => s.slides) : []
      const presents = findReferences(name).length > 0 && slides.some((slide) => !slide.reference)
      return { text: presents ? `${name}\n${slides.flatMap((slide) => slide.content.lines).join('\n')}` : name }
    },
    plan: ({ itemId, title: name }, state) => ({ act: { type: 'rename_item', scope: 'service', itemId, title: name }, text: `Rename ${nameOf(state, itemId)} to ${quote(name, WHOLE)}.` }),
  }),
  move_item: change({
    risk: 'edit', staged: true, description: 'Move an item in the service order. before is the item id it goes in front of, or null for the end.', input: z.strictObject({ itemId: id, before: id.nullable() }),
    plan: ({ itemId, before }, state) => ({ act: { type: 'move_item', itemId, before }, text: `Move ${nameOf(state, itemId)} ${before === null ? 'to the end' : `before ${nameOf(state, before)}`}.` }),
  }),
  delete_item: change({
    risk: 'edit', staged: true, description: 'Remove one item from the service.', input: z.strictObject({ itemId: id }),
    plan: ({ itemId }, state) => ({ act: { type: 'delete_item', itemId }, text: `Remove ${nameOf(state, itemId)} from the service.` }),
  }),
  set_item_background: change({
    risk: 'edit', staged: true, description: 'Set the background behind a song: default, aurora, or a color like #102030. dim is 0 to 0.8.',
    input: z.strictObject({ itemId: id, background: z.union([z.enum(['default', 'aurora']), z.string().regex(/^#[0-9a-fA-F]{6}$/)]), dim: z.number().min(0).max(0.8).optional() }),
    plan: ({ itemId, background, dim = 0 }, state) => ({
      act: {
        type: 'set_item_background', itemId, spec: background === 'default' ? null
          : { media: background === 'aurora' ? { type: 'media', ref: { type: 'builtin', id: 'aurora' } } : { type: 'color', value: background }, dim },
      },
      text: `Set the background of ${nameOf(state, itemId)} to ${background}.`,
    }),
  }),
  set_arrangement: change({
    risk: 'edit', staged: true, description: 'Set the play order of a song\'s sections. Section ids may repeat.', input: z.strictObject({ itemId: id, sectionIds: z.array(id).min(1).max(200) }),
    plan: ({ itemId, sectionIds }, state) => {
      const item = itemOf(state, itemId)
      if (!item) return NO_ITEM
      const names = item.kind === 'song' ? sectionIds.map((s) => item.sections.find((section) => section.id === s)?.name ?? s) : []
      return { act: { type: 'set_arrangement', scope: 'service', itemId, sectionIds }, text: `Play ${quote(item.title)} in the order ${quote(names.join(', '), 160)}.` }
    },
  }),
  add_screen: change({
    risk: 'edit', asks: true, description: 'Add a screen on a connected display, or in a window when displayId is left out. layout full is for the room, stage for the platform.',
    input: z.strictObject({ name: title, layout: z.enum(['full', 'stage']).optional(), displayId: id.optional() }),
    result: (state) => ({ screenId: state.screens.at(-1)?.id }),
    plan: ({ name, layout, displayId }) => ({ act: { type: 'add_screen', name, ...(layout && { layout }), target: displayId ? { type: 'display', displayId } : { type: 'window' } }, text: `Add the screen ${quote(name)}.` }),
  }),
  rename_screen: change({
    risk: 'edit', asks: true, description: 'Rename a screen.', input: z.strictObject({ screenId: id, name: title }),
    plan: ({ screenId, name }, state) => ({ act: { type: 'rename_screen', screenId, name }, text: `Rename the screen ${quote(state.screens.find((s) => s.id === screenId)?.name ?? screenId)} to ${quote(name)}.` }),
  }),
  assign_display: change({
    risk: 'edit', asks: true, description: 'Move a screen to a connected display, or to a window when displayId is null.', input: z.strictObject({ screenId: id, displayId: id.nullable() }),
    plan: ({ screenId, displayId }, state) => ({
      act: { type: 'assign_display', screenId, displayId },
      text: `Move the screen ${quote(state.screens.find((s) => s.id === screenId)?.name ?? screenId)} to ${displayId === null ? 'a window' : quote(state.world.displays.find((d) => d.id === displayId)?.label ?? displayId)}.`,
    }),
  }),
  undo: change({ risk: 'edit', asks: true, description: 'Undo the last change to the service, whoever made it.', input: nothing, plan: () => ({ act: { type: 'undo' }, text: 'Undo the last change.' }) }),
  redo: change({ risk: 'edit', asks: true, description: 'Redo the change that was last undone.', input: nothing, plan: () => ({ act: { type: 'redo' }, text: 'Redo the last undone change.' }) }),

  go_live: change({
    risk: 'live', asks: true, description: 'Go on air: opens the outputs. Always asks the operator.', input: nothing,
    plan: (_, state) => (state.onAir ? { code: 'invalid', error: 'The show is already on air.' } : {
      act: { type: 'go_live' }, text: `Go live. The outputs open on ${joinNames(state.screens.filter((s) => statusOf(s, state) === 'ready').map((s) => s.name))}.`,
    }),
  }),
  end_show: change({
    risk: 'live', asks: true, description: 'Go off air: closes the outputs. Always asks the operator.', input: nothing,
    plan: (_, state) => (state.onAir ? { act: { type: 'end_show' }, text: 'End the show. The screens go black.' } : { code: 'invalid', error: 'The show is not on air.' }),
  }),
  go_to_cue: change({
    risk: 'live', description: 'Put a cue on screen. Give slideId or cueIndex, from get_item.', input: z.strictObject({ itemId: id, slideId: id.optional(), cueIndex: z.int().min(0).optional() }),
    plan: ({ itemId, slideId, cueIndex }, state) => {
      const item = itemOf(state, itemId)
      if (!item) return NO_ITEM
      const cue = cuesOf(item).find((c) => (cueIndex === undefined ? c.slide.id === slideId : c.cueIndex === cueIndex && (slideId === undefined || c.slide.id === slideId)))
      return cue ? { act: { type: 'go_to_cue', itemId, cueIndex: cue.cueIndex }, text: `Go to ${cueText(state, cue)}.` } : { code: 'not_found', error: 'No such cue.' }
    },
  }),
  next: change({
    risk: 'live', description: 'Go to the next cue.', input: nothing,
    plan: (_, state) => {
      const cue = stepCue(state.service, startItemId(state), 1)
      return cue ? { act: { type: 'next' }, text: `Next: go to ${cueText(state, cue)}.` } : { code: 'invalid', error: 'End of service' }
    },
  }),
  prev: change({
    risk: 'live', description: 'Go to the previous cue.', input: nothing,
    plan: (_, state) => {
      const cue = stepCue(state.service, startItemId(state), -1)
      return cue ? { act: { type: 'prev' }, text: `Previous: go to ${cueText(state, cue)}.` } : { code: 'invalid', error: 'Start of service' }
    },
  }),
  clear_layer: change({ risk: 'live', description: 'Hide one layer.', input: z.strictObject({ layer }), plan: (a) => ({ act: { type: 'clear_layer', layer: a.layer }, text: `Clear the ${LAYER_NAMES[a.layer]} layer.` }) }),
  restore_layer: change({ risk: 'live', description: 'Show a cleared layer again.', input: z.strictObject({ layer }), plan: (a) => ({ act: { type: 'restore_layer', layer: a.layer }, text: `Bring back the ${LAYER_NAMES[a.layer]} layer.` }) }),
  clear_all: change({ risk: 'live', description: 'Hide every layer. The show stays on air.', input: nothing, plan: () => ({ act: { type: 'clear_all' }, text: 'Clear every layer.' }) }),
  set_layer_content: change({
    risk: 'live', description: 'Put a name on the lower third, or a message, clock or countdown on the overlay. Never Bible text.',
    input: z.strictObject({
      content: z.discriminatedUnion('type', [
        z.strictObject({ type: z.literal('lower_third'), title, subtitle: line }),
        z.strictObject({ type: z.literal('message'), text: title, placement: z.enum(['chip', 'banner']) }),
        z.strictObject({ type: z.literal('clock'), hour24: z.boolean() }),
        z.strictObject({ type: z.literal('countdown'), itemId: id.optional().describe('A countdown item to start.'), seconds: z.int().min(1).max(86_400).optional() }),
      ]),
    }),
    writes: ({ content: c }) => (c.type === 'lower_third' ? { text: `${c.title}\n${c.subtitle}` } : c.type === 'message' ? { text: c.text } : null),
    plan: ({ content: c }, state) => {
      switch (c.type) {
        case 'lower_third': return { act: { type: 'set_layer_content', layer: 'lowerThird', content: { title: c.title, subtitle: c.subtitle } }, text: `Show the lower third ${quote([c.title, c.subtitle].filter(Boolean).join(', '), WHOLE)}.` }
        case 'message': return { act: { type: 'set_layer_content', layer: 'overlay', content: c }, text: `Show the message ${quote(c.text, WHOLE)} on the overlay.` }
        case 'clock': return { act: { type: 'set_layer_content', layer: 'overlay', content: c }, text: 'Show the clock on the overlay.' }
        default: {
          if ((c.itemId === undefined) === (c.seconds === undefined)) return { code: 'invalid', error: 'Give a countdown itemId or seconds, not both.' }
          if (c.itemId !== undefined) return { act: { type: 'set_layer_content', layer: 'overlay', content: { type: 'countdown', itemId: c.itemId, nextDay: true } }, text: `Start the countdown ${quote(itemOf(state, c.itemId)?.title ?? c.itemId, WHOLE)} on the overlay.` }
          return { act: { type: 'set_layer_content', layer: 'overlay', content: { type: 'countdown', seconds: c.seconds ?? 0 } }, text: `Start a countdown of ${c.seconds} seconds on the overlay.` }
        }
      }
    },
  }),
  set_transition: change({
    risk: 'live', asks: true, description: 'How cues change: cut, or fade over 0 to 2 seconds.', input: z.strictObject({ kind: z.enum(['cut', 'fade']), seconds: z.number().min(0).max(2).optional() }),
    plan: ({ kind, seconds }) => ({ act: { type: 'set_transition', kind, ...(seconds !== undefined && { seconds }) }, text: kind === 'cut' ? 'Change cues with a cut.' : `Change cues with a fade${seconds === undefined ? '' : ` of ${seconds} seconds`}.` }),
  }),
}

/** In the spec's catalog, but not in the assistant's yet. Not offered to the model; a call says so. */
const NOT_YET = new Set(['list_looks', 'switch_look', 'edit_look', 'route_layer', 'set_wire_override', 'set_item_theme', 'add_slide', 'delete_slide', 'check_service'])

/** The entry for a name the model sent, or why there is none. */
export function entryFor(name: string): CatalogEntry | Refusal {
  const entry = Object.hasOwn(CATALOG, name) ? CATALOG[name] : undefined
  if (entry) return entry
  if (NOT_YET.has(name)) return { code: 'unavailable', error: 'Screen Buddy can\'t do that yet.' }
  return { code: 'invalid', error: 'That is not something the assistant can do.' }
}

export const toolSpecs: ToolSpec[] = Object.entries(CATALOG).map(([name, { description, input }]) => {
  const { $schema: _, ...inputSchema } = z.toJSONSchema(input, { io: 'input' })
  return { name, description, inputSchema }
})
