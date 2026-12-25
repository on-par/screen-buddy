import { useCallback, useEffect, useRef, useState } from 'react'
import { keyAction } from '../../shared/keys'
import type { LinesPerSlide } from '../../shared/lyrics'
import { resolveStyle } from '../../shared/style'
import { Build, Lines, type Draft, type Reveal } from './Build'
import { StylePanel } from './StylePanel'
import type { ControlView } from '../../shared/view'
import { CueRail } from './CueRail'
import { BrandMark, GearIcon, MonitorIcon } from './icons'
import { McpSettings } from './McpSettings'
import { WatchSettings } from './WatchSettings'
import { CheckButton, CheckPanel, GoLiveReminder, useGoLive, type Jump } from './CheckPanel'
import { runCheck } from './check'
import { Settings } from './Settings'
import { SpellMenu } from './spelling/SpellMenu'
import { Timers } from './Timers'
import { MusicBar } from './MusicBar'
import { StageMessage } from './StageMessage'
import { ServiceOrder } from './ServiceOrder'
import { Layers } from './Layers'
import { MediaDrop } from './MediaDrop'
import { MediaControls, useAudioView } from './MediaControls'
import { act, Popover, useShake } from './parts'
import { warn } from '../../shared/warn'
import { Canvas, ScreenMenu } from './Screens'
import { ImportBox, ReviewSheet, useNotesReader } from './NotesSheet'
import { Ask } from './Ask'
import { SlideTools, type SlideTool } from './SlideTools'
import { DeckSheet } from './DeckSheet'

type Tab = 'build' | 'show' | 'screens'
function Toolbar({ view, audio, tab, setTab, lines, setLines, onStyle, checking, setChecking, onSettings }: { checking: boolean; setChecking: (open: boolean) => void; onSettings: () => void; audio: ReturnType<typeof useAudioView>; view: ControlView; tab: Tab; setTab: (tab: Tab) => void; lines: LinesPerSlide | null; setLines: (n: LinesPerSlide) => void; onStyle: () => void }) {
  const [confirming, setConfirming] = useState(false)
  const noScreens = !view.screens.length
  const goLive = useGoLive(view)
  return (
    <header className="toolbar">
      <div className="brand">
        <BrandMark />
        <span className="word">Screen <b>Buddy</b></span>
      </div>
      <nav className="tabs" aria-label="Views">
        <button type="button" className="tab" aria-current={tab === 'build' ? 'page' : undefined} onClick={() => setTab('build')}>Build</button>
        <button type="button" className="tab" aria-current={tab === 'show' ? 'page' : undefined} onClick={() => setTab('show')}>Show</button>
        <button type="button" className="tab" aria-current={tab === 'screens' ? 'page' : undefined} onClick={() => setTab('screens')}>Screens</button>
      </nav>
      {tab === 'build' && lines && <Lines lines={lines} setLines={setLines} />}
      <span className="spacer" />
      <button type="button" className="btn style-button" title="Lyric style (T)" onClick={onStyle}>
        Style
      </button>
      {tab === 'show' && <select className="btn transition" aria-label="Transition"
        value={view.transition.seconds} onChange={event => {
          const seconds = Number(event.target.value)
          void act({ type: 'set_transition', kind: seconds ? 'fade' : 'cut', seconds })
        }}>
        <option value="0">Cut</option>
        {[0.4, 0.2, 0.6, 0.8, 1, 1.5, 2].map(s => <option key={s} value={s}>Fade {s}s</option>)}
      </select>}
      <CheckButton open={checking} onClick={() => setChecking(!checking)} />
      <Timers view={view} />
      <MusicBar music={view.music} audio={audio} />
      <StageMessage view={view} />
      <WatchSettings />
      <McpSettings />
      <button type="button" className="btn icon" aria-label="Settings" title="Settings (⌘,)" onClick={onSettings}><GearIcon /></button>
      {audio?.status === 'missing' && <span className="chip-warn" title="Sound output not found"><span>Sound output not found</span></span>}
      {view.lostChip && (
        <span className="chip-warn" role="status" title={view.lostChip}>
          <MonitorIcon size={14} />
          <span>{view.lostChip}</span>
        </span>
      )}
      <div className="anchor">
        {view.onAir ? (
          <button type="button" className="go-live on-air" onClick={() => setConfirming(true)}>
            <span className="dot" />
            LIVE
          </button>
        ) : (
          <button
            type="button"
            className="go-live"
            disabled={noScreens}
            title={noScreens ? 'Add a screen first' : undefined}
            onClick={goLive.press}
          >
            Go Live
          </button>
        )}
        {goLive.asking && goLive.count > 0 && (
          <GoLiveReminder count={goLive.count} onClose={goLive.dismiss} onGo={goLive.go} onCheck={() => {
            goLive.dismiss()
            setChecking(true)
          }} />
        )}
        {confirming && view.onAir && (
          <Popover onClose={() => setConfirming(false)} label="End show" className="right">
            <h3>End show? Screens go black.</h3>
            <div className="buttons">
              <button type="button" className="btn" onClick={() => setConfirming(false)}>Keep live</button>
              <button
                type="button"
                className="btn destructive"
                onClick={() => {
                  setConfirming(false)
                  void act({ type: 'end_show' })
                }}
              >
                End show
              </button>
            </div>
          </Popover>
        )}
      </div>
    </header>
  )
}

