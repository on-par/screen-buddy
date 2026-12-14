import { useEffect, useRef, useState } from 'react'
import { keyAction } from '../../shared/keys'
import type { ControlView } from '../../shared/view'
import { CueRail } from './CueRail'
import { MonitorIcon } from './icons'
import { Layers } from './Layers'
import { MediaControls } from './MediaControls'
import { act, DisplayRows, Popover, useShake } from './parts'
import { Canvas } from './Screens'

function Toolbar({ view }: { view: ControlView }) {
  const [confirming, setConfirming] = useState(false)
  const noScreens = !view.screens.length
  return (
    <header className="toolbar glass">
      <div className="brand">
        <span className="orb" />
        Screen Buddy
      </div>
      <nav className="tabs" aria-label="Views">
        <button type="button" className="tab" aria-disabled="true">Build</button>
        <button type="button" className="tab" aria-current="page">Show</button>
        <button type="button" className="tab" aria-disabled="true">Screens</button>
      </nav>
      {view.lostChip && (
        <span className="chip-warn" role="status">
          <MonitorIcon size={14} />
          {view.lostChip}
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
            onClick={() => void act({ type: 'go_live' })}
          >
            Go Live
          </button>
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
function Banner({ view, banner }: { view: ControlView; banner: NonNullable<ControlView['banner']> }) {
  const [missing, setMissing] = useState<{ key: string; text: string } | null>(null)
  const [picking, setPicking] = useState(false)
  const [closed, setClosed] = useState<string | null>(null)
  const [shaking, shake] = useShake()
  const key = `${banner.title}|${banner.screenId}`
  if (closed === key) return null
  const reconnect = async () => {
    const result = await act({ type: 'reconnect', screenId: banner.screenId })
    if (result && !result.ok) {
      setMissing({ key, text: result.error })
      shake()
    }
  }
  return (
    <div className="banner glass" role="alert">
      <MonitorIcon size={18} />
      <div className="text">
        <strong>{missing?.key === key ? missing.text : banner.title}</strong> <span className="mute">{banner.detail}</span>
      </div>
      <button type="button" className={`btn warn${shaking ? ' shake' : ''}`} onClick={() => void reconnect()}>
        Reconnect
      </button>
      <div className="anchor">
        <button type="button" className="btn" onClick={() => setPicking(true)}>Pick another display</button>
        {picking && (
          <Popover onClose={() => setPicking(false)} label="Pick a display" className="right">
            <h3>Pick a display</h3>
            {view.displays.length ? (
              <DisplayRows
                displays={view.displays}
                onPick={(displayId) => {
                  setPicking(false)
                  void act({ type: 'assign_display', screenId: banner.screenId, displayId })
                }}
              />
            ) : (
              <span className="mute">No other display is connected.</span>
            )}
          </Popover>
        )}
      </div>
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

function Toast({ text }: { text: string }) {
  return (
    <div className="toast glass" role="status">
      {text}
    </div>
  )
}

export function App() {
  const [view, setView] = useState<ControlView | null>(null)
  const [toast, setToast] = useState<{ id: number; text: string } | null>(null)
  const [nextShaking, shakeNext] = useShake()
  const lastNotice = useRef<number | null>(null)

  useEffect(() => {
    window.buddy.onView(setView)
    void window.buddy.view().then(setView)
  }, [])

  // A new notice from the show (for example "Lobby is back.") shows as a toast.
  useEffect(() => {
    const notice = view?.notice
    if (notice && notice.id !== lastNotice.current) {
      lastNotice.current = notice.id
      setToast({ id: Date.now(), text: notice.text })
    }
  }, [view?.notice])

  useEffect(() => {
    if (!toast) return undefined
    const timer = setTimeout(() => setToast(null), 4000)
    return () => clearTimeout(timer)
  }, [toast])


  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (!view || event.repeat) return
      if (event.target instanceof HTMLInputElement) return
      const action = keyAction(event, view.layers)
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
  }, [view, shakeNext])

  if (!view) return null
  return (
    <>
      <Toolbar view={view} />
      {view.banner && <Banner view={view} banner={view.banner} />}
      <Layers view={view} />
      <MediaControls view={view} />
      <Canvas view={view} nextShaking={nextShaking} />
      <CueRail view={view} railRef={observeRail} />
      {toast && <Toast key={toast.id} text={toast.text} />}
    </>
  )
}
