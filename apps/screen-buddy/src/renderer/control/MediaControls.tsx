// Media and sound controls in the Layers dock (A2, A3, A4): Add media, the background for all songs, the live
// video's transport and the sound output. Thin: it renders views from main and sends actions.
import { useEffect, useState } from 'react'
import type { AudioView } from '../../shared/audio'
import { clockText, positionAt } from '../../shared/media'
import type { ActionResult } from '../../shared/model'
import type { ControlView, VideoView } from '../../shared/view'
import { warn } from '../../shared/warn'
import { act, Popover } from './parts'
import { media, mediaUsers } from './Preview'
import './media.css'

const ask = (where: string, call: () => Promise<ActionResult>): Promise<ActionResult | null> =>
  call().catch((error: unknown) => {
    warn(where, error)
    return null
  })

function useAudioView(): AudioView | null {
  const [view, setView] = useState<AudioView | null>(null)
  useEffect(() => {
    window.media.onAudioView(setView)
    void window.media.audioView().then(setView, (error: unknown) => warn('audio-view', error))
  }, [])
  return view
}

/** Ticks while a video is live so the time remaining counts down. */
function useNow(active: boolean): number {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    if (!active) return undefined
    const timer = setInterval(() => setNow(Date.now()), 250)
    return () => clearInterval(timer)
  }, [active])
  return now
}