/** Lost-display banner (spec 14.2): Reconnect, Pick another display, close. */
function Banner({ view, banner, review }: { review: () => void; view: ControlView; banner: NonNullable<ControlView['banner']> }) {
  const [missing, setMissing] = useState<{ key: string; text: string } | null>(null)
  const [picking, setPicking] = useState(false)
  const [closed, setClosed] = useState<string | null>(null)
  const [shaking, shake] = useShake()
  const key = `${banner.title}|${banner.screenId}`
  if (closed === key) return null
  const screen = view.screens.find(s => s.id === banner.screenId)
  const absent = screen?.status === 'missing'
  const multiple = view.screens.filter(s => s.status === 'lost').length > 1
  const reconnect = async () => {
    const result = await act({ type: 'reconnect', screenId: banner.screenId })
    if (result && !result.ok) {
      setMissing({ key, text: result.error })
      shake()
    }
  }
  return (
    <div className="banner panel" role="alert">
      <MonitorIcon size={18} />
      <div className="text">
        <strong>{missing?.key === key ? missing.text : banner.title}</strong> <span className="mute">{banner.detail}</span>
      </div>
      {multiple ? <button type="button" className="btn warn" onClick={review}>Review</button> : (
        <>
          {!absent && <button type="button" className={`btn warn${shaking ? ' shake' : ''}`} onClick={() => void reconnect()}>
            Reconnect
          </button>}
          <button type="button" className="btn" onClick={() => setPicking(true)}>{absent ? 'Choose display' : 'Pick another display'}</button>
          {picking && screen && <ScreenMenu view={view} screen={screen} displayOnly onClose={() => setPicking(false)} />}
        </>
      )}
      <button type="button" className="close" aria-label="Close" onClick={() => setClosed(key)}>×</button>
    </div>
  )
}

/** Keeps the canvas clear of the cue rail, whatever height the rail has at this window width. */
function observeRail(el: HTMLElement | null): (() => void) | undefined {
  if (!el) return undefined
  const observer = new ResizeObserver(() => document.documentElement.style.setProperty('--rail-height', `${el.offsetHeight}px`))
  observer.observe(el)
  return () => observer.disconnect()
}

function Toast({ text, undo }: { text: string; undo: boolean }) {
  return (
    <div className="toast panel" role="status">
      {text}
      {undo && <button type="button" className="btn" onClick={() => void act({ type: 'undo' })}>Undo</button>}
    </div>
  )
}

