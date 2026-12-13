import { describe, expect, it } from 'vitest'
import type { DisplayInfo } from './displays'
import { FakeDisplays } from './fake-displays'
import { runOutput, type OutputWindows, type Placement } from './output'

const laptop: DisplayInfo = { id: '1', label: 'Built-in Retina Display', bounds: { x: 0, y: 0, width: 1512, height: 982 } }
const projector: DisplayInfo = { id: '2', label: 'Projector', bounds: { x: 1512, y: 0, width: 1920, height: 1080 } }
const tv: DisplayInfo = { id: '3', label: 'Lobby TV', bounds: { x: 3432, y: 0, width: 3840, height: 2160 } }

/** Records the output windows that are open right now. */
function screens(): OutputWindows & { shown: Placement[] } {
  const shown: Placement[] = []
  return {
    shown,
    open(placement) {
      shown.push(placement)
      return { close: () => shown.splice(shown.indexOf(placement), 1) }
    },
  }
}

const covering = (display: DisplayInfo): Placement => ({ displayId: display.id, bounds: display.bounds, covers: true })
const windowedOnLaptop: Placement = {
  displayId: laptop.id,
  bounds: { x: 276, y: 221, width: 960, height: 540 },
  covers: false,
}

describe('output window', () => {
  it('covers the secondary display when one is connected', () => {
    const windows = screens()
    runOutput(new FakeDisplays([laptop, projector], laptop.id), windows)

    expect(windows.shown).toEqual([covering(projector)])
  })

  it('opens as a centred window on the operator display when it is the only display', () => {
    const windows = screens()
    runOutput(new FakeDisplays([laptop], laptop.id), windows)

    expect(windows.shown).toEqual([windowedOnLaptop])
  })

  it('centres the window within a primary display that does not start at the origin', () => {
    const offset: DisplayInfo = { id: '9', label: 'Offset', bounds: { x: 100, y: 50, width: 1000, height: 600 } }
    const windows = screens()
    runOutput(new FakeDisplays([offset], offset.id), windows)

    expect(windows.shown).toEqual([
      { displayId: offset.id, bounds: { x: 120, y: 80, width: 960, height: 540 }, covers: false },
    ])
  })

  it('is lost, with no window on the operator display, when its display is unplugged', () => {
    const displays = new FakeDisplays([laptop, projector], laptop.id)
    const windows = screens()
    const output = runOutput(displays, windows)

    displays.unplug(projector.id)

    expect(output.status()).toBe('lost')
    expect(windows.shown).toEqual([])
  })

  it('stays lost instead of moving to another display, and returns when its display comes back', () => {
    const displays = new FakeDisplays([laptop, projector, tv], laptop.id)
    const windows = screens()
    const output = runOutput(displays, windows)

    displays.unplug(projector.id)
    expect(windows.shown).toEqual([])

    displays.plug(projector)
    expect(output.status()).toBe('live')
    expect(windows.shown).toEqual([covering(projector)])
  })

  it('moves onto a display that is plugged in while it sits on the operator display', () => {
    const displays = new FakeDisplays([laptop], laptop.id)
    const windows = screens()
    runOutput(displays, windows)

    displays.plug(projector)

    expect(windows.shown).toEqual([covering(projector)])
  })

  it('stays on its display when another display is plugged in', () => {
    const displays = new FakeDisplays([laptop, tv], laptop.id)
    const windows = screens()
    runOutput(displays, windows)

    displays.plug(projector)

    expect(windows.shown).toEqual([covering(tv)])
  })

  it('follows its display when the display changes resolution', () => {
    const displays = new FakeDisplays([laptop, projector], laptop.id)
    const windows = screens()
    runOutput(displays, windows)

    const bounds = { x: 1512, y: 0, width: 1280, height: 720 }
    displays.resize(projector.id, bounds)

    expect(windows.shown).toEqual([{ displayId: projector.id, bounds, covers: true }])
  })

  it('keeps its window when a different display changes', () => {
    const displays = new FakeDisplays([laptop, projector], laptop.id)
    const windows = screens()
    runOutput(displays, windows)
    const before = windows.shown[0]

    displays.resize(laptop.id, { x: 0, y: 0, width: 1800, height: 1169 })

    expect(windows.shown).toHaveLength(1)
    expect(windows.shown[0]).toBe(before)
  })

  it('goes lost when its display becomes the operator display, leaving another output untouched', () => {
    const displays = new FakeDisplays([laptop, projector, tv], laptop.id)
    const windows = screens()
    const onProjector = runOutput(displays, windows, projector.id)
    const onTv = runOutput(displays, windows, tv.id)
    const tvWindow = windows.shown[1]

    displays.setPrimary(projector.id)

    expect(onProjector.status()).toBe('lost')
    expect(onTv.status()).toBe('live')
    expect(windows.shown).toEqual([covering(tv)])
    expect(windows.shown[0]).toBe(tvWindow)
  })

  it('opens no window when no display is reported', () => {
    const windows = screens()
    const output = runOutput(new FakeDisplays([], laptop.id), windows)

    expect(output.status()).toBe('none')
    expect(windows.shown).toEqual([])
  })

  it('closes its window and ignores display changes after it stops', () => {
    const displays = new FakeDisplays([laptop, projector], laptop.id)
    const windows = screens()
    const output = runOutput(displays, windows)

    output.stop()
    displays.plug(tv)

    expect(windows.shown).toEqual([])
  })
})
