import { useEffect, useRef, useState } from 'react'
import { clockText, mediaUrl, type MediaSnapshotLayer } from '../../shared/media'
import type { CueView } from '../../shared/view'
import { warn } from '../../shared/warn'
import './thumbnails.css'

/** Decode a still only when visible. Never seek or play the show's own video element. */
export function MediaThumbnail({ cue, compact = false }: { cue: CueView; compact?: boolean }) {
  const layer = cue.thumb.layers.find(l => l.kind === 'media')
  if (layer?.media.kind === 'audio') {
    return (
      <span className="media-still audio-tile" aria-label={layer.media.name} role="img">
        <svg viewBox="0 0 48 28" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" aria-hidden="true">
          <path d="M4 12v4 M9 8v12 M14 3v22 M19 10v8 M24 6v16 M29 12v4 M34 4v20 M39 9v10 M44 12v4" />
        </svg>
        {!compact && cue.duration !== undefined && <b>{clockText(cue.duration)}</b>}
      </span>
    )
  }
  return layer ? <Still key={layer.media.path} layer={layer} compact={compact} /> : null
}

function Still({ layer, compact }: { layer: MediaSnapshotLayer; compact: boolean }) {
  const { path, name, kind } = layer.media
  const video = kind === 'video'
  const canvas = useRef<HTMLCanvasElement>(null)
  const [badge, setBadge] = useState('…')
  useEffect(() => {
    const target = canvas.current
    if (!target) return undefined
    const source = video ? document.createElement('video') : new Image()
    source.crossOrigin = 'anonymous'
    const controller = new AbortController()
    const options = { signal: controller.signal }
    let timeout: number | undefined
    const release = () => {
      controller.abort()
      window.clearTimeout(timeout)
      source.removeAttribute('src')
      if (source instanceof HTMLVideoElement) {
        source.load()
      }
    }
    const failed = (error: unknown) => {
      warn('media-thumbnail', error)
      setBadge(compact ? '!' : 'Unavailable')
      release()
    }
    const draw = () => {
      try {
        const ctx = target.getContext('2d')
        if (!ctx) throw new Error('No canvas context')
        const clip = source instanceof HTMLVideoElement
        const w = clip ? source.videoWidth : source.naturalWidth
        const h = clip ? source.videoHeight : source.naturalHeight
        const scale = Math.min(target.width / w, target.height / h)
        target.width = Math.max(1, Math.round(w * scale))
        target.height = Math.max(1, Math.round(h * scale))
        ctx.drawImage(source, 0, 0, target.width, target.height)
        setBadge(clip ? compact ? '▶' : '▶ ' + clockText(source.duration) : '')
        release()
      } catch (error) {
        failed(error)
      }
    }
    const observer = new IntersectionObserver(entries => {
      if (!entries.some(entry => entry.isIntersecting)) return
      observer.disconnect()
      if (controller.signal.aborted) return
      timeout = window.setTimeout(() => failed(new DOMException('Thumbnail timeout', 'TIMEOUT')), 15000)
      source.addEventListener('error', () => failed(new DOMException('Thumbnail unavailable', 'LOAD_ERROR')), options)
      if (source instanceof HTMLVideoElement) {
        source.muted = true
        source.preload = 'metadata'
        source.addEventListener('loadedmetadata', () => {
          if (!Number.isFinite(source.duration)) {
            failed(new DOMException('Invalid duration', 'DURATION'))
            return
          }
          source.currentTime = Math.min(2, source.duration * 0.1)
        }, options)
        source.addEventListener('seeked', draw, options)
      } else source.addEventListener('load', draw, options)
      source.src = mediaUrl(path)
    })
    observer.observe(target)
    return () => {
      observer.disconnect()
      release()
    }
  }, [path, compact, video])

  return <span className="media-still" role="img" aria-label={name}>
    <canvas ref={canvas} width={compact ? 96 : 480} height={compact ? 54 : 270}
      style={{ objectFit: compact || layer.fit === 'fill' ? 'cover' : 'contain' }} />
    {badge && <b className={badge === '!' || badge === 'Unavailable' ? 'unavailable' : ''}>{badge}</b>}
  </span>
}
