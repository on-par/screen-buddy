// The hidden audio window (G10): the only place sound plays. It follows main's plan (which file, which device,
// muted or not) on the same clock as the screens, reports the Mac's sound outputs, and probes imports (G7).
import { outputDevices } from '../../shared/audio'
import { playbackTarget } from '../../shared/media'
import { syncStep } from '../../shared/playback'
import type { AudioPlan } from '../../shared/audio'

const warnCode = (where: string, error: unknown): void =>
  console.warn(`[screen-buddy] ${where} failed code=${error instanceof Error ? error.name : 'unknown'}`)

const sound = document.createElement('audio')
sound.addEventListener('error', () => {
  const url = sound.getAttribute('src')
  if (!url) return
  console.warn(`[screen-buddy] audio-cue failed code=${sound.error?.code ?? 'UNKNOWN'}`)
  window.audio.failed(url)
})
sound.preload = 'auto'
sound.muted = true
let plan: AudioPlan = { cue: null, sinkId: null, muted: true }
let sink: string | null = null
let available = new Set<string>()
let scan = 0
let switching = false
/** The device last asked for: asked once per plan or device change, so a failure warns once, not every tick. */
let asked: string | null = null

function follow(): void {
  const { cue } = plan
  const connected = plan.sinkId && available.has(plan.sinkId)
  sound.muted = plan.muted || !connected || plan.sinkId !== sink || switching
  if (plan.sinkId && connected && plan.sinkId !== sink && plan.sinkId !== asked && !switching) {
    switching = true
    const wanted = plan.sinkId
    asked = wanted
    sound.setSinkId(wanted).then(
      () => {
        switching = false
        sink = available.has(wanted) ? wanted : null
        follow()
      },
      (error: unknown) => {
        switching = false
        sink = null
        warnCode('audio-sink', error)
        if (plan.cue && plan.sinkId === wanted) window.audio.failed(plan.cue.url)
      },
    )
  }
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
  const loop = cue.clock.playing && !!cue.clock.loop
  if (sound.loop !== loop) sound.loop = loop
  const target = playbackTarget(cue.clock, cue.duration, Date.now())
  const step = syncStep(sound.currentTime, target, cue.clock.playing, cue.duration, loop)
  if (step.seek !== null) sound.currentTime = step.seek
  sound.playbackRate = step.rate
  if (step.play && sound.paused) sound.play().catch((error: unknown) => warnCode('audio-play', error))
  else if (!step.play && !sound.paused) sound.pause()
}

window.audio.onPlan((next) => {
  if (sound.error && next.cue && next.cue.url === sound.getAttribute('src')) sound.load()
  plan = next
  asked = null
  follow()
})
// A hidden window gets no animation frames, so it keeps time with a short interval.
setInterval(follow, 50)

async function reportDevices(): Promise<void> {
  // Silence immediately, even if enumeration stalls or an older sink request finishes late.
  const revision = ++scan
  sound.muted = true
  available.clear()
  try {
    const devices = outputDevices(await navigator.mediaDevices.enumerateDevices())
    if (revision !== scan) return
    available = new Set(devices.map(d => d.deviceId))
    asked = null
    if (sink && !available.has(sink)) sink = null
    window.audio.devices(devices)
  } catch (error) {
    warnCode('audio-devices', error)
    if (revision !== scan) return
    sink = null
    window.audio.devices([])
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
  const element = document.createElement(kind)
  element.muted = true
  element.preload = 'auto'
  const controller = new AbortController()
  const options = { signal: controller.signal }
  const timer = setTimeout(() => finish({ ok: false, code: 'TIMEOUT' }), 10_000)
  const finish = (result: unknown) => {
    clearTimeout(timer)
    controller.abort()
    element.removeAttribute('src')
    element.load()
    done(result)
  }
  element.addEventListener('loadeddata', () => {
    const video = element instanceof HTMLVideoElement ? element : null
    finish({ ok: true, duration: element.duration, width: video?.videoWidth ?? 0, height: video?.videoHeight ?? 0 })
  }, options)
  element.addEventListener('error', () => {
    console.warn(`[screen-buddy] probe-${kind} failed code=${element.error?.code ?? 'unknown'}`)
    finish({ ok: false, code: `MEDIA_ERR_${element.error?.code ?? 0}` })
  }, options)
  element.src = url
})
