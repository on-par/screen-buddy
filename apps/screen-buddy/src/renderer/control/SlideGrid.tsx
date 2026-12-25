import { MusicToggle } from './MusicBar'
import { useEffect, useRef, useState } from 'react'
import { AUDIO_ON_SLIDE } from '../../shared/media'
import { hint } from '../../shared/shortcuts'
import type { ControlView, CueView, ItemView } from '../../shared/view'
import { carries, PICTURE_DRAG, SOUND_DRAG } from './media-drag'
import { MediaThumbnail } from './MediaThumbnail'
import { useDesignProblems } from './design-problems'
import { act } from './parts'
import { Preview } from './Preview'
import { VideoEndPicker } from './VideoEndPicker'

type TileState = 'live' | 'selected' | 'next' | ''
const PILLS = { live: 'LIVE', selected: 'PREVIEW', next: 'NEXT', '': '' }

type PutMedia = (cue: { itemId: string; slideId: string }, path: string) => void

/** One slide: click it to take it, drop a picture or video on it to put that behind its words. */
function SlideTile({ item, cue, state, onSlideMenu, putMedia, clearMedia, onError }: {
  item: ItemView
  cue: CueView
  state: TileState
  onSlideMenu: (cue: { itemId: string; slideId: string }, x: number, y: number) => void
  putMedia: PutMedia
  clearMedia: (cue: { itemId: string; slideId: string }) => void
  onError: (message: string) => void
}) {
  const [over, setOver] = useState(false)
  const tile = useRef<HTMLDivElement>(null)
  const current = state === 'live' || state === 'selected'
  // Follow the show: the current slide scrolls into sight, with the row after it (scroll-margin).
  useEffect(() => {
    if (current) tile.current?.scrollIntoView({ block: 'nearest' })
  }, [current])
  // MediaDrop takes Finder files on the window before they reach this tile, so the highlight ends there too.
  useEffect(() => {
    if (!over) return undefined
    const end = () => setOver(false)
    window.addEventListener('drop', end, true)
    return () => window.removeEventListener('drop', end, true)
  }, [over])
  const words = item.kind === 'song' || item.kind === 'text'
  const design = cue.thumb.layers.find((l) => l.kind === 'slide')?.design
  const problems = useDesignProblems(design, cue.lines)
  const target = { itemId: item.id, slideId: cue.slideId }
  return (
    <div
      ref={tile}
      className={`slide-tile${over ? ' drop' : ''}`}
      {...(words && { 'data-drop-item': item.id, 'data-drop-slide': cue.slideId })}
      onDragOver={event => {
        if (!words || !carries(event.dataTransfer, PICTURE_DRAG, SOUND_DRAG, 'Files')) return
        event.preventDefault()
        event.dataTransfer.dropEffect = 'copy'
        setOver(true)
      }}
      onDragLeave={event => {
        if (!(event.relatedTarget instanceof Node) || !event.currentTarget.contains(event.relatedTarget)) setOver(false)
      }}
      onDrop={event => {
        setOver(false)
        const path = event.dataTransfer.getData(PICTURE_DRAG)
        if (path) putMedia(target, path)
        else if (carries(event.dataTransfer, SOUND_DRAG)) onError(AUDIO_ON_SLIDE)
      }}
    >
      <button
        type="button"
        className={`cue ${state}`}
        aria-label={`Cue ${cue.number} ${cue.section}`}
        aria-current={current ? 'true' : undefined}
        onContextMenu={(event) => {
          if (cue.media) return
          event.preventDefault()
          onSlideMenu({ itemId: item.id, slideId: cue.slideId }, event.clientX, event.clientY)
        }}
        onClick={() => void act({ type: 'go_to_cue', itemId: item.id, cueIndex: cue.cueIndex })}
      >
        <div className="thumb">
          {cue.media ? <MediaThumbnail cue={cue} /> : <Preview snapshot={cue.thumb} label={cue.lines.join('\n')} />}
        </div>
        <div className="meta">
          <span className="mono">{cue.number}</span>
          <span className="section">{cue.section}</span>
          {problems.length > 0 && <span className="pill problem" role="img" aria-label={problems.join(' ')} title={problems.join('\n')}>!</span>}
          {cue.unverified && <span className="pill unverified">Unverified</span>}
          {state && <span className={`pill ${state}`}>{PILLS[state]}</span>}
        </div>
      </button>
      {cue.background && (
        <button type="button" className="slide-media" title={`Remove ${cue.background} from this slide`}
          aria-label={`Remove ${cue.background} from slide ${cue.number}`} onClick={() => clearMedia(target)}>
          <span>{cue.background}</span> ×
        </button>
      )}
    </div>
  )
}

