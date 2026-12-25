// A real show on fake displays, for the assistant's tests.
import type { DisplayInfo, Service } from '../../shared/model'
import { amazingGraceService } from '../amazing-grace.fixture'
import { FakeDisplays } from '../fake-displays'
import { runShow } from '../outputs'

const laptop: DisplayInfo = { id: '1', label: 'Laptop', bounds: { x: 0, y: 0, width: 1512, height: 982 } }
export const projector: DisplayInfo = { id: '2', label: 'Projector', bounds: { x: 1512, y: 0, width: 1920, height: 1080 } }
export const tv: DisplayInfo = { id: '3', label: 'Lobby TV', bounds: { x: 3432, y: 0, width: 1920, height: 1080 } }

export function fixtureShow(service: Service = amazingGraceService()) {
  const displays = new FakeDisplays([laptop, projector, tv])
  const control = { getBounds: () => ({ x: 40, y: 40, width: 1440, height: 900 }), setBounds: () => undefined }
  const show = runShow(displays, { open: () => ({ show: () => undefined, close: () => undefined }) }, control, service)
  const ok = (...actions: unknown[]) => {
    for (const action of actions) {
      const result = show.act(action)
      if (!result.ok) throw new Error(result.error)
    }
  }
  /** Main on the projector, a cue up, on air. */
  const goLive = () => ok({ type: 'add_screen', name: 'Main', target: { type: 'display', displayId: '2' } }, { type: 'next' }, { type: 'go_live' })
  return { show, displays, ok, goLive }
}
