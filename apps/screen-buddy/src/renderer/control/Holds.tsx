import type { ControlView } from '../../shared/view'
import { toggleHold } from '../../shared/hold'
import { hint } from '../../shared/shortcuts'
import { act } from './parts'

const BACK = 'Bring your slide back'

/** Black and Logo: they cover the audience screens and leave the show as it is behind them. */
export function Holds({ view: { hold, logo } }: { view: ControlView }) {
  return (
    <>
      <div className="clears holds" role="group" aria-label="Cover audience screens">
        <button type="button" className="btn" aria-pressed={hold === 'black'}
          title={hint('black', hold === 'black' ? BACK : 'Cover the audience screens with black')}
          onClick={() => void act(toggleHold('black', hold))}>
          Black <span className="kbd">B</span>
        </button>
        <button type="button" className="btn" aria-pressed={hold === 'logo'} disabled={!logo}
          title={logo ? hint('logo', hold === 'logo' ? BACK : 'Cover the audience screens with your logo') : 'Choose a logo in Settings first'}
          onClick={() => void act(toggleHold('logo', hold))}>
          Logo <span className="kbd">L</span>
        </button>
      </div>
      {hold && <span role="status" className="warn-text">The audience can’t see your slides.</span>}
    </>
  )
}
