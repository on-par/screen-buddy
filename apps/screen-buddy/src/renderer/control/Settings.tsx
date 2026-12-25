import { createPortal } from 'react-dom'
import type { AudioView } from '../../shared/audio'
import type { ControlView } from '../../shared/view'
import { LogoSettings } from './LogoSettings'
import { SoundSettings } from './MediaControls'
import { Popover } from './parts'

/** Settings for this Mac (⌘,): what is set once, kept out of the way of running a service. */
export function Settings({ audio, view, onClose }: { audio: AudioView | null; view: ControlView; onClose: () => void }) {
  return createPortal(
    <div className="screen-sheet settings">
      <Popover label="Settings" onClose={onClose}>
        <header>
          <h3>Settings</h3>
          <button type="button" className="btn" onClick={onClose}>Done</button>
        </header>
        {audio ? <SoundSettings audio={audio} live={view.onAir} /> : <span className="mute">Looking for sound outputs…</span>}
        <LogoSettings view={view} />
      </Popover>
    </div>,
    document.body,
  )
}
