import { useEffect, useRef } from 'react'
import type { AskView } from '../../shared/view'
import { warn } from '../../shared/warn'

const answer = (askId: number, id: string) => void window.files.answer(askId, id).catch((error: unknown) => warn('answer', error))

/** The question main is asking (restore, quit, can't open), as a modal dialog. Esc picks the first answer. */
export function Ask({ ask }: { ask: AskView }) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const dialog = ref.current
    dialog?.showModal()
    return () => dialog?.close()
  }, [])
  const first = ask.answers[0]
  return (
    <dialog className="song-scope panel" ref={ref} aria-label={ask.title} onCancel={(event) => {
      event.preventDefault()
      if (first) answer(ask.id, first.id)
    }}>
      <h2>{ask.title}</h2>
      {ask.detail && <p>{ask.detail}</p>}
      {ask.answers.map((a) => (
        <button key={a.id} type="button" className={`btn${a.tone === 'plain' ? '' : ' ' + a.tone}`} onClick={() => answer(ask.id, a.id)}>{a.label}</button>
      ))}
    </dialog>
  )
}
