import { clockText, mediaUrl } from '../shared/media'
import type { Item, Layer, LayerKind, Snapshot, SnapshotLayer, SongItem, TextItem } from '../shared/model'
import type { ControlView, ItemView, LayerView, ScreenView } from '../shared/view'
import { cuesOf, findCue, stepCue, type Cue } from './cues'
import { selectedGroup, startItemId } from './groups'
import { joinNames, statusOf, type ShowState } from './show'
import { layersFor, slideLayer, snapshotOf, visibleLayers } from './snapshot'
import { fieldsOf, screenSnapshot } from './stage'
import { streamOf } from './stream'
import { backgroundFor, binOf, mediaLayer, slideLines, THEME_BACKGROUND } from './media/media-show'
import { backgroundText, mediaLayerText, videoView } from './media/media-view'
import { musicView } from './media/music'
import { macroViews } from './macros'
import { scheduleViews } from './schedule'
import { styleOf } from './styling'
import { withHold } from './hold'
import { overlayPuck } from './overlays'

const LAYER_TEXT: Record<LayerKind, { name: string; key: string; hint: string }> = {
  overlay: { name: 'Overlay', key: 'F4', hint: 'Clock, bug, countdown' },
  lowerThird: { name: 'Lower third', key: 'F3', hint: 'Names, credits' },
  slide: { name: 'Slide', key: 'F2', hint: 'Lyrics and text' },
  background: { name: 'Background', key: 'F1', hint: 'Stills and loops' },
}
const DOCK_ORDER: LayerKind[] = ['overlay', 'lowerThird', 'slide', 'background']

const still = (layers: SnapshotLayer[]): Snapshot => ({ layers, transition: { kind: 'cut' }, at: 0 })

/** What plays behind a slide: its own or its item's background, else the current one. */
const behind = (state: ShowState, item: Item, slide?: Cue['slide']) =>
  backgroundFor(state.service, item, slide) ?? state.service.layers.find(l => l.kind === 'background')?.content

/** A cue as it would look on screen: the slide's or item's background (or the current one) under the slide. */
function cueThumb(state: ShowState, item: Item, cue: Cue): Snapshot {
  const backdrop = state.service.layers.find(l => l.kind === 'background')
  const background = behind(state, item, cue.slide)
  const opacity = state.service.layers.find(l => l.kind === 'slide')?.opacity ?? 1
  return still([
    ...(background ? [{ kind: 'background' as const, media: background.media, dim: background.dim, opacity: backdrop?.opacity ?? 1 }] : []),
    ...(cue.slide.content.type === 'text' ? [slideLayer({ ...cue.slide, content: cue.slide.content }, opacity, styleOf(item, state))]
      : [mediaLayer(item, cue.slide.id, opacity)].flatMap((layer) => layer ?? [])),
  ])
}

function layerView(state: ShowState, layer: Layer, clockOffset: number): LayerView {
  const { kind } = layer
  const text = LAYER_TEXT[kind]
  const shown = visibleLayers({ ...state.service, layers: [{ ...layer, cleared: false }] }, state.appStyle)
  const content = layer.kind === 'lowerThird' || layer.kind === 'overlay' ? layer.content : null
  const base = { ...(content && { content }), kind, key: text.key, cleared: layer.cleared, opacity: layer.opacity }
  const media = mediaLayerText(state, layer)
  if (!shown.length && !media) return { ...base, name: text.name, detail: text.hint, empty: true, thumb: null }
  const graphic = overlayPuck(state.service, layer)
  if (graphic) return { ...base, ...graphic, detail: layer.cleared ? 'Cleared' : graphic.detail,
    empty: false, thumb: { ...still(shown), ...(clockOffset && { clockOffset }) } }
  const { itemId, cueIndex } = state.service.live
  const item = state.service.items.find((i) => i.id === itemId)
  const name = media?.name ?? (kind === 'slide' && item ? item.title : 'Aurora')
  const detail = base.cleared
    ? 'Cleared'
    : media
      ? media.detail
      : kind === 'slide' && item && cueIndex !== null
      ? `${findCue(state.service, { itemId: item.id, cueIndex })?.sectionName} · slide ${cueIndex + 1} of ${cuesOf(item).length}`
      : 'Built-in · procedural'
  return { ...base, name, detail, empty: false, thumb: shown.length ? still(shown) : null }
}

