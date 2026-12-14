import { describe, expect, it } from 'vitest'
import { audioRoute, outputDevices, parseChoice, resolveDevice } from './audio'

const speakers = { deviceId: 'spk', label: 'Speakers' }
const desk = { deviceId: 'desk', label: 'Desk' }

describe('outputDevices', () => {
  it('lists audio outputs without the system aliases', () => {
    const raw = [
      { kind: 'audiooutput', deviceId: 'default', label: 'Default' },
      { kind: 'audiooutput', deviceId: 'communications', label: 'Comms' },
      { kind: 'audioinput', deviceId: 'mic', label: 'Mic' },
      { kind: 'audiooutput', ...speakers },
    ]
    expect(outputDevices(raw)).toEqual([speakers])
  })
})

describe('resolveDevice', () => {
  it('finds the saved device by id, then by label', () => {
    expect(resolveDevice({ deviceId: 'spk', label: 'Other' }, [desk, speakers])).toEqual(speakers)
    expect(resolveDevice({ deviceId: 'gone', label: 'Desk' }, [speakers, desk])).toEqual(desk)
    expect(resolveDevice({ deviceId: 'desk', label: 'Speakers' }, [speakers, desk])).toEqual(desk)
  })

  it('is null with no choice or no match', () => {
    expect(resolveDevice(null, [speakers])).toBeNull()
    expect(resolveDevice({ deviceId: 'gone', label: 'Gone' }, [speakers])).toBeNull()
  })
})

describe('audioRoute', () => {
  it('is muted with no choice', () => {
    expect(audioRoute(null, [speakers])).toEqual({ status: 'none', sinkId: null, muted: true })
  })

  it('plays to the chosen device when present', () => {
    expect(audioRoute({ deviceId: 'gone', label: 'Speakers' }, [speakers])).toEqual({ status: 'ok', sinkId: 'spk', muted: false })
  })

  it('is muted, never on another device, when the choice is missing', () => {
    expect(audioRoute({ deviceId: 'gone', label: 'Gone' }, [speakers, desk])).toEqual({ status: 'missing', sinkId: null, muted: true })
  })
})

describe('parseChoice', () => {
  it('reads a saved choice', () => {
    expect(parseChoice({ audio: { deviceId: 'spk', label: '' } })).toEqual({ deviceId: 'spk', label: '' })
  })

  it('treats anything malformed as no choice', () => {
    for (const value of [
      null,
      'x',
      {},
      { audio: null },
      { audio: 'spk' },
      { audio: { deviceId: '', label: 'Speakers' } },
      { audio: { deviceId: 3, label: 'Speakers' } },
      { audio: { deviceId: 'spk' } },
      { audio: { deviceId: 'spk', label: 4 } },
    ]) {
      expect(parseChoice(value)).toBeNull()
    }
  })
})

it('A4 never treats an unnamed device or a system alias as the lost sound output', () => {
  const device = { kind: 'audiooutput', deviceId: 'speaker', label: '' }
  expect(outputDevices([{ ...device, deviceId: '' }, device])).toEqual([{ deviceId: 'speaker', label: '' }])
  expect(audioRoute({ deviceId: 'unplugged', label: '' }, [device])).toMatchObject({ muted: true })
  expect(parseChoice({ audio: { deviceId: 'default', label: 'Default' } })).toBeNull()
  expect(parseChoice({ audio: { ...desk, masterVolume: 0 } })).toEqual({ ...desk, masterVolume: 0 })
  expect(parseChoice({ audio: { ...desk, masterVolume: 1.01 } })).toEqual(desk)
})
