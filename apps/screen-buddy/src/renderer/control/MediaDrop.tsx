import { useEffect, useState } from 'react'
import { warn } from '../../shared/warn'
import './media-drop.css'

/** Handle native files only. Reordering the service and dragging text stay with their own controls. */
export function MediaDrop() {
  const [dragging, setDragging] = useState(false)
  const [notice, setNotice] = useState('')
  useEffect(() => {
    let busy = false
    let timer: ReturnType<typeof setTimeout> | undefined
    function over(event: DragEvent) {
      if (!event.dataTransfer?.types.includes('Files')) return
      event.preventDefault()
      event.dataTransfer.dropEffect = busy ? 'none' : 'copy'
      setDragging(!busy)
    }
    function leave(event: DragEvent) {
      if (!event.relatedTarget) setDragging(false)
    }
    function finish(text: string) {
      busy = false
      setNotice(text)
      timer = setTimeout(() => setNotice(''), 6000)
    }
    function drop(event: DragEvent) {
      if (!event.dataTransfer?.types.includes('Files')) return
      event.preventDefault()
      setDragging(false)
      const first = event.dataTransfer.files[0]
      if (event.dataTransfer.files.length === 1 && first && /\.(docx|pdf|md|txt)$/i.test(first.name)) return
      event.stopPropagation()
      if (busy) return
      const files = Array.from(event.dataTransfer.files)
      clearTimeout(timer)
      busy = true
      setNotice(files.length === 1 ? 'Checking media…' : `Checking ${files.length} files…`)
      void window.media.drop(files).then(result => {
        finish(result.ok ? `Added ${files.length} media ${files.length === 1 ? 'cue' : 'cues'} to the service.` : result.error)
      }).catch((error: unknown) => {
        warn('media-drop', error)
        finish('Could not finish importing media.')
      })
    }
    window.addEventListener('dragover', over, true)
    window.addEventListener('dragleave', leave, true)
    window.addEventListener('drop', drop, true)
    return () => {
      clearTimeout(timer)
      window.removeEventListener('dragover', over, true)
      window.removeEventListener('dragleave', leave, true)
      window.removeEventListener('drop', drop, true)
    }
  }, [])
  if (dragging) return (
    <div className="media-drop" role="status">
      <div className="glass">
        <strong>Drop to add media to the service</strong>
        <span>Images, videos or audio · MP3, WAV, M4A, AAC, FLAC, OGG or Opus</span>
      </div>
    </div>
  )
  return notice ? <div className="media-drop-notice glass" role="status">{notice}</div> : null
}