function screenView(state: ShowState, snapshot: Snapshot, screen: ShowState['screens'][number]): ScreenView {
  const status = statusOf(screen, state)
  const { target } = screen
  const port =
    target.type === 'window'
      ? 'Window'
      : status === 'lost'
        ? 'Lost'
        : `${target.displayKey.label} · ${target.displayKey.width}×${target.displayKey.height}`
  const slide = snapshot.layers.find((l) => l.kind === 'slide')
  const held = snapshot.hold && { black: 'Black', logo: 'Logo' }[snapshot.hold]
  return {
    id: screen.id,
    name: screen.name,
    kind: target.type,
    layout: screen.layout,
    stage: fieldsOf(screen),
    stream: streamOf(screen),
    carries: layersFor(screen),
    status,
    subtitle: held && (status === 'live' || status === 'ready') ? `${held} is on` : { stopped: 'Stopped', opening: 'Opening…', error: "Couldn't open output", missing: 'Display not found', ready: 'Ready', live: 'Live', lost: 'Display unplugged' }[status],
    port,
    lastSeenAt: state.lostSince[screen.id] ?? null,
    snapshot,
    label: held ?? (slide ? slide.lines.join('\n') : snapshot.layers.length ? 'Background only' : 'Nothing live'),
  }
}

/** Spec 14.2: one lost screen is named, with who is still live; several are counted. */
function banner(screens: ScreenView[]): ControlView['banner'] {
  const lost = screens.filter((s) => s.status === 'lost')
  const first = lost[0]
  if (!first) {
    const missing = screens.find(s => s.status === 'missing')
    return missing ? { screenId: missing.id, title: missing.name + ' has no display right now.', detail: 'Choose a display to bring it back.' } : null
  }
  const live = screens.filter((s) => s.status === 'live').map((s) => s.name)
  const stillLive = live.length ? `${joinNames(live)} ${live.length === 1 ? 'is' : 'are'} still live. ` : ''
  return {
    screenId: first.id,
    title: lost.length === 1 ? `${first.name} lost its display.` : `${lost.length} screens lost.`,
    detail: `${stillLive}Nothing else changed.`,
  }
}

function freeName(state: ShowState): string {
  const taken = new Set(state.screens.map((s) => s.name.toLowerCase()))
  let n = state.screens.length + 1
  while (taken.has(`screen ${n}`)) n++
  return `Screen ${n}`
}

/** A song's Build parts: lines per slide, sections with their slides, arrangement and own style. */
const songParts = (state: ShowState, item: SongItem | TextItem): Pick<ItemView, 'linesPerSlide' | 'sections' | 'background' | 'arrangement' | 'style' | 'notes'> => ({
  linesPerSlide: item.kind === 'song' ? item.linesPerSlide : 1,
  sections: item.sections.map((section) => ({
    id: section.id,
    name: section.name,
    slides: section.slides.map((slide) => ({
      id: slide.id,
      lines: slide.content.lines,
      ...(slide.design && { design: slide.design }),
      background: slide.background ?? null,
      ...(slide.unverified && { unverified: true as const }),
      thumb: cueThumb(state, item, { itemId: item.id, cueIndex: -1, slide, sectionName: section.name }),
    })),
  })),
  background: behind(state, item) ?? null,
  arrangement: item.arrangement,
  style: item.style ?? null,
  notes: item.kind === 'text' ? (item.notes ?? []) : [],
})

