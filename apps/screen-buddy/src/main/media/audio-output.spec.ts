import { describe, expect, it } from 'vitest'
import type { AudioChoice } from '../../shared/audio'
import type { Service } from '../../shared/model'
import { initialState, type ShowState } from '../show'
import { audioCue, audioMayUse, runAudio, type ChoiceStore } from './audio-output'
import { FakeAudioOutputs } from './fake-audio'

const speakers = { deviceId: 'spk', label: 'MacBook Pro Speakers' }
const dante = { deviceId: 'dvs-1', label: 'Dante Virtual Soundcard' }

function store(initial: AudioChoice | null = null): ChoiceStore & { saved: AudioChoice | null } {
  return {
    saved: initial,
    load() {
      return this.saved
    },
    save(choice) {
      this.saved = choice
    },
  }
}

describe('the sound output (A4, G10, Q-Y)', () => {
  it('on a fresh install chooses nothing and stays silent', () => {
    const audio = runAudio(new FakeAudioOutputs([speakers, dante]), store())
    expect(audio.view()).toEqual({
      masterVolume: 1,
      status: 'none',
      label: null,
      devices: [
        { ...speakers, selected: false },
        { ...dante, selected: false },
      ],
      notice: null,
    })
    expect(audio.route()).toEqual({ sinkId: null, muted: true })
  })

  it('plays to the chosen device and saves it with its name', () => {
    const prefs = store()
    const audio = runAudio(new FakeAudioOutputs([speakers, dante]), prefs)
    let changes = 0
    audio.onChange(() => (changes += 1))
    expect(audio.choose('dvs-1')).toEqual({ ok: true })
    expect(prefs.saved).toEqual({ deviceId: 'dvs-1', label: 'Dante Virtual Soundcard' })
    expect(audio.route()).toEqual({ sinkId: 'dvs-1', muted: false })
    expect(audio.view()).toMatchObject({ status: 'ok', label: 'Dante Virtual Soundcard' })
    expect(changes).toBe(1)
  })

  it('refuses a device that is not connected', () => {
    const prefs = store()
    const audio = runAudio(new FakeAudioOutputs([speakers]), prefs)
    expect(audio.choose('dvs-1')).toEqual({ ok: false, error: 'That sound output is not connected.' })
    expect(audio.choose(42)).toEqual({ ok: false, error: 'That sound output is not connected.' })
    expect(prefs.saved).toBeNull()
  })

  it('goes silent when the device disappears, never falls back to the default, and comes back by itself', () => {
    const devices = new FakeAudioOutputs([speakers, dante])
    const audio = runAudio(devices, store({ deviceId: 'dvs-1', label: 'Dante Virtual Soundcard' }))
    devices.set([speakers])
    expect(audio.route()).toEqual({ sinkId: null, muted: true })
    expect(audio.view()).toMatchObject({ status: 'missing', label: 'Dante Virtual Soundcard', notice: { id: 1, text: 'Sound output not found. Sound is off.' } })

    // It returns with a new id (replugged): found by name.
    devices.set([speakers, { deviceId: 'dvs-2', label: 'Dante Virtual Soundcard' }])
    expect(audio.route()).toEqual({ sinkId: 'dvs-2', muted: false })
    expect(audio.view()).toMatchObject({ status: 'ok', notice: { id: 2, text: 'Sound output found. Dante Virtual Soundcard. Sound is on again.' } })
    expect(audio.view().devices.find((d) => d.selected)?.deviceId).toBe('dvs-2')
  })

  it('says sound stopped working, not that the output is gone, and says when it is back', () => {
    const devices = new FakeAudioOutputs([speakers, dante])
    const audio = runAudio(devices, store(dante))
    devices.die()
    expect(audio.route()).toEqual({ sinkId: null, muted: true })
    expect(audio.view()).toMatchObject({ status: 'stopped', label: 'Dante Virtual Soundcard', notice: { id: 1, text: 'Sound stopped working.' } })
    devices.die()
    expect(audio.view().notice?.id).toBe(1)
    devices.set([speakers, dante])
    expect(audio.route()).toEqual({ sinkId: 'dvs-1', muted: false })
    expect(audio.view()).toMatchObject({ status: 'ok', notice: { id: 2, text: 'Sound is on again.' } })
  })

  it('sound that comes back without its output says that the output is not found', () => {
    const devices = new FakeAudioOutputs([dante])
    const audio = runAudio(devices, store(dante))
    devices.die()
    devices.set([speakers])
    expect(audio.view()).toMatchObject({ status: 'missing', notice: { text: 'Sound output not found. Sound is off.' } })
  })

  it('says nothing when the list changes but the saved device stays', () => {
    const devices = new FakeAudioOutputs([speakers, dante])
    const audio = runAudio(devices, store({ deviceId: 'spk', label: 'MacBook Pro Speakers' }))
    devices.set([speakers])
    expect(audio.view()).toMatchObject({ status: 'ok', notice: null })
  })

  it('stops listening for device changes when stopped', () => {
    const devices = new FakeAudioOutputs([dante])
    const audio = runAudio(devices, store({ deviceId: 'dvs-1', label: 'Dante Virtual Soundcard' }))
    let changes = 0
    const off = audio.onChange(() => (changes += 1))
    off()
    audio.stop()
    devices.set([])
    expect(changes).toBe(0)
    expect(audio.view().status).toBe('ok')
  })

  it('only the audio window may use media and speaker selection', () => {
    expect(audioMayUse(true, 'media')).toBe(true)
    expect(audioMayUse(true, 'speaker-selection')).toBe(true)
    expect(audioMayUse(true, 'geolocation')).toBe(false)
    expect(audioMayUse(false, 'media')).toBe(false)
    expect(audioMayUse(false, 'speaker-selection')).toBe(false)
  })
})

