// Picks one picture (or, for a background, a video too) from the media bin, or adds one from this Mac.
import { useState } from 'react'
import type { FileRef } from '../../shared/media'
import type { MediaView } from '../../shared/view'
import { warn } from '../../shared/warn'
import { asCue } from './MediaBin'
import { MediaThumbnail } from './MediaThumbnail'

export function MediaChoice({ media, videos = false, label, current, onPick }: {
  media: MediaView[]; videos?: boolean; label: string; current: string | undefined; onPick: (file: FileRef) => void
}) {
  const [adding, setAdding] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const files = media.filter(({ file }) => file.kind === 'image' || (videos && file.kind === 'video'))
  const add = async () => {
    setAdding(true)
    setError(null)
    try {
      const result = await window.media.add(true)
      if (!result.ok) setError(result.error)
    } catch (reason) {
      warn('media-add', reason)
      setError('Could not add that file.')
    }
    setAdding(false)
  }
  return (
    <div className="media-choice" role="group" aria-label={label}>
      {files.map((entry) => (
        <button key={entry.file.path} type="button" aria-label={entry.file.name} title={entry.file.name} aria-pressed={entry.file.path === current} onClick={() => onPick(entry.file)}>
          <MediaThumbnail cue={asCue(entry)} compact />
        </button>
      ))}
      <button type="button" className="btn" disabled={adding} onClick={() => void add()}>{adding ? 'Adding…' : videos ? 'Add media…' : 'Add a picture…'}</button>
      {error && <span role="alert" className="warn-text">{error}</span>}
    </div>
  )
}
