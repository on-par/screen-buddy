import { createPortal } from 'react-dom'
import type { AudioView } from '../../shared/audio'
import { SoundSettings } from './MediaControls'
import { Popover } from './parts'

/** Settings for this Mac (⌘,): what is set once, kept out of the way of running a service. */
export function Settings({ audio, live, onClose }: { audio: AudioView | null; live: boolean; onClose: () => void }) {
  return createPortal(
    <div className="screen-sheet settings">
      <Popover label="Settings" onClose={onClose}>
        <header>
          <h3>Settings</h3>
          <button type="button" className="btn" onClick={onClose}>Done</button>
        </header>
        {audio ? <SoundSettings audio={audio} live={live} /> : <span className="mute">Looking for sound outputs…</span>}
      </Popover>
    </div>,
    document.body,
  )
}
