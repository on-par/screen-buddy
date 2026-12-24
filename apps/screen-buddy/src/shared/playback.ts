// Playback decisions shared by the outputs, the control previews and the audio window (Beckett G8, G11, Q-X).
// Every window plays the same clock from main, so all of them make the same decisions here.

import type { Snapshot } from './model'

/** Drift limits (G11): nudge the rate past 40 ms, seek past 250 ms. */
export const NUDGE_SECONDS = 0.04
export const SEEK_SECONDS = 0.25
/** Starts are scheduled this far ahead so every window can start on the same time (G11). */
export const START_AHEAD_MS = 150
/** How long a take waits for a video that is not ready, keeping the screens as they are (Q-X 5). */
export const LOAD_WAIT_MS = 3000

export interface SyncStep {
  /** Seek here first, or null to leave the position alone. */
  seek: number | null
  rate: number
  play: boolean
}

/**
 * What an element at `current` seconds does to follow the clock at `target` seconds.
 * Before the scheduled start (target below 0) it waits at 0; at the end it stops.
 * In a loop the end and the start meet: an element that starts over just before the clock is a little ahead, not a pass behind.
 */
export function syncStep(current: number, target: number, playing: boolean, duration: number, loop = false): SyncStep {
  if (!playing || target < 0 || target >= duration) {
    const hold = Math.min(Math.max(target, 0), duration)
    return { seek: Math.abs(current - hold) > SEEK_SECONDS / 5 ? hold : null, rate: 1, play: false }
  }
  const apart = current - target
  const drift = loop && Math.abs(apart) > duration / 2 ? apart - Math.sign(apart) * duration : apart
  if (Math.abs(drift) > SEEK_SECONDS) return { seek: target, rate: 1, play: true }
  if (Math.abs(drift) > NUDGE_SECONDS) return { seek: null, rate: drift > 0 ? 0.97 : 1.03, play: true }
  return { seek: null, rate: 1, play: true }
}

/**
 * Seamless loop (G8): true when the frame just shown at `mediaTime` is the clip's last one, so the other
 * element (parked at 0) takes over before the next frame is due. The frame length comes from the last two frames.
 */
export function isLastFrame(mediaTime: number, previousMediaTime: number | null, duration: number): boolean {
  const step = previousMediaTime !== null && mediaTime > previousMediaTime ? mediaTime - previousMediaTime : 1 / 30
  return mediaTime + step * 1.5 >= duration
}

/**
 * A take of a video that is still loading (Q-X 5): keep the screens as they were ('hold') until it is ready,
 * for at most LOAD_WAIT_MS; then it is an error the operator can retry.
 */
export function loadStep(takenAt: number, now: number, ready: boolean, failed: boolean): 'hold' | 'show' | 'error' {
  if (ready) return 'show'
  if (failed || now - takenAt >= LOAD_WAIT_MS) return 'error'
  return 'hold'
}

/**
 * A screen that was Stage and is now Full never waits for a video: the frame it would hold has the private message
 * and notes on it (issue 17).
 */
export const leavesStage = (shown: Pick<Snapshot, 'stage'>, next: Pick<Snapshot, 'stage'>): boolean =>
  shown.stage !== undefined && next.stage === undefined
