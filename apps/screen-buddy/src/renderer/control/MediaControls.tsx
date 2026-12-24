// Media and sound controls in the Layers dock (A2, A3, A4): Add media, the background for all songs, the live
// video's transport and the sound output. Thin: it renders views from main and sends actions.
import { useEffect, useState, type PointerEvent } from 'react'
import type { AudioView } from '../../shared/audio'
import { MusicToggle } from './MusicBar'
import { VideoEndPicker } from './VideoEndPicker'
import { clockText, positionAt } from '../../shared/media'
import type { ActionResult } from '../../shared/model'
import type { ControlView, VideoView } from '../../shared/view'
import { warn } from '../../shared/warn'
import { ToneButton } from './ToneButton'
import { act, Popover } from './parts'
import { media, mediaUsers } from './Preview'
import './media.css'
import { MediaDock } from './MediaDock'

const ask = (where: string, call: () => Promise<ActionResult>): Promise<ActionResult | null> =>
  call().catch((error: unknown) => {
    warn(where, error)
    return null
  })

export function useAudioView(): AudioView | null {
  const [view, setView] = useState<AudioView | null>(null)
  useEffect(() => {
    window.media.onAudioView(setView)
    void window.media.audioView().then(setView, (error: unknown) => warn('audio-view', error))
  }, [])
  return view
}

/** Ticks while a media cue is live so the time remaining counts down. */
function useNow(active: boolean): number {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    if (!active) return undefined
    const timer = setInterval(() => setNow(Date.now()), 250)
    return () => clearInterval(timer)
  }, [active])
  return now
}

function Volume({ label, value, change, disabled = false }: {
  label: string; value: number; change: (level: number) => void; disabled?: boolean
}) {
  const percent = Math.round(value * 100)
  return (
    <label className="volume">
      {label}
      <input type="range" aria-label={label} disabled={disabled} value={percent}
        onChange={event => change(event.currentTarget.valueAsNumber / 100)} />
      <span>{percent}%</span>
    </label>
  )
}

/** Preview the destination locally. Only release seeks the live outputs. */
function Timeline({ video, position, disabled }: { video: VideoView; position: number; disabled: boolean }) {
  const [preview, setPreview] = useState<number | null>(null)
  const [error, setError] = useState('')
  const { duration, itemId, slideId } = video
  const shown = preview ?? position
  const elapsed = clockText(shown >= duration ? duration : Math.floor(shown))
  const remaining = clockText(duration - shown)
  function atPointer(event: PointerEvent<HTMLInputElement>) {
    const { left, width } = event.currentTarget.getBoundingClientRect()
    return Math.min(1, Math.max(0, (event.clientX - left) / width)) * duration
  }
  async function seek(seconds: number) {
    const result = await act({ type: 'seek_video', itemId, slideId, seconds })
    setError(result?.ok ? '' : result?.error ?? 'Could not seek.')
  }
  return (
    <div className="timeline" data-preview={preview !== null}>
      <div className="transport-time">
        <span className="remaining" aria-label="Time remaining">
          {shown < duration ? '−' : ''}{remaining}
        </span>
        <span className="mute mono">{elapsed} of {clockText(duration)}</span>
      </div>
      <input type="range" aria-label={video.audioOnly ? 'Seek audio' : 'Seek video'}
        aria-valuetext={`${elapsed} elapsed, ${remaining} remaining`}
        title="Drag to seek on release" min={0} max={duration} step="any" value={shown}
        disabled={disabled || duration <= 0}
        style={{ backgroundSize: `${duration ? 100 * shown / duration : 0}% 4px, 100% 4px` }}
        onPointerDown={event => {
          if (event.button !== 0 || !event.isPrimary) return
          // Own the drag so Escape can abandon it without the browser firing a final seek.
          event.preventDefault()
          event.currentTarget.focus()
          event.currentTarget.setPointerCapture(event.pointerId)
          setPreview(atPointer(event))
        }}
        onPointerMove={event => {
          if (preview !== null && event.isPrimary) setPreview(atPointer(event))
        }}
        onChange={event => void seek(event.currentTarget.valueAsNumber)}
        onPointerUp={event => {
          if (preview !== null && event.isPrimary) void seek(atPointer(event))
          setPreview(null)
        }}
        onPointerCancel={() => setPreview(null)}
        onLostPointerCapture={() => setPreview(null)}
        onBlur={() => setPreview(null)}
        onKeyDown={event => {
          if (preview !== null) {
            event.stopPropagation()
            event.preventDefault()
            if (event.key === 'Escape') setPreview(null)
          } else if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
            event.stopPropagation()
            event.preventDefault()
            const jump = event.shiftKey ? 5 : 1
            void seek(position + (event.key === 'ArrowLeft' ? -jump : jump))
          }
        }} />
      {error && <span className="warn-text" role="alert">{error}</span>}
    </div>
  )
}