/** The main area of Show: every slide of the selected item, in play order. */
export function SlideGrid({ view, nextShaking, mediaOpen, onMedia, onEdit, onThemes, onPaste, ...tile }: {
  view: ControlView
  nextShaking: boolean
  mediaOpen: boolean
  onMedia: () => void
  onEdit: (itemId: string) => void
  onThemes: (itemId: string) => void
  onPaste: () => void
  onSlideMenu: (cue: { itemId: string; slideId: string }, x: number, y: number) => void
  putMedia: PutMedia
  clearMedia: (cue: { itemId: string; slideId: string }) => void
  onError: (message: string) => void
}) {
  const item = view.items.find((i) => i.id === view.selectedItemId)
  const selectedMusic = item?.cues.length === 1 ? item.cues[0]?.music : undefined
  const selectedVideo = item?.cues.length === 1 ? item.cues[0]?.video : undefined
  const liveHere = view.live?.itemId === item?.id ? view.live?.cueIndex : undefined
  const nextHere = view.next?.itemId === item?.id ? view.next?.cueIndex : undefined
  const stateOf = (cueIndex: number): TileState =>
    cueIndex === liveHere ? (view.onAir ? 'live' : 'selected') : cueIndex === nextHere ? 'next' : ''
  return (
    <section className="slides panel" aria-label="Cues">
      <header className="slides-head">
        <h2>{item?.title ?? 'Service'}</h2>
        <span className="mute count">
          {item ? `${liveHere === undefined ? '–' : liveHere + 1} / ${item.cues.length}` : `${view.items.length} items`}
        </span>
        {(item?.kind === 'song' || item?.kind === 'text') &&
          <button type="button" className="btn" onClick={() => onEdit(item.id)}>Edit slides</button>}
        {(item?.kind === 'song' || item?.kind === 'text') &&
          <button type="button" className="btn" onClick={() => onThemes(item.id)}>Themes</button>}
        {item?.cues.some((cue) => cue.unverified) &&
          <button type="button" className="btn warn" title="The assistant wrote some of these lyrics. Read them, then mark them as reviewed."
            onClick={() => void act({ type: 'mark_lyrics_reviewed', itemId: item.id })}>Mark lyrics reviewed</button>}
        {item && selectedMusic && view.video?.itemId !== item.id && <MusicToggle itemId={item.id} {...selectedMusic} />}
        {item && selectedVideo && liveHere === undefined && <VideoEndPicker itemId={item.id} {...selectedVideo} />}
        <div className={`next-up${nextShaking ? ' shake' : ''}`} aria-label="Next">
          <span className="kbd">Space</span>
          <span className="mono">Next</span>
          <span className="text">{view.next ? view.next.lines.join(' ') || view.next.section : 'End of service'}</span>
        </div>
        <button type="button" className="btn" aria-pressed={mediaOpen} title={hint('media', 'Show or hide the media bin')} onClick={onMedia}>Media</button>
      </header>
      {!view.items.length && (
        <div className="rail-empty">
          <span>
            <strong>Slides show up here</strong> · Paste lyrics or add an item, then click a slide to show it.
          </span>
          <button type="button" className="btn primary" onClick={onPaste}>
            Paste lyrics
          </button>
        </div>
      )}
      {item?.countdown && (
        <div className="rail-empty countdown-card">
          <span>Countdown · {item.countdown}</span>
          <button type="button" className="btn primary"
            onClick={() => void act({ type: 'set_layer_content', layer: 'overlay', content: { type: 'countdown', itemId: item.id } })}>
            Start
          </button>
        </div>
      )}
      {/* A new item starts at its first slide. */}
      <div className="cues" key={item?.id}>
        {item?.cues.map((cue) => <SlideTile key={cue.cueIndex} item={item} cue={cue} state={stateOf(cue.cueIndex)} {...tile} />)}
      </div>
    </section>
  )
}
