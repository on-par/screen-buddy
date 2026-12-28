import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { keyAction } from '../../shared/keys'
import { macroKey } from '../../shared/macro'
import { hint } from '../../shared/shortcuts'
import type { LinesPerSlide } from '../../shared/lyrics'
import type { Action, StyleScope } from '../../shared/model'
import { resolveStyle } from '../../shared/style'
import { Build, Lines, type Draft, type Reveal } from './Build'
import { StylePanel } from './StylePanel'
import type { ControlView, MenuTarget } from '../../shared/view'
import { slideMedia } from '../../shared/media'
import { SlideGrid } from './SlideGrid'
import { MediaBin } from './MediaBin'
import { BrandMark, GearIcon, MonitorIcon } from './icons'
import { McpSettings } from './McpSettings'
import { AssistantDock, AssistantToggle } from './assistant/AssistantDock'
import { WatchSettings } from './WatchSettings'
import { CheckButton, CheckPanel, GoLiveReminder, useGoLive, type Jump } from './CheckPanel'
import { runCheck } from './check'
import { Settings } from './Settings'
import { SpellMenu } from './spelling/SpellMenu'
import { Timers } from './Timers'
import { openShortcuts, ShortcutsHelp } from './ShortcutsHelp'
import { MusicBar } from './MusicBar'
import { StageMessage } from './StageMessage'
import { MacroStatus } from './Macros'
import { ScheduleBar } from './Schedule'
import { ServiceOrder } from './ServiceOrder'
import { Layers } from './Layers'
import { MediaDrop } from './MediaDrop'
import { SOUND_PROBLEM, type AudioView } from '../../shared/audio'
import { NowPlaying, RestartSound, SoundStatus, useAudioView } from './MediaControls'
import { act, Popover, useLiveConfirm, useShake } from './parts'
import { warn } from '../../shared/warn'
import { Canvas, ScreenMenu, ScreenStrip } from './Screens'
import { ImportBox, ReviewSheet, useNotesReader } from './NotesSheet'
import { Ask } from './Ask'
import { UpdateCard, useUpdates } from './UpdateCard'
import './show.css'
import { SlideTools, type SlideTool } from './SlideTools'
import { DeckSheet } from './DeckSheet'

