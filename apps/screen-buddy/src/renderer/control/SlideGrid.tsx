import { MusicToggle } from './MusicBar'
import { Fragment, useEffect, useRef, useState } from 'react'
import { drawnText } from '../../shared/design'
import { AUDIO_ON_SLIDE } from '../../shared/media'
import type { CueRef } from '../../shared/model'
import { hint } from '../../shared/shortcuts'
import type { ControlView, CueView, ItemView } from '../../shared/view'
import { carries, PICTURE_DRAG, SOUND_DRAG } from './media-drag'
import { MediaThumbnail } from './MediaThumbnail'
import { useCheck } from './check'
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
  const target = { itemId: item.id, slideId: cue.slideId }
  const designProblems = useDesignProblems(design, cue.lines)
  // Without a design there is one thing to say, and Check service has measured it.
  const tooLong = useCheck()?.findings.some((f) => f.kind === 'text_too_long' && f.itemId === item.id && f.slideId === cue.slideId)
  const problems = !design && tooLong ? ['Text too long: some words are cut off.'] : designProblems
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
        onClick={(event) => {
          // Taking a slide can put other slides under the pointer. The second press of a double click must not take one of those.
          if (event.detail < 2) void act({ type: 'go_to_cue', itemId: item.id, cueIndex: cue.cueIndex })
        }}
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

const isCue = (cue: CueRef | null, itemId: string, cueIndex: number) => cue?.itemId === itemId && cue.cueIndex === cueIndex
const everyWord = (words: string[], text: string) => words.every((word) => text.includes(word))

/** Everything a slide says, with the text a design puts around its words. */
const wordsOn = (cue: CueView) =>
  [...cue.lines, ...cue.thumb.layers.flatMap((l) => (l.kind === 'slide' && l.design ? drawnText(l.design, l.lines) : []))]

/** The slides to show, item by item: the ones that match a search, a whole section, or the selected item. */
function shownSlides(view: ControlView, find: string): { item: ItemView; cues: CueView[] }[] {
  const words = find.toLowerCase().split(/\s+/).filter(Boolean)
  if (!words.length) {
    return view.items.filter((i) => (view.selectedGroupId ? i.groupId === view.selectedGroupId : i.id === view.selectedItemId))
      .map((item) => ({ item, cues: item.cues }))
  }
  return view.items.flatMap((item) => {
    const cues = item.cues.filter((cue) => everyWord(words, [item.title, cue.section, ...wordsOn(cue)].join(' ').toLowerCase()))
    return cues.length ? [{ item, cues }] : []
  })
}