function Transport({ video, audio, onAir, cleared }: { video: VideoView; audio: AudioView | null; onAir: boolean; cleared: boolean }) {
  const now = useNow(true)
  const path = decodeURIComponent(video.url.replace(/^sb-media:\/\/file\//, ''))
  // Keep the live video loaded in this window too: its state here tells us if it is loading or failed.
  useEffect(() => {
    if (video.audioOnly) return undefined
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
  }, [path, video])
  const status = video.audioOnly ? (audio?.audioError ? 'error' : 'ready')
    : media.status({ type: 'file', path, kind: 'video', name: video.title }, now)
  const position = positionAt(video.clock, video.duration, now)
  const ended = position >= video.duration
  const standby = video.audioOnly && !onAir
  const active = video.queued || (video.clock.playing && !ended)
  const tag = video.queued ? 'QUEUED' : status === 'error' ? 'ERROR' : status === 'loading' ? 'LOADING' : ended ? 'ENDED' : video.clock.playing ? 'PLAYING' : 'PAUSED'
  const silent = video.sound && audio && audio.status !== 'ok' ? audio.status : null
  return (
    <section className="transport" aria-label={video.audioOnly ? 'Audio transport' : 'Video transport'}>
      <div className="transport-head">
        <strong>{video.title}</strong>
        <span className={`tag ${tag.toLowerCase()}`}>{tag}</span>
      </div>
      <Timeline video={video} position={position} disabled={status === 'error'} />
      {cleared && <button type="button" className="btn warn" onClick={() => void act({ type: 'restore_layer', layer: 'slide' })}>
        Restore {video.audioOnly ? 'audio' : 'video'} cue
      </button>}
      {status === 'error' ? (
        <div className="transport-row">
          <span className="warn-text">This {video.audioOnly ? 'audio file' : 'video'} can't be loaded.</span>
          <button type="button" className="btn warn" onClick={() => void act({ type: 'restart_video' })}>Try again</button>
        </div>
      ) : (
        <div className="transport-row">
          <button
            type="button"
            className="btn"
            disabled={cleared && video.audioOnly}
            onClick={() => void act({ type: active ? 'pause_video' : 'play_video' })}
          >
            {standby ? video.queued ? 'Unqueue' : 'Queue' : active ? 'Pause' : 'Play'}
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
      {!video.audioOnly && <VideoEndPicker itemId={video.itemId} slideId={video.slideId} end={video.end ?? 'hold'} />}
      {video.audioOnly && <MusicToggle itemId={video.itemId} slideId={video.slideId} on={video.music === true} />}
      <Volume label="Volume" value={video.volume} change={volume =>
        void act({ type: 'set_cue_video', itemId: video.itemId, slideId: video.slideId, volume })} />
      {standby && <span className="small mute">{video.queued ? 'Audio starts at this position when you go live.' : 'Queue to start audio when you go live.'}</span>}
      <span className="small mute">K {standby ? 'Queue/unqueue' : 'Play/pause'} · R Restart · M Sound</span>
      <span className="small mute">⇧← / ⇧→ Jump 5 seconds</span>
      {silent === 'missing' && <div className="warn-text">Sound output not found. {video.audioOnly ? 'Choose another output.' : 'The picture still plays.'}</div>}
      {silent === 'none' && <div className="warn-text">Choose a sound output. Cues stay silent until you pick one.</div>}
    </section>
  )
}

type Picker = { picking: boolean; setPicking: (open: boolean) => void }

function SoundOutput({ audio, picking, setPicking, live }: Picker & { audio: AudioView | null; live: boolean }) {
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
          <Volume label="Master volume" value={audio.masterVolume} disabled={audio.status === 'none'}
            change={level => void ask('master-volume', () => window.media.masterVolume(level))} />
          <ToneButton audio={audio} live={live} />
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

type RequestChange = (description: string, apply: () => void) => void

export function MediaControls({ view, audio, ...picker }: Picker & { view: ControlView; audio: AudioView | null }) {
  const context = JSON.stringify([view.onAir, view.live, view.selectedItemId])
  const [pending, setPending] = useState<{ context: string; description: string; apply(): void } | null>(null)
  const request: RequestChange = (description, apply) => {
    if (view.onAir) setPending({ context, description, apply })
    else apply()
  }
  const song = view.items.find(item => item.id === view.selectedItemId && item.kind === 'song')?.id
  const cue = view.mediaCue
  const [error, setError] = useState<string | null>(null)
  useEffect(() => {
    if (!error) return undefined
    const timer = setTimeout(() => setError(null), 6000)
    return () => clearTimeout(timer)
  }, [error])
  return (
    <aside className="media-controls panel" aria-label="Media and sound">
      <h2>Media</h2>
      {pending?.context === context && <Popover label="Change live screen" onClose={() => setPending(null)}>
        <h3>{pending.description}</h3>
        <div className="media-row">
          <button type="button" className="btn" onClick={() => setPending(null)}>Cancel</button>
          <button type="button" className="btn destructive" onClick={() => { setPending(null); pending.apply() }}>Apply live</button>
        </div>
      </Popover>}
      {cue && !view.video?.audioOnly && <div className="media-row" role="group" aria-label="Picture size">
        {(['fit', 'fill'] as const).map(fit => (
          <button key={fit} type="button" className="btn" aria-pressed={cue.fit === fit}
            onClick={() => cue.fit !== fit && request(fit === 'fill' ? 'Crop to fill the screen?' : 'Show the whole picture?',
              () => void act({ type: 'set_cue_video', ...cue, fit }))}>
            {fit === 'fit' ? 'Fit' : 'Fill'}
          </button>
        ))}
      </div>}
      {view.video && <Transport key={JSON.stringify([view.video.itemId, view.video.slideId])} video={view.video} audio={audio}
        onAir={view.onAir} cleared={view.layers.some(layer => layer.kind === 'slide' && layer.cleared)} />}
      <SoundOutput live={view.onAir} audio={audio} {...picker} />
      {error && (
        <div className="warn-text" role="alert">
          {error}
        </div>
      )}
      <MediaDock key={song} view={view} request={request} onError={setError} />
    </aside>
  )
}
