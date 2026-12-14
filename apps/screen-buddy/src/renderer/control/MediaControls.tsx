// Media and sound controls in the Layers dock (A2, A3, A4): Add media, the background for all songs, the live
// video's transport and the sound output. Thin: it renders views from main and sends actions.
import { useEffect, useState } from 'react'
import type { AudioView } from '../../shared/audio'
import { clockText, positionAt, type BackgroundSpec } from '../../shared/media'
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

export function useAudioView(): AudioView | null {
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
      <Volume label="Volume" value={video.volume} change={volume =>
        void act({ type: 'set_cue_video', itemId: video.itemId, slideId: video.slideId, volume })} />
      <span className="small mute">K Play/pause · R Restart · M Sound</span>
      <span className="small mute">⇧← / ⇧→ Jump 5 seconds</span>
      {silent === 'missing' && <div className="warn-text">Sound output not found. The picture still plays.</div>}
      {silent === 'none' && <div className="warn-text">Choose a sound output. Cues stay silent until you pick one.</div>}
    </section>
  )
}

type Picker = { picking: boolean; setPicking: (open: boolean) => void }

function SoundOutput({ audio, picking, setPicking }: Picker & { audio: AudioView | null }) {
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

function BackgroundPicker({ song, request, live, onError }: {
  song: string | undefined; live: boolean; request: RequestChange; onError: (text: string) => void
}) {
  const [open, setOpen] = useState(false)
  const [own, setOwn] = useState(false)
  const itemId = own ? song : undefined
  const pick = (spec?: BackgroundSpec | null) => {
    setOpen(false)
    request('Change the background?', () => {
      const result = spec === undefined
        ? ask('media-background', () => window.media.background(itemId, live))
        : act(itemId ? { type: 'set_item_background', itemId, spec } : { type: 'set_default_background', spec })
      void result.then(r => r && !r.ok && onError(r.error))
    })
  }
  return (
    <div className="anchor">
      <button type="button" className="btn" onClick={() => setOpen(true)}>Background…</button>
      {open && (
        <Popover onClose={() => setOpen(false)} label="Background">
          <h3>Background</h3>
          {song && <div className="media-row">
            <button type="button" className="btn" aria-pressed={!own} onClick={() => setOwn(false)}>All songs</button>
            <button type="button" className="btn" aria-pressed={own} onClick={() => setOwn(true)}>This song</button>
          </div>}
          <button type="button" className="row" onClick={() => pick()}>Video or image… <small>Loops, muted</small></button>
          <button type="button" className="row" onClick={() => pick({ media: { type: 'media', ref: { type: 'builtin', id: 'aurora' } }, dim: 0 })}>Aurora</button>
          <button type="button" className="row" onClick={() => pick({ media: { type: 'color', value: '#0b0c10' }, dim: 0 })}>Plain dark</button>
          <button type="button" className="row" onClick={() => pick(null)}>{itemId ? 'Use default' : 'None'}</button>
        </Popover>
      )}
    </div>
  )
}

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
    <aside className="media-controls glass" aria-label="Media and sound">
      <h2>Media</h2>
      {pending?.context === context && <Popover label="Change live screen" onClose={() => setPending(null)}>
        <h3>{pending.description}</h3>
        <div className="media-row">
          <button type="button" className="btn" onClick={() => setPending(null)}>Cancel</button>
          <button type="button" className="btn destructive" onClick={() => { setPending(null); pending.apply() }}>Apply live</button>
        </div>
      </Popover>}
      {cue && <div className="media-row" role="group" aria-label="Picture size">
        {(['fit', 'fill'] as const).map(fit => (
          <button key={fit} type="button" className="btn" aria-pressed={cue.fit === fit}
            onClick={() => cue.fit !== fit && request(fit === 'fill' ? 'Crop to fill the screen?' : 'Show the whole picture?',
              () => void act({ type: 'set_cue_video', ...cue, fit }))}>
            {fit === 'fit' ? 'Fit' : 'Fill'}
          </button>
        ))}
      </div>}
      {view.video && <Transport video={view.video} audio={audio} />}
      <div className="media-row">
        <button
          type="button"
          className="btn"
          onClick={() => void ask('media-add', () => window.media.add()).then((r) => r && !r.ok && setError(r.error))}
        >
          Add media…
        </button>
        <BackgroundPicker live={view.onAir} key={song} song={song} request={request} onError={setError} />
      </div>
      <SoundOutput audio={audio} {...picker} />
      {error && (
        <div className="warn-text" role="alert">
          {error}
        </div>
      )}
    </aside>
  )
}
