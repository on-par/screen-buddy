import { STARTER_THEMES } from '../shared/design'
import type { Author } from './unverified'
import { FADE_OUT_MS } from '../shared/audio'
import type { ActionResult, Overlay, Rect, Service, Snapshot } from '../shared/model'
import type { LyricStyle } from '../shared/style'
import type { ControlView } from '../shared/view'
import { warn } from '../shared/warn'
import { stepCue } from './cues'
import { startItemId } from './groups'
import { endOfCue } from './media/media-show'
import { isMacroInput, type MacroRehearsal } from '../shared/macro'
import type { ScheduleRehearsal } from '../shared/schedule'
import { nextDueAt, ScheduleDue, scheduleWaits } from './schedule'
import { MacroDue, MediaEnded, TimerFinished } from './macros'
import type { DisplayProvider } from './displays'
import { apply, HideLowerThird, initialState, rehearseMacro, rehearseSchedule, statusOf, syncWorld, withNotice, type OpenFile, type ShowState, type World } from './show'
import { retry } from './retry'
import { snapshotOf } from './snapshot'
import { screenSnapshot } from './stage'
import { withHold } from './hold'
import { buildView } from './view'

/** Where a screen's output window goes. `covers` means a borderless window over the whole display. */
export interface Placement {
  screenId: string
  /** The display it covers; null for a window on the operator's Mac. */
  displayId: string | null
  bounds: Rect
  covers: boolean
}

export interface OutputWindow {
  /** A native window that will report readiness asynchronously. */
  opening?: boolean
  show(snapshot: Snapshot): void
  close(): void
}

export interface OutputWindows {
  /** `crashed`: its page died, and a new window may well work. `failed`: the page did not load. */
  open(placement: Placement, notify: (event: 'ready' | 'closed' | 'failed' | 'crashed') => void): OutputWindow
}

/** The control window, as far as the show needs it: where it is, and putting it back. A BrowserWindow fits. */
export interface ControlWindow {
  getBounds(): Rect
  setBounds(bounds: Rect): void
}

export interface Show {
  /** Takes anything: a malformed action is answered, not trusted. */
  /** `by` is who asks; anything but the assistant's door is the operator. */
  act(action: unknown, by?: Author): ActionResult
  view(): ControlView
  /** The show as it is now, for main's own media and audio doors. */
  state(): ShowState
  /** What a macro, saved or not, would do now, without doing it. Null when it is not a macro. */
  rehearse(macro: unknown): MacroRehearsal | null
  /** One day's schedule (null: the next day that has one) on a copy of the show, by a clock of its own. */
  rehearseDay(date: string | null): ScheduleRehearsal
  /**
   * Call on the control window's 'moved' event. A drag onto a live output's display snaps the window back
   * to where it last was; any other move makes its new display the operator display.
   */
  controlMoved(): void
  /**
   * File bookkeeping only, never show content: which file the service belongs to, the recent list, the templates, the logo and
   * the schedule's history kept from last time, the question the control window asks and a toast about saving (service-session.ts). Content changes go through `act`.
   */
  setFile(patch: Partial<Pick<ShowState, 'file' | 'recent' | 'templates' | 'ask' | 'notice' | 'logo' | 'scheduleLog'>>): void
  /** Calls `listener` after every change. Returns an unsubscribe. */
  onChange(listener: () => void): () => void
  stop(): void
}

/** How soon a clock that jumped, or a Mac that woke, is noticed. */
const SCHEDULE_LOOK_MS = 5000
const WINDOWED = { width: 960, height: 540 }

/** A "Window on this Mac" screen: a centred window on the operator's display. */
function windowBounds(world: World): Rect {
  const operator = world.displays.find((d) => d.id === world.operatorId)?.bounds ?? { x: 0, y: 0, ...WINDOWED }
  return {
    x: operator.x + Math.round((operator.width - WINDOWED.width) / 2),
    y: operator.y + Math.round((operator.height - WINDOWED.height) / 2),
    ...WINDOWED,
  }
}

/** One placement per screen that is live, or would be if its window worked: on its display, or as a window. */
function placements(state: ShowState): Placement[] {
  return state.screens.flatMap((screen): Placement[] => {
    const status = statusOf(screen, state)
    if (status !== 'live' && status !== 'opening' && status !== 'error') return []
    if (screen.target.type === 'window') {
      return [{ screenId: screen.id, displayId: null, bounds: windowBounds(state.world), covers: false }]
    }
    const { id } = screen.target.displayKey
    const display = state.world.displays.find((d) => d.id === id)
    return display ? [{ screenId: screen.id, displayId: id, bounds: display.bounds, covers: true }] : []
  })
}