describe("the live video's sound", () => {
  const clip = { type: 'file' as const, path: '/m/a.mp4', kind: 'video' as const, name: 'a.mp4' }
  const service: Service = {
    id: 's',
    name: 'S',
    items: [
      {
        kind: 'media',
        id: 'm',
        title: 'a',
        loop: false,
        slides: [{ id: 'm-1', content: { type: 'media', media: clip }, edited: false, video: { sound: true, volume: 0.8 }, duration: 30 }],
      },
    ],
    transition: { kind: 'cut', seconds: 0 },
    layers: [
      { kind: 'background', content: null, cleared: false, opacity: 1 },
      { kind: 'slide', content: { itemId: 'm', slideId: 'm-1' }, cleared: false, opacity: 1 },
      { kind: 'lowerThird', content: null, cleared: false, opacity: 1 },
      { kind: 'overlay', content: null, cleared: false, opacity: 1 },
    ],
    live: { itemId: 'm', cueIndex: 0 },
  }
  const live = (change: Partial<ShowState> = {}): ShowState => ({
    ...initialState(service, { displays: [], operatorId: '1' }, 0),
    onAir: true,
    video: { itemId: 'm', slideId: 'm-1', duration: 30, playing: true, startAt: 500 },
    ...change,
  })

  it('A4 scales cue sound by the master level and remembers it across device changes and relaunch', () => {
    const prefs = store(dante)
    const devices = new FakeAudioOutputs([dante, speakers])
    const audio = runAudio(devices, prefs)
    expect(audio.setMasterVolume(0.5)).toEqual({ ok: true })
    expect(audioCue(live(), audio.view().masterVolume)?.volume).toBe(0.4)
    expect(audio.setMasterVolume(1.1).ok).toBe(false)
    devices.set([speakers])
    expect(audio.route()).toEqual({ sinkId: null, muted: true })
    audio.choose('spk')
    expect(runAudio(devices, prefs).view().masterVolume).toBe(0.5)
  })

  it('plays the cue file on the same clock as the screens, at the cue volume', () => {
    expect(audioCue(live())).toEqual({ url: 'sb-media://file/%2Fm%2Fa.mp4', clock: { playing: true, startAt: 500 }, duration: 30, volume: 0.8 })
  })

  it('is silent off air, with no video, with the Slide layer cleared, or with the cue sound off', () => {
    expect(audioCue(live({ onAir: false }))).toBeNull()
    expect(audioCue(live({ video: null }))).toBeNull()
    const cleared = { ...service, layers: service.layers.map((l) => (l.kind === 'slide' ? { ...l, cleared: true } : l)) }
    expect(audioCue(live({ service: cleared }))).toBeNull()
    const item = service.items[0]
    if (item?.kind !== 'media') throw new Error('fixture')
    const off = { ...service, items: [{ ...item, slides: item.slides.map((s) => ({ ...s, video: { sound: false, volume: 1 } })) }] }
    expect(audioCue(live({ service: off }))).toBeNull()
  })
})
