// The hidden audio window (G10): the only place sound plays. It follows main's plan (which file, which device,
// muted or not) on the same clock as the screens, reports the Mac's sound outputs, and probes imports (G7).
import { outputDevices } from '../../shared/audio'
import { syncStep } from '../../shared/playback'
import type { AudioPlan } from '../../shared/audio'

const warnCode = (where: string, error: unknown): void =>
  console.warn(`[screen-buddy] ${where} failed code=${error instanceof Error ? error.name : 'unknown'}`)

const sound = document.createElement('audio')
sound.preload = 'auto'
sound.muted = true
let plan: AudioPlan = { cue: null, sinkId: null, muted: true }
let sink: string | null = null
let lost = false
/** The device last asked for: asked once per plan or device change, so a failure warns once, not every tick. */
let asked: string | null = null

function follow(): void {
  const { cue } = plan
  if (plan.sinkId && (plan.sinkId !== sink || lost) && plan.sinkId !== asked) {
    const wanted = plan.sinkId
    asked = wanted
    sound.setSinkId(wanted).then(
      () => {
        sink = wanted
        lost = false
        follow()
      },
      (error: unknown) => warnCode('audio-sink', error),
    )
  }
  // Missing or never chosen: silent, never the system default (Q-Y 3).
  sound.muted = plan.muted || !plan.sinkId || plan.sinkId !== sink || lost
  if (!cue) {
    if (sound.getAttribute('src')) {
      sound.pause()
      sound.removeAttribute('src')
      sound.load()
    }
    return
  }
  if (sound.getAttribute('src') !== cue.url) sound.src = cue.url
  sound.volume = cue.volume
  if (sound.readyState < HTMLMediaElement.HAVE_METADATA) return
  const target = cue.clock.playing ? (Date.now() - cue.clock.startAt) / 1000 : cue.clock.position
  const step = syncStep(sound.currentTime, target, cue.clock.playing, cue.duration)
  if (step.seek !== null) sound.currentTime = step.seek
  sound.playbackRate = step.rate
  if (step.play && sound.paused) sound.play().catch((error: unknown) => warnCode('audio-play', error))
  else if (!step.play && !sound.paused) sound.pause()
}

window.audio.onPlan((next) => {
  plan = next
  asked = null
  follow()
})
// A hidden window gets no animation frames, so it keeps time with a short interval.
setInterval(follow, 50)

async function reportDevices(): Promise<void> {
  try {
    const devices = outputDevices(await navigator.mediaDevices.enumerateDevices())
    asked = null
    // The device we play to is gone: go silent at once, before main answers (Q-Y 3).
    if (sink && !devices.some((d) => d.deviceId === sink)) {
      lost = true
      sound.muted = true
    }
    window.audio.devices(devices)
  } catch (error) {
    warnCode('audio-devices', error)
  }
}
navigator.mediaDevices.addEventListener('devicechange', () => void reportDevices())
void reportDevices()

// Import probe (G7): load the metadata and decode the first frame in a hidden element.
window.audio.onProbe(({ id, url, kind }) => {
  const done = (result: unknown) => window.audio.probed(id, result)
  if (kind === 'image') {
    const image = new Image()
    image.src = url
    image.decode().then(
      () => done({ ok: true, duration: null, width: image.naturalWidth, height: image.naturalHeight }),
      (error: unknown) => {
        warnCode('probe-image', error)
        done({ ok: false, code: 'DECODE' })
      },
    )
    return
  }
  const video = document.createElement('video')
  video.muted = true
  video.preload = 'auto'
  const timer = setTimeout(() => finish({ ok: false, code: 'TIMEOUT' }), 10_000)
  const finish = (result: unknown) => {
    clearTimeout(timer)
    video.removeAttribute('src')
    video.load()
    done(result)
  }
  video.addEventListener('loadeddata', () =>
    finish({ ok: true, duration: video.duration, width: video.videoWidth, height: video.videoHeight }),
  )
  video.addEventListener('error', () => {
    console.warn(`[screen-buddy] probe-video failed code=${video.error?.code ?? 'unknown'}`)
    finish({ ok: false, code: `MEDIA_ERR_${video.error?.code ?? 0}` })
  })
  video.src = url
})
