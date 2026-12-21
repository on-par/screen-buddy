import { isVideoEnd, VIDEO_ENDS, type VideoEnd } from '../../shared/media'
import { act } from './parts'

export function VideoEndPicker({ itemId, slideId, end }: { itemId: string; slideId: string; end: VideoEnd }) {
  return (
    <label className="video-end small">
      At end
      <select value={end} onChange={event => {
        const mode = event.currentTarget.value
        if (isVideoEnd(mode)) void act({ type: 'set_cue_video', itemId, slideId, end: mode })
      }}>
        {Object.entries(VIDEO_ENDS).map(([mode, label]) => <option key={mode} value={mode}>{label}</option>)}
      </select>
    </label>
  )
}