export function App() {
  const audio = useAudioView()
  const [view, setView] = useState<ControlView | null>(null)
  const [toast, setToast] = useState<{ id: number; text: string; undo?: boolean } | null>(null)
  const [picking, setPicking] = useState(false)
  const lastAudioNotice = useRef<number | null>(null)
  useEffect(() => {
    const notice = audio?.notice
    if (notice && notice.id !== lastAudioNotice.current) {
      lastAudioNotice.current = notice.id
      setToast({ id: Date.now(), text: notice.text })
    }
  }, [audio?.notice])
  const [nextShaking, shakeNext] = useShake()
  const lastNotice = useRef<number | null>(null)
  const [tab, setTab] = useState<Tab>('show')
  const [lines, setLines] = useState<LinesPerSlide>(2)
  const [draft, setDraft] = useState<Draft>({ title: '', lyrics: '' })
  const [buildMode, setBuildMode] = useState<'new' | 'item'>('new')
  // The Lyric style panel and the side panel share the right edge: one at a time.
  const [panel, setPanel] = useState<'style' | 'check' | null>(null)
  const styling = panel === 'style'
  const checking = panel === 'check'
  const openCheck = useCallback(() => {
    setPanel('check')
    runCheck()
  }, [])
  const toggleStyle = useCallback(() => setPanel((open) => (open === 'style' ? null : 'style')), [])
  const [settings, setSettings] = useState(false)
  const [reveal, setReveal] = useState<Reveal | null>(null)
  // Another service may use the same ids: a slide draft belongs to the one it was opened in.
  const [openTool, setOpenTool] = useState<{ tool: SlideTool; documentId: number } | null>(null)
  const slideTool = openTool && openTool.documentId === view?.documentId ? openTool.tool : null
  const setSlideTool = (tool: SlideTool | null) => setOpenTool(tool && view && { tool, documentId: view.documentId })
  // Notes import (spec 9.1): the Import notes box, then the review sheet once main has the notes.
  const [importing, setImporting] = useState(false)
  const showToast = useCallback((text: string) => setToast({ id: Date.now(), text }), [])
  // A finished PDF deck under review (issue 15).
  const [deck, setDeck] = useState<{ name: string; bytes: Uint8Array } | null>(null)
  const openDeck = useCallback((name: string, bytes: Uint8Array) => setDeck({ name, bytes }), [])
  const closeDeck = useCallback(() => setDeck(null), [])
  const reader = useNotesReader(showToast, openDeck)
  const reviewing = useRef(false)
  useEffect(() => {
    reviewing.current = Boolean(view?.review ?? deck)
  }, [view?.review, deck])
  // Drop a notes file anywhere on the window (spec 9.1). Outside a review, it opens the review sheet.
  useEffect(() => {
    const over = (event: DragEvent) => event.preventDefault()
    const drop = (event: DragEvent) => {
      event.preventDefault()
      const file = event.dataTransfer?.files[0]
      if (!file || reviewing.current) return
      setImporting(true)
      void reader.drop(file).then((ok) => ok && setImporting(false))
    }
    window.addEventListener('dragover', over)
    window.addEventListener('drop', drop)
    return () => {
      window.removeEventListener('dragover', over)
      window.removeEventListener('drop', drop)
    }
  }, [reader])
  const openBuild = (mode: 'new' | 'item') => {
    setBuildMode(mode)
    setTab('build')
  }

  useEffect(() => {
    window.buddy.onView(setView)
    window.buddy.view().then(setView, (error: unknown) => warn('view', error))
  }, [])

  // A new notice from the show (for example "Lobby is back.") shows as a toast.
  useEffect(() => {
    const notice = view?.notice
    if (notice && notice.id !== lastNotice.current) {
      lastNotice.current = notice.id
      setToast({ id: Date.now(), text: notice.text, ...(notice.undo && { undo: true }) })
    }
  }, [view?.notice])

  useEffect(() => {
    if (!toast) return undefined
    const timer = setTimeout(() => setToast(null), 4000)
    return () => clearTimeout(timer)
  }, [toast])


  // ⌘S, ⇧⌘S, ⌘O and ⌘N work anywhere, typing included (13.11); main shows the pickers.
  useEffect(() => {
    const onFileKey = (event: KeyboardEvent) => {
      if (!event.metaKey || event.altKey || event.ctrlKey || event.repeat || document.querySelector('dialog[open]')) return
      const key = event.key.toLowerCase()
      const command = key === 's' ? (event.shiftKey ? 'saveAs' : 'save') : key === 'o' ? 'open' : key === 'n' ? 'create' : null
      if (!command) return
      event.preventDefault()
      window.files.command(command).catch((error: unknown) => warn('file-command', error))
    }
    window.addEventListener('keydown', onFileKey)
    return () => window.removeEventListener('keydown', onFileKey)
  }, [])

  // ⇧⌘K opens the Check panel and looks again, ⌘, opens Settings; typing included.
  useEffect(() => {
    const onPanelKey = (event: KeyboardEvent) => {
      if (!event.metaKey || event.altKey || event.ctrlKey || event.repeat || document.querySelector('[role="dialog"], dialog[open]')) return
      if (event.key === ',') setSettings(true)
      else if (event.shiftKey && event.key.toLowerCase() === 'k') {
        openCheck()
      } else return
      event.preventDefault()
    }
    window.addEventListener('keydown', onPanelKey)
    return () => window.removeEventListener('keydown', onPanelKey)
  }, [openCheck])

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (!view || event.repeat) return
      // ⌘⇧I opens Import notes anywhere (spec 9.1).
      if (event.metaKey && event.shiftKey && event.key.toLowerCase() === 'i') {
        event.preventDefault()
        if (!view.review && !deck) setImporting(true)
        return
      }
      if (document.querySelector('[role="dialog"], dialog[open]')) return
      // Typing never moves a cue (spec 15).
      const target = event.target
      if (target instanceof HTMLTextAreaElement || target instanceof HTMLSelectElement) return
      if (target instanceof HTMLInputElement && (target.type !== 'range' || (!event.shiftKey && event.key.startsWith('Arrow')))) return
      if (event.metaKey && event.key.toLowerCase() === 'z') {
        event.preventDefault()
        void act({ type: event.shiftKey ? 'redo' : 'undo' }).then(result => {
          if (result && !result.ok) setToast({ id: Date.now(), text: result.error })
        })
        return
      }
      // A1 11: T opens or closes the Lyric style panel; Esc closes it before it clears any screen.
      // The Check panel often stays open into the show, so on air Esc always clears (spec 13.6).
      if ((event.key === 't' || event.key === 'T') && !event.metaKey && !event.altKey && !event.ctrlKey) {
        toggleStyle()
        return
      }
      if (event.key === 'Escape' && panel && !(panel === 'check' && view.onAir)) {
        setPanel(null)
        return
      }
      // Space activates the focused Check control without also advancing the show.
      if (event.key === ' ' && target instanceof HTMLButtonElement && target.closest('.side-panel, .check-button')) return
      const action = keyAction(event, view.layers, tab === 'show' ? view.video : null)
      if (!action) return
      event.preventDefault()
      void act(action).then((result) => {
        if (!result || result.ok) return
        setToast({ id: Date.now(), text: result.error })
        if (action.type === 'next' || action.type === 'prev') shakeNext()
      })
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [view, deck, shakeNext, panel, tab, toggleStyle])

  if (!view) return null
  /** Goes to what a Check service row is about (spec 12.5). */
  const jump = ({ tab: to, itemId, slideId }: Jump) => {
    if (itemId) void act({ type: 'select_item', itemId })
    if (to === 'build') setBuildMode('item')
    setReveal(slideId ? { slideId, done: () => setReveal(null) } : null)
    setTab(to)
  }
  // The song being styled: the selected one, except while a new song is being pasted in Build.
  const styledItem = tab === 'build' && buildMode === 'new' ? null : view.selectedItemId
  return (
    <>
      <MediaDrop />
      <Toolbar audio={audio} view={view} tab={tab} setTab={setTab} lines={buildMode === 'new' ? lines : null} setLines={setLines} onStyle={toggleStyle}
        checking={checking} setChecking={(open) => (open ? openCheck() : setPanel(null))} onSettings={() => setSettings(true)} />
      {audio?.status === 'missing' && (
        <div className="banner panel" role="status" style={view.banner ? { marginTop: 'calc(var(--banner-height) + 8px)' } : undefined}>
          <strong>Sound output not found</strong>
          <span className="text">Sound is off. The screens keep playing. {audio.label} is not connected.</span>
          <button type="button" className="btn" onClick={() => {
            setTab('show')
            setPicking(true)
          }}>Choose output</button>
        </div>
      )}
      {view.banner && <Banner key={view.banner.screenId} view={view} banner={view.banner} review={() => setTab('screens')} />}
      {tab === 'screens' ? <Canvas view={view} managing /> : tab === 'build' ? (
        <Build
          styling={panel !== null}
          reveal={reveal}
          view={view}
          lines={lines}
          draft={draft}
          setDraft={setDraft}
          mode={buildMode}
          setMode={setBuildMode}
          onImport={() => setImporting(true)}
          draftSlide={(slideLines) => ({ kind: 'slide', lines: slideLines, opacity: 1, style: resolveStyle(view.serviceStyle ?? undefined, view.appStyle) })}
        />
      ) : (
        <>
          <div className="service-column">
            <ServiceOrder view={view} build={openBuild} />
            <Layers view={view} />
          </div>
          <MediaControls picking={picking} setPicking={setPicking} audio={audio} view={view} />
          <Canvas view={view} nextShaking={nextShaking} />
          <CueRail
            onEdit={(itemId) => setSlideTool({ kind: 'editor', itemId, slideId: view.onScreenItem === itemId ? view.onScreenSlide : null })}
            onSlideMenu={({ itemId, slideId }, x, y) => setSlideTool({ kind: 'menu', itemId, slideId, x, y })}
            view={view} railRef={observeRail} onPaste={() => openBuild('new')} />
        </>
      )}
      {slideTool && (
        <SlideTools tool={slideTool} view={view} setTool={setSlideTool}
          say={(text, undo) => setToast({ id: Date.now(), text, ...(undo && { undo }) })}
          onBuild={() => {
            // Next in the editor may have moved the selection to another item.
            void act({ type: 'select_item', itemId: slideTool.itemId })
            setSlideTool(null)
            openBuild('item')
          }} />
      )}
      {styling && (
        <StylePanel
          view={view}
          itemId={styledItem}
          previewLines={view.items.find((i) => i.id === styledItem)?.cues[0]?.lines ?? ['Amazing grace! How sweet the sound', 'That saved a wretch like me!']}
          onClose={() => setPanel(null)}
        />
      )}
      {checking && <CheckPanel view={view} audio={audio} jump={jump} toast={showToast} onClose={() => setPanel(null)} />}
      {settings && <Settings onClose={() => setSettings(false)} />}
      <SpellMenu />
      {importing && !view.review && <ImportBox reader={reader} onClose={() => setImporting(false)} />}
      {view.review && (
        <ReviewSheet
          key={view.review.id}
          view={view}
          doc={view.review.doc}
          onAdded={() => setBuildMode('item')}
          onSong={(title, lyrics) => {
            setDraft({ title, lyrics })
            openBuild('new')
          }}
        />
      )}
      {deck && <DeckSheet view={view} name={deck.name} bytes={deck.bytes} onClose={closeDeck} />}
      {toast && <Toast key={toast.id} text={toast.text} undo={toast.undo === true} />}
      {view.ask && <Ask key={view.ask.id} ask={view.ask} />}
    </>
  )
}