/** Everything the control window shows, worked out from the show state. */
export function buildView(state: ShowState, clockOffset = 0, now = Date.now() + clockOffset): ControlView {
  const { service } = state
  const selected = service.items.find(item => item.id === state.selectedItemId)
  const own = selected?.kind === 'song' && selected.background ? backgroundFor(service, selected) : undefined
  const standard = service.defaultBackground ?? THEME_BACKGROUND
  const snapshot = withHold(snapshotOf(service, state.changedAt, state.appStyle, state.video, clockOffset), state)
  const next = stepCue(service, startItemId(state), 1)
  const screens = state.screens.map((s) => screenView(state, screenSnapshot(state, snapshot, next, s), s))
  const lostCount = screens.filter((s) => s.status === 'lost').length
  const { itemId, cueIndex } = service.live
  const liveItem = service.items.find(i => i.id === itemId)
  const media = liveItem?.kind === 'media' && cueIndex !== null ? liveItem.slides[cueIndex] : null
  const nextItem = service.items.find((i) => i.id === next?.itemId)
  const nextGroup = nextItem?.groupId === liveItem?.groupId ? undefined : service.groups?.find((g) => g.id === nextItem?.groupId)
  const onScreen = service.layers.find(l => l.kind === 'slide')?.content
  return {
    ...macroViews(state),
    ...scheduleViews(state, now),
    documentId: state.documentId,
    ask: state.ask,
    media: binOf(service),
    onScreen: onScreen ? { itemId: onScreen.itemId, slideId: onScreen.slideId } : null,
    songBackground: own ? { spec: own, name: backgroundText(own, false).name } : null,
    defaultBackground: { spec: standard, name: backgroundText(standard, true).name },
    canUndo: state.undo.length > 0,
    canRedo: state.redo.length > 0,
    library: state.library.map(song => ({
      id: song.id, title: song.title,
      firstLine: song.sections[0]?.slides[0]?.content.lines[0] ?? '',
    })),
    templates: state.templates,
    items: service.items.map((item) => ({
      id: item.id,
      title: item.title,
      kind: item.kind,
      ...(item.groupId !== undefined && { groupId: item.groupId }),
      ...(item.kind === 'countdown' && { countdown: item.mode === 'until' ? 'Until ' + item.until : clockText(item.seconds) }),
      cues: cuesOf(item).map((cue) => ({
        cueIndex: cue.cueIndex,
        slideId: cue.slide.id,
        ...('background' in cue.slide && cue.slide.background.media.type === 'media' && { background: backgroundText(cue.slide.background, false).name }),
        number: String(cue.cueIndex + 1).padStart(2, '0'),
        section: cue.sectionName,
        lines: slideLines(cue.slide),
        thumb: cueThumb(state, item, cue),
        ...(cue.slide.content.type === 'media' && { media: cue.slide.content.media.kind }),
        ...('video' in cue.slide && cue.slide.content.media.kind === 'video' &&
          { video: { slideId: cue.slide.id, end: cue.slide.video.end ?? 'hold' } }),
        ...('unverified' in cue.slide && { unverified: true as const }),
        ...('video' in cue.slide && cue.slide.content.media.kind === 'audio' &&
          { music: { slideId: cue.slide.id, on: cue.slide.video.music === true } }),
        ...('duration' in cue.slide && { duration: cue.slide.duration }),
      })),
      ...(item.kind === 'song' || item.kind === 'text' ? songParts(state, item) : { linesPerSlide: 1, sections: [], background: null, arrangement: [], style: null, notes: [] }),
    })),
    groups: service.groups ?? [],
    selectedItemId: state.selectedItemId,
    selectedGroupId: selectedGroup(state)?.id ?? null,
    live: itemId !== null && cueIndex !== null ? { itemId, cueIndex } : null,
    next:
      next && nextItem
        ? {
            itemId: next.itemId,
            cueIndex: next.cueIndex,
            lines: slideLines(next.slide),
            section: next.sectionName,
            ...(nextGroup && { group: nextGroup.name }),
            thumb: cueThumb(state, nextItem, next),
          }
        : null,
    transition: service.transition,
    onAir: state.onAir,
    hold: state.hold,
    logo: state.logo && { name: state.logo.name, url: mediaUrl(state.logo.path, state.logo.chosenAt) },
    layers: DOCK_ORDER.flatMap((kind) => service.layers.filter((l) => l.kind === kind)).map((l) => layerView(state, l, clockOffset)),
    screens,
    displays: state.world.displays
      .filter((d) => d.id !== state.world.operatorId)
      .map((d) => ({
        id: d.id,
        label: d.label,
        size: `${d.bounds.width}×${d.bounds.height}`,
        usedBy:
          state.screens.find((s) => s.target.type === 'display' && s.target.displayKey.id === d.id)?.name ?? null,
      })),
    suggestedName: freeName(state),
    stageMessage: state.stageMessage && {
      text: state.stageMessage.text,
      to: state.screens.find((s) => s.id === state.stageMessage?.screenId)?.name ?? 'All Stage screens',
      until: state.stageMessage.until,
    },
    lostChip: lostCount ? `${lostCount} screen${lostCount === 1 ? '' : 's'} lost` : null,
    banner: banner(screens),
    notice: state.notice,
    lowerThirds: state.lowerThirds,
    themes: state.themes,
    review: state.review,
    serviceStyle: service.style ?? null,
    appStyle: state.appStyle,
    mediaCue: media && itemId ? { itemId, slideId: media.id, fit: media.fit ?? 'fit' } : null,
    video: videoView(state),
    music: musicView(state),
  }
}
