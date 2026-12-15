import { useEffect, useRef } from 'react'
import type { Action } from '../../shared/model'

export type SongEdit = Extract<Action, { type: 'update_slide' | 'set_arrangement' | 'rename_item' }>

export function SongScope({ title, onChoose }: {
  title: string
  onChoose: (scope: 'library' | 'service' | null) => void
}) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const dialog = ref.current
    dialog?.showModal()
    return () => dialog?.close()
  }, [])
  return (
    <dialog className="song-scope glass" ref={ref} onCancel={() => onChoose(null)} aria-label="Save song changes">
      <h2>Where should this change apply?</h2>
      <p>Updating “{title}” in the library also changes this item. Other copies stay as they are.</p>
      <button type="button" className="btn primary" onClick={() => onChoose('service')}>This service only</button>
      <button type="button" className="btn" onClick={() => onChoose('library')}>Update library song</button>
      <button type="button" className="btn" onClick={() => onChoose(null)}>Cancel</button>
    </dialog>
  )
}
