import { useEffect, useState } from 'react'
import { fadeLevel, type AudioView } from '../../shared/audio'
import { clockText, positionAt } from '../../shared/media'
import type { MusicView } from '../../shared/view'
import { act, Popover } from './parts'
import './music.css'

/** Marks an audio cue as a music bed: it keeps playing while other cues are taken. */
export function MusicToggle({ itemId, slideId, on }: { itemId: string; slideId: string; on: boolean }) {
  return (
    <button type="button" className="btn music-toggle" aria-pressed={on}
      title="Repeats under your slides until you fade it out or stop it"
      onClick={() => void act({ type: 'set_cue_video', itemId, slideId, music: !on })}>
      {on && '✓ '}Keep playing across slides
    </button>
  )
}

/** The music bed's controls, in the toolbar so silence is one click away in every view. */
export function MusicBar({ music, audio }: { music: MusicView | null; audio: AudioView | null }) {
  const [open, setOpen] = useState(false)
  const [now, setNow] = useState(Date.now)
  const running = music !== null && !music.queued
  useEffect(() => {
    if (!running) return undefined
    const timer = setInterval(() => setNow(Date.now()), 250)
    return () => clearInterval(timer)
  }, [running])
  if (!music) return null
  const { itemId, slideId, title, duration, clock, queued, fadeAt, sound, volume } = music
  const position = positionAt(clock, duration, now)
  const fading = fadeAt !== undefined
  const problem = audio?.musicError ? 'This file can’t be played.'
    : audio && audio.status !== 'ok' ? (audio.status === 'missing' ? 'Sound output not found.' : 'Choose a sound output to hear music.') : null
  const state = queued ? 'Starts when you go live' : fading ? `Fading out · ${Math.round(fadeLevel(fadeAt, now) * 100)}%` : sound ? 'Playing · repeats' : 'Muted'
  const percent = Math.round(volume * 100)
  return (
    <div className="music-bar" role="group" aria-label="Music">
      <div className="anchor">
        <button type="button" className={`btn music-now ${problem ? 'warn' : ''}`} aria-haspopup="dialog" aria-expanded={open}
          aria-label={`Music · ${title}`} title={title} onClick={() => setOpen(!open)}>
          ♪ <span>{queued ? 'Queued' : `−${clockText(duration - position)}`}</span>
        </button>
        {open && (
          <Popover label="Music" className="right music" onClose={() => setOpen(false)}>
            <h3>{title}</h3>
            <span className="mute">{state}</span>
            {!queued && <span className="mono">{clockText(Math.floor(position))} of {clockText(duration)}</span>}
            <label className="music-volume">
              Volume
              <input type="range" aria-label="Music volume" value={percent}
                onChange={event => void act({ type: 'set_cue_video', itemId, slideId, volume: event.currentTarget.valueAsNumber / 100 })} />
              <span>{percent}%</span>
            </label>
            <button type="button" className="btn" aria-pressed={!sound}
              onClick={() => void act({ type: 'set_cue_video', itemId, slideId, sound: !sound })}>
              {sound ? 'Mute' : 'Unmute'}
            </button>
            {problem && <span className="warn-text" role="alert">{problem}</span>}
            <span className="mute small">Goes quiet under a video or audio cue with its own sound.</span>
          </Popover>
        )}
      </div>
      {!queued && (
        <button type="button" className="btn" onClick={() => void act({ type: fading ? 'keep_music' : 'fade_out_music' })}>
          {fading ? 'Keep playing' : 'Fade out'}
        </button>
      )}
      <button type="button" className="btn" title="Silence the music now" aria-label="Stop music" onClick={() => void act({ type: 'stop_music' })}>
        Stop
      </button>
    </div>
  )
}
