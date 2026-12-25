import { useEffect, useRef, useState } from 'react'
import type { ActionResult } from '../../shared/model'
import { warn } from '../../shared/warn'
import './media-drop.css'

type Slide = { itemId: string; slideId: string }

/** What a drop at this point lands on: a slide with words, the media bin, or else the service. */
function landing(target: EventTarget | null): Slide | 'bin' | 'service' {
  if (!(target instanceof Element)) return 'service'
  if (target.closest('.media-bin')) return 'bin'
  const tile = target.closest('[data-drop-slide]')
  const itemId = tile?.getAttribute('data-drop-item')
  const slideId = tile?.getAttribute('data-drop-slide')
  return itemId && slideId ? { itemId, slideId } : 'service'
}

const PROMPTS = {
  slide: ['Drop to put it on this slide', 'An image or video plays behind the words'],
  bin: ['Drop to add to the media bin', 'Images, videos or audio'],
  service: ['Drop to add media to the service', 'Images, videos or audio · MP3, WAV, M4A, AAC, FLAC, OGG or Opus'],
} as const

/** Handle native files only. Reordering the service and dragging text stay with their own controls. */
export function MediaDrop({ onSlide }: { onSlide: (slide: Slide, question: string, apply: (asked: boolean) => void) => void }) {
  const place = useRef(onSlide)
  useEffect(() => {
    place.current = onSlide
  }, [onSlide])
  const [dragging, setDragging] = useState<keyof typeof PROMPTS | null>(null)
  const [notice, setNotice] = useState('')
  useEffect(() => {
    let busy = false
    let timer: ReturnType<typeof setTimeout> | undefined
    function over(event: DragEvent) {
      if (!event.dataTransfer?.types.includes('Files')) return
      event.preventDefault()
      event.dataTransfer.dropEffect = busy ? 'none' : 'copy'
      const spot = landing(event.target)
      setDragging(busy ? null : typeof spot === 'string' ? spot : 'slide')
    }
    function leave(event: DragEvent) {
      if (!event.relatedTarget) setDragging(null)
    }
    function finish(text: string) {
      busy = false
      setNotice(text)
      timer = setTimeout(() => setNotice(''), 6000)
    }
    function drop(event: DragEvent) {
      if (!event.dataTransfer?.types.includes('Files')) return
      event.preventDefault()
      setDragging(null)
      const first = event.dataTransfer.files[0]
      if (event.dataTransfer.files.length === 1 && first && /\.(docx|pdf|md|txt)$/i.test(first.name)) return
      event.stopPropagation()
      if (busy) return
      const files = Array.from(event.dataTransfer.files)
      const spot = landing(event.target)
      if (typeof spot !== 'string') {
        if (!first || files.length > 1) {
          clearTimeout(timer)
          finish('Drop one picture or video on a slide.')
          return
        }
        place.current(spot, `Put ${first.name} on the live slide?`, asked =>
          load(files, () => window.media.dropOnSlide(first, spot.itemId, spot.slideId, asked), 'Added to the slide.'))
        return
      }
      load(files, () => window.media.drop(files, spot === 'bin'),
        `Added ${files.length} media ${files.length === 1 ? 'file' : 'files'} to the ${spot === 'bin' ? 'media bin' : 'service'}.`)
    }
    function load(files: File[], send: () => Promise<ActionResult>, done: string) {
      clearTimeout(timer)
      busy = true
      setNotice(files.length === 1 ? 'Checking media…' : `Checking ${files.length} files…`)
      void send().then(result => {
        finish(result.ok ? done : result.error)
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
      <div className="panel">
        <strong>{PROMPTS[dragging][0]}</strong>
        <span>{PROMPTS[dragging][1]}</span>
      </div>
    </div>
  )
  return notice ? <div className="media-drop-notice panel" role="status">{notice}</div> : null
}