/** An open output stays put unless its display or that display's bounds change. A window stays where it opened. */
const samePlace = (a: Placement, b: Placement): boolean =>
  a.displayId === b.displayId && (a.displayId === null || JSON.stringify(a.bounds) === JSON.stringify(b.bounds))

/**
 * Runs the show: owns the state, applies actions, and keeps exactly one output window per live screen
 * on the right display as displays come and go (spec 13.4, 14.2). Every output gets the current snapshot.
 * The operator display is the one the control window is on.
 */
export function runShow(
  displays: DisplayProvider,
  windows: OutputWindows,
  control: ControlWindow,
  service: Service,
  now: () => number = Date.now,
  appStyle: LyricStyle = {},
  screens: ShowState['screens'] = [],
  library: ShowState['library'] = [],
  openFile?: OpenFile,
  lowerThirds: ShowState['lowerThirds'] = [],
  themes: ShowState['themes'] = STARTER_THEMES,
): Show {
  const world = (): World => ({ displays: displays.list(), operatorId: displays.displayAt(control.getBounds()) })
  const clockOffset = now === Date.now ? 0 : now() - Date.now()
  const current = world()
  let state = syncWorld(initialState(service, current, now(), appStyle, screens, library, lowerThirds, themes), current, now())
  // Where the control window last was on a display it may be on, and that display.
  let lastGood = { bounds: control.getBounds(), displayId: state.world.operatorId }
  const open = new Map<string, { placement: Placement; window: OutputWindow; sent: string; ready?: boolean; timer?: ReturnType<typeof setTimeout> }>()
  // Dead windows of crashed pages: black, over the display until a new one draws, so the room never sees the Mac's desktop.
  const covers = new Map<string, { placement: Placement; window: OutputWindow }>()
  // Screens whose page crashed and that open again by themselves. While one waits for its next try only its cover is up.
  const crashes = new Map<string, ReturnType<typeof retry>>()
  const listeners = new Set<() => void>()

  const setOutputStatus = (screenId: string, status: 'opening' | 'error' | 'live') => {
    const outputStatus = { ...state.outputStatus }
    if (status === 'live') delete outputStatus[screenId]
    else outputStatus[screenId] = status
    state = { ...state, outputStatus }
  }
  const changed = () => {
    for (const listener of listeners) listener()
  }

  const close = (screenId: string) => {
    const output = open.get(screenId)
    if (!output) return
    open.delete(screenId)
    clearTimeout(output.timer)
    output.window.close()
  }

  const uncover = (screenId: string) => {
    const cover = covers.get(screenId)
    covers.delete(screenId)
    cover?.window.close()
  }

  const forgetCrash = (screenId: string) => {
    crashes.get(screenId)?.stop()
    crashes.delete(screenId)
  }
  /** Plans a new window for a screen whose page crashed. False when it has crashed too often: Try again starts over. */
  const reopen = (screenId: string): boolean => {
    const crash = crashes.get(screenId) ?? retry(() => render())
    crashes.set(screenId, crash)
    if (crash.crashed()) return true
    forgetCrash(screenId)
    return false
  }

  const send = (placement: Placement, snapshot: Snapshot, sent: string) => {
    const { screenId } = placement
    const output = open.get(screenId)
    if (!output) {
      const notify = (event: 'ready' | 'closed' | 'failed' | 'crashed' | 'timeout') => {
        if (event === 'closed' && covers.get(screenId)?.placement === placement) covers.delete(screenId)
        const active = open.get(screenId)
        if (active?.placement !== placement) return
        clearTimeout(active.timer)
        if (event === 'ready') {
          active.ready = true
          uncover(screenId)
          setOutputStatus(screenId, 'live')
        } else {
          console.warn(`[screen-buddy] output ${screenId} failed code=${event}`)
          // One that never drew was never shown, so it covers nothing.
          if (event === 'crashed' && active.ready) {
            open.delete(screenId)
            covers.set(screenId, active)
          } else close(screenId)
          // A window that was to replace a crashed one and did not come up counts as another crash.
          const again = (event === 'crashed' || (crashes.has(screenId) && !active.ready)) && reopen(screenId)
          setOutputStatus(screenId, again ? 'opening' : 'error')
        }
        changed()
      }
      const window = windows.open(placement, notify)
      if (window.opening) {
        setOutputStatus(screenId, 'opening')
        const timer = setTimeout(() => notify('timeout'), 3000)
        open.set(screenId, { placement, window, sent, timer })
      } else open.set(screenId, { placement, window, sent })
      window.show(snapshot)
    } else if (output.sent !== sent) {
      output.window.show(snapshot)
      output.sent = sent
    }
  }

  // One deadline for the whole show. Pausing, seeking, clearing or replacing the cue cancels it.
  let deadline: ReturnType<typeof setTimeout> | undefined
  // The playback whose end has been dealt with: it stays on its last frame, and ends only once.
  let ended: ShowState['video'] = null
  const scheduleEnd = () => {
    clearTimeout(deadline)
    const { video } = state
    if (!video?.playing || !video.duration || video === ended || state.service.layers.some(layer => layer.kind === 'slide' && layer.cleared)) return
    if (endOfCue(state.service, video) === 'loop') return
    const remaining = video.startAt + video.duration * 1000 - now()
    deadline = setTimeout(() => {
      if (state.video !== video) return
      if (now() < video.startAt + video.duration * 1000) {
        scheduleEnd()
        return
      }
      ended = video
      act(new MediaEnded(video))
    }, Math.min(Math.ceil(remaining), 2_147_483_647))
  }

  // A faded-out bed is stopped, so it leaves the controls and cannot come back by itself.
  let fadeEnd: ReturnType<typeof setTimeout> | undefined
  const scheduleFadeEnd = () => {
    clearTimeout(fadeEnd)
    const fadeAt = state.music?.fadeAt
    if (fadeAt === undefined) return
    fadeEnd = setTimeout(() => {
      if (now() < fadeAt + FADE_OUT_MS) scheduleFadeEnd()
      else act({ type: 'stop_music' })
    }, fadeAt + FADE_OUT_MS - now())
  }

  // A timed lower third counts from when it shows, and again from Go Live. Clearing or replacing it cancels the wait.
  const showingLowerThird = () => {
    const layer = state.service.layers.find(l => l.kind === 'lowerThird')
    return { documentId: state.documentId, onAir: state.onAir, content: layer?.cleared ? null : layer?.content }
  }
  let hideTimer: ReturnType<typeof setTimeout> | undefined
  let timed = showingLowerThird()
  const scheduleHide = () => {
    const before = timed
    timed = showingLowerThird()
    const { documentId, onAir, content } = timed
    const opened = documentId !== before.documentId
    if (!opened && content === before.content && (before.onAir || !onAir)) return
    clearTimeout(hideTimer)
    // One that came with an opened service waits for Go Live, so opening a file never changes it.
    if (opened || !content?.hideAfter) return
    hideTimer = setTimeout(() => act(new HideLowerThird(content)), content.hideAfter * 1000)
  }

  // A Stage message with a time limit takes itself down. A newer message, or dismissing it, cancels that.
  let messageEnd: ReturnType<typeof setTimeout> | undefined
  const scheduleMessageEnd = () => {
    clearTimeout(messageEnd)
    const until = state.stageMessage?.until
    if (typeof until !== 'number') return
    messageEnd = setTimeout(() => {
      if (now() < until) scheduleMessageEnd()
      else act({ type: 'clear_stage_message' })
    }, Math.min(Math.max(0, Math.ceil(until - now())), 2_147_483_647))
  }

  // A countdown says so once when it reaches zero, hidden or not. One already past zero when it appears says nothing.
  let counting: Overlay | null = null
  let zero: ReturnType<typeof setTimeout> | undefined
  const scheduleZero = () => {
    const overlay = state.service.layers.find(l => l.kind === 'overlay')?.content ?? null
    if (overlay === counting) return
    clearTimeout(zero)
    counting = overlay
    if (overlay?.type !== 'countdown' || overlay.pausedAt !== undefined || overlay.endsAt <= now()) return
    const { endsAt } = overlay
    const wait = () => {
      zero = setTimeout(() => {
        if (now() < endsAt) wait()
        else act(new TimerFinished(overlay))
      }, Math.min(Math.ceil(endsAt - now()), 2_147_483_647))
    }
    wait()
  }

  // A macro goes on when its wait is over. Stopping it, or taking a slide, cancels that.
  let macroWait: ReturnType<typeof setTimeout> | undefined
  const scheduleMacro = () => {
    clearTimeout(macroWait)
    const { run } = state.macros
    if (!run) return
    macroWait = setTimeout(() => {
      if (now() < run.resumeAt) scheduleMacro()
      else act(new MacroDue(run))
    }, Math.max(0, Math.ceil(run.resumeAt - now())))
  }

  // The schedule goes by the wall clock, which can jump, and timers stop while the Mac sleeps: look at least every few seconds.
  let scheduled: ReturnType<typeof setTimeout> | undefined
  const watchSchedule = () => {
    clearTimeout(scheduled)
    const at = nextDueAt(state, now())
    if (at === null) return
    scheduled = setTimeout(() => {
      if (scheduleWaits(state, now())) act(new ScheduleDue(now()))
      else watchSchedule()
    }, Math.min(Math.max(0, at - now()), SCHEDULE_LOOK_MS))
  }

  const render = (): void => {
    scheduleEnd()
    watchSchedule()
    scheduleZero()
    scheduleMacro()
    scheduleFadeEnd()
    scheduleHide()
    scheduleMessageEnd()
    const places = new Map(placements(state).map((p) => [p.screenId, p]))
    for (const [screenId, cover] of covers) {
      const place = places.get(screenId)
      if (!place || !samePlace(place, cover.placement)) uncover(screenId)
    }
    const wanted = new Map([...places].filter(([screenId]) => state.outputStatus[screenId] !== 'error'))
    for (const [screenId, output] of open) {
      const placement = wanted.get(screenId)
      if (placement && samePlace(placement, output.placement)) continue
      close(screenId)
    }
    for (const screenId of crashes.keys()) if (!wanted.has(screenId)) forgetCrash(screenId)
    const full = withHold(snapshotOf(state.service, state.changedAt, state.appStyle, state.video, clockOffset), state)
    const next = stepCue(state.service, startItemId(state), 1)
    for (const [screenId, placement] of wanted) {
      const screen = state.screens.find(s => s.id === screenId)
      if (!screen || crashes.get(screenId)?.waiting()) continue
      const snapshot = screenSnapshot(state, full, next, screen)
      const sent = JSON.stringify(snapshot)
      try {
        send(placement, snapshot, sent)
      } catch (error) {
        warn(`output ${screenId}`, error)
        close(screenId)
        forgetCrash(screenId)
        setOutputStatus(screenId, 'error')
      }
    }
    changed()
  }

  const sync = (): void => {
    state = syncWorld(state, world(), now())
    render()
  }

  function take(action: unknown, by?: Author) {
    const result = apply(state, action, now(), openFile, by)
    if (result.state) state = result.state
    return result
  }

  function act(action: unknown, by?: Author): ActionResult {
    state = syncWorld(state, world(), now()) // a Reconnect looks at the displays as they are now
    const last = state.macros.log[0]?.id
    // What has come due happens before anything the operator does after it.
    if (!(action instanceof ScheduleDue) && scheduleWaits(state, now())) take(new ScheduleDue(now()))
    const result = take(action, by)
    const [run] = state.macros.log
    if (run && run.id !== last && run.status === 'failed') console.warn(`[screen-buddy] macro run ${run.id} failed code=MACRO_FAILED`)
    render()
    return result.ok ? { ok: true } : { ok: false, error: result.error, ...(result.detail !== undefined && { detail: result.detail }) }
  }

  const unsubscribe = displays.onChange(sync)
  return {
    act,
    setFile(patch) {
      state = { ...state, ...patch }
      render()
    },
    view: () => buildView(state, clockOffset, now()),
    state: () => state,
    rehearse: (macro) => (isMacroInput(macro) ? rehearseMacro(state, macro, now()) : null),
    rehearseDay: (date) => rehearseSchedule(state, date, now(), clockOffset),
    controlMoved() {
      const bounds = control.getBounds()
      const displayId = displays.displayAt(bounds)
      // When the display it was on has gone, the OS moved the window: no snap-back (spec 14.2.7 applies).
      const fromConnected = displays.list().some((d) => d.id === lastGood.displayId)
      const live = state.screens.find(
        (s) => s.target.type === 'display' && s.target.displayKey.id === displayId && (open.has(s.id) || covers.has(s.id)),
      )
      if (live && fromConnected) {
        control.setBounds(lastGood.bounds)
        state = withNotice(state, `${live.name} is live on that display.`)
        render()
        return
      }
      lastGood = { bounds, displayId }
      sync()
    },
    onChange(listener) {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    stop() {
      clearTimeout(deadline)
      clearTimeout(zero)
      clearTimeout(macroWait)
      clearTimeout(scheduled)
      clearTimeout(fadeEnd)
      clearTimeout(hideTimer)
      clearTimeout(messageEnd)
      unsubscribe()
      for (const screenId of crashes.keys()) forgetCrash(screenId)
      for (const screenId of open.keys()) close(screenId)
      for (const screenId of covers.keys()) uncover(screenId)
    },
  }
}
