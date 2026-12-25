// What one Stream screen sends to the livestream (issue 25). Viewers online see these changes, so while live they are
// confirmed first, like a change of layout.
import type { Action } from '../../shared/model'
import type { StreamFields } from '../../shared/stream'
import type { ScreenView } from '../../shared/view'

const WORDS = [['lowerThird', 'Small'], ['full', 'Large'], ['off', 'Off']] as const
const BACKGROUNDS = [['green', 'Green'], ['black', 'Black'], ['room', 'Room']] as const
const PARTS = [['lowerThird', 'Names (Lower third)'], ['media', 'Pictures and videos'], ['overlay', 'Clock, countdown and messages']] as const
const KEY_HINT = {
  green: 'In your video switcher, use a chroma key on green to show the camera behind the words.',
  black: 'In your video switcher, use a luma key to show the camera behind the words.',
  room: 'The stream gets the same background as the room, with no camera behind it.',
} as const

export function StreamSettings({ screen, change }: { screen: ScreenView; change: (action: Action, question: string) => void }) {
  const { stream } = screen
  const set = (fields: Partial<StreamFields>) =>
    change({ type: 'set_stream_fields', screenId: screen.id, fields: { ...stream, ...fields } }, `Change what ${screen.name} shows while live?`)
  return (
    <>
      <div className="stream-choice" role="group" aria-label="Words">
        <span>Words</span>
        <div className="media-row">
          {WORDS.map(([words, label]) => (
            <button key={words} type="button" className="btn" aria-pressed={stream.words === words} onClick={() => set({ words })}>{label}</button>
          ))}
        </div>
      </div>
      <div className="stream-choice" role="group" aria-label="Background">
        <span>Background</span>
        <div className="media-row">
          {BACKGROUNDS.map(([background, label]) => (
            <button key={background} type="button" className="btn" aria-pressed={stream.background === background} onClick={() => set({ background })}>{label}</button>
          ))}
        </div>
        <small>{KEY_HINT[stream.background]}</small>
      </div>
      <fieldset className="stage-fields" aria-label="Also show">
        {PARTS.map(([part, label]) => (
          <label key={part}>
            <input type="checkbox" checked={stream[part]} onChange={(event) => set({ [part]: event.target.checked })} />
            {label}
          </label>
        ))}
      </fieldset>
    </>
  )
}