type Tab = 'build' | 'show' | 'screens'
const soundOff = (audio: AudioView | null): audio is AudioView & { status: 'missing' | 'stopped' } => audio?.status === 'missing' || audio?.status === 'stopped'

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
      {tab === 'show' && <select className="btn transition" aria-label="Transition" title="How one slide changes to the next"
        value={view.transition.seconds} onChange={event => {
          // Let go of the keyboard, so Space and the arrows move slides again.
          event.currentTarget.blur()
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
      <AssistantToggle />
      <ShortcutsHelp />
      <button type="button" className="btn icon" aria-label="Settings" title={hint('settings')} aria-haspopup="dialog" onClick={onSettings}><GearIcon /></button>
      {soundOff(audio) && <span className="chip-warn" title={SOUND_PROBLEM[audio.status]}><span>{SOUND_PROBLEM[audio.status]}</span></span>}
      {view.lostChip && (
        <span className="chip-warn" role="status" title={view.lostChip}>
          <MonitorIcon size={14} />
          <span>{view.lostChip}</span>
        </span>
      )}
      <div className="anchor">
        {/* Keyed apart, so focus never passes from LIVE to Go Live: Enter after End show must not start the show again. */}
        {view.onAir ? (
          <button key="live" type="button" className="go-live on-air" title="End the show" onClick={() => setConfirming(true)}>
            <span className="dot" />
            LIVE
          </button>
        ) : (
          <button
            key="go-live"
            type="button"
            className="go-live"
            disabled={noScreens}
            title={noScreens ? 'Add a screen first' : 'Put this slide on every screen'}
            onClick={() => {
              setConfirming(false)
              goLive.press()
            }}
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

interface ToastState { id: number; text: string; undo?: boolean; saveFailed?: true }
/** How long a toast stays: longer when work is not saved yet. */
const TOAST_MS = 4000
const SAVE_FAILED_MS = 15_000

const fileCommand = (command: 'save' | 'saveAs' | 'retrySave' | 'open' | 'create') =>
  void window.files.command(command).catch((error: unknown) => warn('file-command', error))

function Toast({ toast: { text, undo, saveFailed }, close }: { toast: ToastState; close: () => void }) {
  const save = (command: 'retrySave' | 'saveAs') => {
    close()
    fileCommand(command)
  }
  return (
    <div className="toast panel" role="status">
      {text}
      {undo && <button type="button" className="btn" onClick={() => void act({ type: 'undo' })}>Undo</button>}
      {saveFailed && <>
        <button type="button" className="btn" onClick={() => save('retrySave')}>Try again</button>
        <button type="button" className="btn" onClick={() => save('saveAs')}>Save As…</button>
      </>}
    </div>
  )
}

export function App() {
  const audio = useAudioView()
  const [view, setView] = useState<ControlView | null>(null)
  const [toast, setToast] = useState<ToastState | null>(null)
  const [settings, setSettings] = useState(false)
  const [mediaOpen, setMediaOpen] = useState(false)
  const [request, liveConfirm] = useLiveConfirm(view)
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
  const [styleScope, setStyleScope] = useState<StyleScope | null>(null)
  const toggleStyle = useCallback(() => {
    setStyleScope(null)
    setPanel((open) => (open === 'style' ? null : 'style'))
  }, [])
  const [reveal, setReveal] = useState<Reveal | null>(null)
  // Another service may use the same ids: a slide draft belongs to the one it was opened in.
  const [openTool, setOpenTool] = useState<{ tool: SlideTool; documentId: number } | null>(null)
  const slideTool = openTool && openTool.documentId === view?.documentId ? openTool.tool : null
  const setSlideTool = (tool: SlideTool | null) => setOpenTool(tool && view && { tool, documentId: view.documentId })
  // Notes import (spec 9.1): the Import notes box, then the review sheet once main has the notes.
  const [importing, setImporting] = useState(false)
  const [find, setFind] = useState('')
  // Collapsed sections, by service: another service may use the same ids.
  const [collapsed, setCollapsed] = useState<{ documentId: number; ids: ReadonlySet<string> }>({ documentId: 0, ids: new Set() })
  const showToast = useCallback((text: string) => setToast({ id: Date.now(), text }), [])
  const updates = useUpdates(showToast)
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
  // The media bin sits under the slides, so opening it from the menu also brings up Show.
  const toggleMedia = useCallback(() => {
    setMediaOpen((open) => tab !== 'show' || !open)
    setTab('show')
  }, [tab])
  const menuOpen = useRef<(what: MenuTarget) => void>(() => undefined)
  useEffect(() => {
    menuOpen.current = (what) => {
      if (what === 'media') toggleMedia()
      else if (what === 'settings') setSettings(true)
      else openShortcuts()
    }
  }, [toggleMedia])
  useEffect(() => window.menu.onOpen((what) => menuOpen.current(what)), [])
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
      setToast({ id: Date.now(), text: notice.text, ...(notice.undo && { undo: true }), ...(notice.saveFailed && { saveFailed: true }) })
    }
  }, [view?.notice])

  useEffect(() => {
    if (!toast) return undefined
    const timer = setTimeout(() => setToast(null), toast.saveFailed ? SAVE_FAILED_MS : TOAST_MS)
    return () => clearTimeout(timer)
  }, [toast])


  // ⌘, opens Settings and ⇧⌘M the media bin, typing included; the app menu shows the same keys.
  useEffect(() => {
    const onMenuKey = (event: KeyboardEvent) => {
      if (!event.metaKey || event.altKey || event.ctrlKey || event.repeat || document.querySelector('[role="dialog"], dialog[open]')) return
      const what = event.key === ',' && !event.shiftKey ? 'settings' : event.key.toLowerCase() === 'm' && event.shiftKey ? 'media' : null
      if (!what) return
      event.preventDefault()
      menuOpen.current(what)
    }
    window.addEventListener('keydown', onMenuKey)
    return () => window.removeEventListener('keydown', onMenuKey)
  }, [])

  // ⌘S, ⇧⌘S, ⌘O and ⌘N work anywhere, typing included (13.11); main shows the pickers.
  useEffect(() => {
    const onFileKey = (event: KeyboardEvent) => {
      if (!event.metaKey || event.altKey || event.ctrlKey || event.repeat || document.querySelector('dialog[open]')) return
      const key = event.key.toLowerCase()
      const command = key === 's' ? (event.shiftKey ? 'saveAs' : 'save') : key === 'o' ? 'open' : key === 'n' ? 'create' : null
      if (!command) return
      event.preventDefault()
      fileCommand(command)
    }
    window.addEventListener('keydown', onFileKey)
    return () => window.removeEventListener('keydown', onFileKey)
  }, [])

  // ⇧⌘K opens the Check panel and looks again, typing included.
  useEffect(() => {
    const onPanelKey = (event: KeyboardEvent) => {
      if (!event.metaKey || event.altKey || event.ctrlKey || event.repeat || document.querySelector('[role="dialog"], dialog[open]')) return
      if (!event.shiftKey || event.key.toLowerCase() !== 'k') return
      event.preventDefault()
      openCheck()
    }
    window.addEventListener('keydown', onPanelKey)
    return () => window.removeEventListener('keydown', onPanelKey)
  }, [openCheck])

  // A layout effect, so a key always acts on the show as drawn: F2 right after a clear must restore, not clear again.
  useLayoutEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (!view || event.repeat) return
      // ⌘⇧I opens Import notes anywhere (spec 9.1).
      if (event.metaKey && event.shiftKey && event.key.toLowerCase() === 'i') {
        event.preventDefault()
        if (!view.review && !deck) setImporting(true)
        return
      }
      if (document.querySelector('[role="dialog"], dialog[open]')) return
      const target = event.target
      // Esc closes the style panel from inside its fields too, so nobody gets stuck in one.
      if (event.key === 'Escape' && panel === 'style' && target instanceof Element && target.closest('.style-panel')) {
        setPanel(null)
        return
      }
      // Typing never moves a cue (spec 15).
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
      // Space activates the focused Check, update or toast control without also advancing the show. A mouse click leaves none focused.
      if (event.key === ' ' && target instanceof HTMLButtonElement && target.closest('.side-panel, .check-button, .update-card, .toast')) return
      const action = keyAction(event, view.layers, tab === 'show' ? view.video : null, Date.now(), view.hold) ?? macroKey(event, view.macros)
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
  const jump = ({ tab: to, itemId, slideId, media, style, design }: Jump) => {
    if (media) setMediaOpen(true)
    if (style) {
      setStyleScope(style)
      setPanel('style')
    }
    if (design && itemId && slideId) setSlideTool({ kind: 'design', itemId, slideId })
    if (itemId) {
      setFind('') // Show goes to that item, not back to a search.
      void act({ type: 'select_item', itemId })
    }
    if (to === 'build') setBuildMode('item')
    setReveal(slideId && !design ? { slideId, done: () => setReveal(null) } : null)
    setTab(to)
  }
  // The song being styled: the selected one, except while a new song is being pasted in Build.
  const styledItem = tab === 'build' && buildMode === 'new' ? null : view.selectedItemId
  const change = (action: Action) => void act(action).then((result) => {
    if (!result?.ok) showToast(result?.error ?? 'Could not change the slide.')
  })
  // A slide on a live screen asks first; any other slide changes at once.
  const onSlide = ({ itemId, slideId }: { itemId: string; slideId: string }, question: string, apply: (asked: boolean) => void) => {
    if (view.onScreen?.itemId === itemId && view.onScreen.slideId === slideId) request(question, () => apply(view.onAir))
    else apply(false)
  }
  const putMedia = (cue: { itemId: string; slideId: string }, path: string) => {
    const file = view.media.find((m) => m.file.path === path)?.file
    if (file) onSlide(cue, `Put ${file.name} on the live slide?`, () =>
      change({ type: 'set_slide_background', ...cue, spec: slideMedia(file, view.defaultBackground.spec) }))
  }
  const clearMedia = (cue: { itemId: string; slideId: string }) =>
    onSlide(cue, 'Take the media off the live slide?', () => change({ type: 'set_slide_background', ...cue, spec: null }))
  return (
    <>
      <MediaDrop onSlide={onSlide} />
      <Toolbar audio={audio} view={view} tab={tab} setTab={setTab} lines={buildMode === 'new' ? lines : null} setLines={setLines} onStyle={toggleStyle}
        checking={checking} setChecking={(open) => (open ? openCheck() : setPanel(null))} onSettings={() => setSettings(true)} />
      {soundOff(audio) && (
        <div className="banner panel" role="status" style={view.banner ? { marginTop: 'calc(var(--banner-height) + 8px)' } : undefined}>
          <strong>{SOUND_PROBLEM[audio.status]}</strong>
          <span className="text">Sound is off. The screens keep playing.{audio.status === 'missing' && ` ${audio.label} is not connected.`}</span>
          {audio.status === 'stopped' ? <RestartSound /> : <button type="button" className="btn" onClick={() => setSettings(true)}>Choose output</button>}
        </div>
      )}
      {view.banner && <Banner key={view.banner.screenId} view={view} banner={view.banner} review={() => setTab('screens')} />}
      {tab === 'screens' ? <Canvas view={view} /> : tab === 'build' ? (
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
            <ServiceOrder view={view} build={openBuild} onThemes={() => setSlideTool({ kind: 'themes', itemId: null, slideIds: [] })} onBrowse={() => setFind('')}
              collapsed={collapsed.documentId === view.documentId ? collapsed.ids : new Set()}
              onCollapse={(groupId) => setCollapsed((now) => {
                const ids = new Set(now.documentId === view.documentId ? now.ids : [])
                if (!ids.delete(groupId)) ids.add(groupId)
                return { documentId: view.documentId, ids }
              })} />
            <Layers view={view} />
          </div>
          <main className={`show-main${view.banner || soundOff(audio) ? ' with-banner' : ''}${view.banner && soundOff(audio) ? ' two' : ''}`}>
            <SlideGrid view={view} find={find} setFind={setFind} nextShaking={nextShaking} mediaOpen={mediaOpen} onMedia={toggleMedia} putMedia={putMedia}
              clearMedia={clearMedia} onError={showToast} onThemes={(itemId) => setSlideTool({ kind: 'themes', itemId, slideIds: [] })} onEdit={(itemId) => setSlideTool({ kind: 'editor', itemId, slideId: view.onScreen?.itemId === itemId ? view.onScreen.slideId : null })}
              onSlideMenu={({ itemId, slideId }, x, y) => setSlideTool({ kind: 'menu', itemId, slideId, x, y })} onPaste={() => openBuild('new')} />
            <NowPlaying view={view} audio={audio} request={request} />
            {mediaOpen && <MediaBin view={view} request={request} onError={showToast} putMedia={putMedia} onClose={toggleMedia} />}
            <footer className="status-line">
              <ScreenStrip view={view} />
              <ScheduleBar view={view} />
              <SoundStatus audio={audio} onOpen={() => setSettings(true)} />
            </footer>
          </main>
        </>
      )}
      {settings && <Settings audio={audio} view={view} onClose={() => setSettings(false)} />}
      {liveConfirm}
      {slideTool && (
        <SlideTools tool={slideTool} view={view} setTool={setSlideTool}
          say={(text, undo) => setToast({ id: Date.now(), text, ...(undo && { undo }) })}
          onAdded={() => {
            // The new item is selected in main; open its slide to fill in the rest.
            window.buddy.view().then((next) => {
              setView(next)
              const slide = next.items.find((i) => i.id === next.selectedItemId)?.cues[0]
              if (next.selectedItemId && slide) setSlideTool({ kind: 'design', itemId: next.selectedItemId, slideId: slide.slideId })
            }, (error: unknown) => {
              warn('view', error)
              setSlideTool(null)
            })
          }}
          onBuild={() => {
            // Next in the editor may have moved the selection to another item.
            if ('itemId' in slideTool && slideTool.itemId) void act({ type: 'select_item', itemId: slideTool.itemId })
            setSlideTool(null)
            openBuild('item')
          }} />
      )}
      {styling && (
        <StylePanel
          view={view}
          itemId={styledItem}
          startScope={styleScope}
          previewLines={view.items.find((i) => i.id === styledItem)?.cues[0]?.lines ?? ['Amazing grace! How sweet the sound', 'That saved a wretch like me!']}
          onClose={() => setPanel(null)}
        />
      )}
      {checking && <CheckPanel view={view} audio={audio} jump={jump} toast={showToast} onClose={() => setPanel(null)} />}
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
      {view.macroRun && tab !== 'show' && <MacroStatus run={view.macroRun} floating />}
      <AssistantDock />
      {updates.card && <UpdateCard card={updates.card} onLater={updates.later} />}
      {toast && <Toast key={toast.id} toast={toast} close={() => setToast(null)} />}
      {view.ask && <Ask key={view.ask.id} ask={view.ask} />}
    </>
  )
}