function Transport({ video, audio }: { video: VideoView; audio: AudioView | null }) {
  const now = useNow(true)
  // Keep the live video loaded in this window too: its state here tells us if it is loading or failed.
  useEffect(() => {
    const path = decodeURIComponent(video.url.replace(/^sb-media:\/\/file\//, ''))
    const user = {
      snapshot: {
        layers: [{ kind: 'media' as const, media: { type: 'file' as const, path, kind: 'video' as const, name: video.title }, opacity: 1, clock: video.clock }],
        transition: { kind: 'cut' as const },
        at: 0,
      },
    }
    mediaUsers.add(user)
    return () => {
      mediaUsers.delete(user)
    }
  }, [video])
  const path = decodeURIComponent(video.url.replace(/^sb-media:\/\/file\//, ''))
  const status = media.status({ type: 'file', path, kind: 'video', name: video.title }, now)
  const position = positionAt(video.clock, video.duration, now)
  const ended = position >= video.duration
  const tag = status === 'error' ? 'ERROR' : status === 'loading' ? 'LOADING' : ended ? 'ENDED' : video.clock.playing ? 'PLAYING' : 'PAUSED'
  const silent = video.sound && audio && audio.status !== 'ok' ? audio.status : null
  return (
    <section className="transport" aria-label="Video transport">
      <div className="transport-head">
        <strong>{video.title}</strong>
        <span className={`tag ${tag.toLowerCase()}`}>{tag}</span>
      </div>
      <div className="transport-time">
        <span className="remaining" aria-label="Time remaining">
          {position < video.duration ? '\u2212' : ''}
          {clockText(video.duration - position)}
        </span>
        <span className="mute mono">
          {clockText(position)} of {clockText(video.duration)}
        </span>
      </div>
      <progress max={video.duration || 1} value={position} />
      {status === 'error' ? (
        <div className="transport-row">
          <span className="warn-text">This video can't be loaded.</span>
          <button type="button" className="btn warn" onClick={() => void act({ type: 'restart_video' })}>Try again</button>
        </div>
      ) : (
        <div className="transport-row">
          <button
            type="button"
            className="btn"
            onClick={() => void act({ type: video.clock.playing && !ended ? 'pause_video' : 'play_video' })}
          >
            {video.clock.playing && !ended ? 'Pause' : 'Play'}
          </button>
          <button type="button" className="btn" onClick={() => void act({ type: 'restart_video' })}>Restart</button>
          <button
            type="button"
            className="btn"
            aria-pressed={video.sound}
            onClick={() => void act({ type: 'set_cue_video', itemId: video.itemId, slideId: video.slideId, sound: !video.sound })}
          >
            {video.sound ? 'Sound on' : 'Sound off'}
          </button>
        </div>
      )}
      {silent === 'missing' && <div className="warn-text">Sound output not found. The picture still plays.</div>}
      {silent === 'none' && <div className="warn-text">Choose a sound output. Cues stay silent until you pick one.</div>}
    </section>
  )
}

function SoundOutput({ audio }: { audio: AudioView | null }) {
  const [picking, setPicking] = useState(false)
  if (!audio) return null
  const text =
    audio.status === 'ok' ? `Sound: ${audio.label ?? ''}` : audio.status === 'missing' ? 'Sound output not found' : 'Choose a sound output'
  return (
    <div className="anchor">
      <button
        type="button"
        className={`btn sound ${audio.status === 'ok' ? '' : 'warn'}`}
        title={audio.status === 'missing' ? `${audio.label ?? ''} is not connected. Sound is off.` : undefined}
        onClick={() => setPicking(true)}
      >
        {text}
      </button>
      {picking && (
        <Popover onClose={() => setPicking(false)} label="Sound output">
          <h3>Sound output</h3>
          <span className="mute small">All cue sound plays here. Screens are always muted.</span>
          {audio.devices.map((d) => (
            <button
              key={d.deviceId}
              type="button"
              className="row"
              aria-pressed={d.selected}
              onClick={() => {
                setPicking(false)
                void ask('audio-choose', () => window.media.chooseAudio(d.deviceId))
              }}
            >
              <span>{d.label || 'Unnamed output'}</span>
              <small>{d.selected ? 'Selected' : ''}</small>
            </button>
          ))}
          {audio.status === 'missing' && (
            <div className="row" aria-disabled="true">
              <span>{audio.label}</span>
              <small className="warn-text">Not found</small>
            </div>
          )}
          {!audio.devices.length && <span className="mute">No sound outputs found.</span>}
          {audio.devices.some((d) => /dante/i.test(d.label)) && (
            <span className="mute small">If you use Dante: match the sample rate in Dante Controller.</span>
          )}
        </Popover>
      )}
    </div>
  )
}

function BackgroundPicker({ onError }: { onError: (text: string) => void }) {
  const [open, setOpen] = useState(false)
  const pick = (action: Parameters<typeof act>[0]) => {
    setOpen(false)
    void act(action)
  }
  return (
    <div className="anchor">
      <button type="button" className="btn" onClick={() => setOpen(true)}>Background…</button>
      {open && (
        <Popover onClose={() => setOpen(false)} label="Background for all songs">
          <h3>Background for all songs</h3>
          <button
            type="button"
            className="row"
            onClick={() => {
              setOpen(false)
              void ask('media-background', () => window.media.background()).then((r) => r && !r.ok && onError(r.error))
            }}
          >
            <span>Video or image…</span>
            <small>Loops, muted</small>
          </button>
          <button
            type="button"
            className="row"
            onClick={() => pick({ type: 'set_default_background', spec: { media: { type: 'media', ref: { type: 'builtin', id: 'aurora' } }, dim: 0 } })}
          >
            <span>Aurora</span>
            <small>Built-in</small>
          </button>
          <button
            type="button"
            className="row"
            onClick={() => pick({ type: 'set_default_background', spec: { media: { type: 'color', value: '#0b0c10' }, dim: 0 } })}
          >
            <span>Plain dark</span>
            <small>Color</small>
          </button>
          <button type="button" className="row" onClick={() => pick({ type: 'set_default_background', spec: null })}>
            <span>None</span>
            <small>Songs keep their own</small>
          </button>
        </Popover>
      )}
    </div>
  )
}

export function MediaControls({ view }: { view: ControlView }) {
  const audio = useAudioView()
  const [error, setError] = useState<string | null>(null)
  useEffect(() => {
    if (!error) return undefined
    const timer = setTimeout(() => setError(null), 6000)
    return () => clearTimeout(timer)
  }, [error])
  return (
    <aside className="media-controls glass" aria-label="Media and sound">
      <h2>Media</h2>
      {view.video && <Transport video={view.video} audio={audio} />}
      <div className="media-row">
        <button
          type="button"
          className="btn"
          onClick={() => void ask('media-add', () => window.media.add()).then((r) => r && !r.ok && setError(r.error))}
        >
          Add media…
        </button>
        <BackgroundPicker onError={setError} />
      </div>
      <SoundOutput audio={audio} />
      {error && (
        <div className="warn-text" role="alert">
          {error}
        </div>
      )}
    </aside>
  )
}