/** The main area of Show: every slide of the selected item or section in play order, or the slides a search finds. */
export function SlideGrid({ view, nextShaking, mediaOpen, onMedia, onEdit, onThemes, onPaste, find, setFind, ...tile }: {
  view: ControlView
  nextShaking: boolean
  mediaOpen: boolean
  onMedia: () => void
  onEdit: (itemId: string) => void
  onThemes: (itemId: string) => void
  onPaste: () => void
  find: string
  setFind: (find: string) => void
  onSlideMenu: (cue: { itemId: string; slideId: string }, x: number, y: number) => void
  putMedia: PutMedia
  clearMedia: (cue: { itemId: string; slideId: string }) => void
  onError: (message: string) => void
}) {
  const search = useRef<HTMLInputElement>(null)
  const cues = useRef<HTMLDivElement>(null)
  // ⌘F finds a slide by its words, from anywhere in Show.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (!event.metaKey || event.shiftKey || event.altKey || event.key.toLowerCase() !== 'f' || document.querySelector('[role="dialog"], dialog[open]')) return
      event.preventDefault()
      search.current?.select()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])
  const finding = find.trim() !== ''
  const shown = shownSlides(view, find)
  const count = shown.reduce((n, { cues: found }) => n + found.length, 0)
  const group = view.groups.find((g) => g.id === view.selectedGroupId)
  const item = finding ? undefined : view.items.find((i) => i.id === view.selectedItemId)
  const selectedMusic = item?.cues.length === 1 ? item.cues[0]?.music : undefined
  const selectedVideo = item?.cues.length === 1 ? item.cues[0]?.video : undefined
  const liveHere = view.live?.itemId === item?.id ? view.live?.cueIndex : undefined
  const liveItem = view.items.find((i) => i.id === view.live?.itemId)
  const stateOf = (itemId: string, cueIndex: number): TileState =>
    isCue(view.live, itemId, cueIndex) ? (view.onAir ? 'live' : 'selected') : isCue(view.next, itemId, cueIndex) ? 'next' : ''
  return (
    <section className="slides panel" aria-label="Cues">
      <header className="slides-head">
        <h2>{finding ? 'Search' : item?.title ?? group?.name ?? 'Service'}</h2>
        <span className="mute count">
          {finding || group ? `${count} ${count === 1 ? 'slide' : 'slides'}`
            : item ? item.cues.length > 0 && `${liveHere === undefined ? '–' : liveHere + 1} / ${item.cues.length}` : `${view.items.length} items`}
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
        {liveItem && liveItem.id !== item?.id && (
          <button type="button" className={`btn back-live${view.onAir ? ' on-air' : ''}`} title={`Show the slides of ${liveItem.title}`}
            onClick={() => {
              setFind('')
              void act({ type: 'select_item', itemId: liveItem.id })
            }}>
            {view.onAir ? 'Back to live' : 'Back to preview'}
          </button>
        )}
        <div className={`next-up${nextShaking ? ' shake' : ''}`} aria-label="Next">
          <span className="kbd">Space</span>
          <span className="mono">Next</span>
          {view.next?.group && <span className="next-group">{view.next.group}</span>}
          <span className="text">{view.next ? view.next.lines.join(' ') || view.next.section : 'End of service'}</span>
        </div>
        <input ref={search} type="search" aria-label="Find a slide" placeholder="Find a slide" title={hint('find', 'Find a slide in this service')}
          value={find} onChange={(event) => setFind(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Escape') {
              setFind('')
              event.currentTarget.blur()
            }
            // Enter goes to the first result without taking it: only a press on a slide changes the screens.
            if (event.key === 'Enter' && finding) {
              event.preventDefault() // Else the same press would also click the slide it moves to.
              cues.current?.querySelector('button')?.focus()
            }
          }} />
        <button type="button" className="btn" aria-pressed={mediaOpen} title={hint('media', 'Show or hide the media bin')} onClick={onMedia}>Media</button>
      </header>
      {!view.items.length && !group && (
        <div className="rail-empty">
          <span>
            <strong>Slides show up here</strong> · Paste lyrics or add an item, then click a slide to show it.
          </span>
          <button type="button" className="btn primary" onClick={onPaste}>
            Paste lyrics
          </button>
        </div>
      )}
      {finding && !count && <div className="rail-empty"><span>No slide in this service matches “{find.trim()}”.</span></div>}
      {!finding && group && !shown.length && (
        <div className="rail-empty"><span><strong>{group.name} is empty</strong> · What you add now goes here. You can also drag items in.</span></div>
      )}
      {item?.kind === 'slot' && (
        <div className="rail-empty"><span><strong>{item.title} is an empty slot</strong> · Add a song, text, scripture or media now to fill it. Next skips it until then.</span></div>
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
      {/* A new item starts at its first slide. Taking a slide leaves the search, for the item it is in. */}
      <div className="cues" ref={cues} key={finding ? 'search' : item?.id ?? group?.id} onClick={(event) => {
        if (finding && event.target instanceof Element && event.target.closest('.cue')) setFind('')
      }} onKeyDown={(event) => {
        // Esc leaves the search from a result as it does from the field, and clears no screen.
        if (!finding || event.key !== 'Escape') return
        event.stopPropagation()
        setFind('')
      }}>
        {shown.map(({ item: owner, cues: found }) => <Fragment key={owner.id}>
          {!item && <h3>{owner.title}{owner.kind === 'slot' && <small>Empty slot</small>}{owner.countdown && <small>Countdown · {owner.countdown}</small>}</h3>}
          {found.map((cue) => <SlideTile key={cue.cueIndex} item={owner} cue={cue} state={stateOf(owner.id, cue.cueIndex)} {...tile} />)}
        </Fragment>)}
      </div>
    </section>
  )
}
