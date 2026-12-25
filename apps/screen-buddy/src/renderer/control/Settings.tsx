import { useState } from 'react'
import { createPortal } from 'react-dom'
import type { AudioView } from '../../shared/audio'
import type { ControlView } from '../../shared/view'
import { LogoSettings } from './LogoSettings'
import { isSpellingLanguage, SPELLING_LANGUAGES, type SpellingView } from '../../shared/spelling'
import { warn } from '../../shared/warn'
import { SoundSettings } from './MediaControls'
import { Popover } from './parts'
import { useSpelling } from './spelling/store'

/** Settings for this Mac (⌘,): what is set once, kept out of the way of running a service. */
export function Settings({ audio, view, onClose }: { audio: AudioView | null; view: ControlView; onClose: () => void }) {
  const spelling = useSpelling()
  return createPortal(
    <div className="screen-sheet settings">
      <Popover label="Settings" onClose={onClose}>
        <header>
          <h3>Settings</h3>
          <button type="button" className="btn" onClick={onClose}>Done</button>
        </header>
        {audio ? <SoundSettings audio={audio} live={view.onAir} /> : <span className="mute">Looking for sound outputs…</span>}
        <LogoSettings view={view} />
        {spelling && <SpellingSettings spelling={spelling} />}
      </Popover>
    </div>,
    document.body,
  )
}

const failed = (error: unknown) => warn('spelling-settings', error)

/** Settings > Spelling (spec 12.3). */
function SpellingSettings({ spelling }: { spelling: SpellingView }) {
  const [refused, setRefused] = useState(false)
  const add = (form: HTMLFormElement) => {
    const word = new FormData(form).get('word')
    if (typeof word !== 'string' || !word.trim()) return
    window.spelling.add(word).then((added) => {
      setRefused(!added)
      if (added) form.reset()
    }, failed)
  }
  return (
    <section className="settings-section" aria-label="Spelling">
      <h4>Spelling</h4>
      <label className="switch">Check spelling as I type
        <input type="checkbox" role="switch" checked={spelling.enabled} onChange={(e) => void window.spelling.set({ enabled: e.target.checked }).catch(failed)} />
      </label>
      <label className="field">Language
        <select value={spelling.language} onChange={(e) => {
          if (isSpellingLanguage(e.target.value)) void window.spelling.set({ language: e.target.value }).catch(failed)
        }}>
          {Object.entries(SPELLING_LANGUAGES).map(([id, name]) => <option key={id} value={id}>{name}</option>)}
        </select>
      </label>
      {spelling.unavailable && <span className="warn-text" role="alert">Spell check isn&apos;t available for {spelling.unavailable}.</span>}
      <label className="switch">Include church words
        <input type="checkbox" role="switch" checked={spelling.churchWords} onChange={(e) => void window.spelling.set({ churchWords: e.target.checked }).catch(failed)} />
      </label>
      <h4>Personal dictionary</h4>
      {spelling.words.length
        ? <ul className="words" aria-label="Personal dictionary">
            {spelling.words.map((word) => <li key={word} className="row">
              {word}
              <button type="button" className="btn" aria-label={`Remove ${word}`} onClick={() => void window.spelling.remove(word).catch(failed)}>Remove</button>
            </li>)}
          </ul>
        : <span className="mute">Words you add are never marked as misspelled, in any service on this Mac.</span>}
      <form onSubmit={(event) => {
        event.preventDefault()
        add(event.currentTarget)
      }}>
        <input name="word" aria-label="Add word" placeholder="Add word" spellCheck={false} onChange={() => setRefused(false)} />
        <button type="submit" className="btn">Add</button>
      </form>
      {refused && <span className="warn-text" role="alert">Add one word at a time, using letters only.</span>}
    </section>
  )
}
