import { MediaThumbnail } from './MediaThumbnail'
import { useState } from 'react'
import type { Action } from '../../shared/model'
import type { ControlView } from '../../shared/view'
import { Templates } from './Templates'
import { MacroEditor, MacroStrip } from './Macros'
import { SongScope, type SongEdit } from './SongScope'
import { OwnStyle } from './Build'
import { useSongImport } from './SongImport'
import { ScripturePicker } from './ScripturePicker'
import { act, Popover } from './parts'
import { SampleButton } from './SampleButton'
import { hint } from '../../shared/shortcuts'
import { SpellInput, SpellTextarea } from './spelling/SpellField'
import { warn } from '../../shared/warn'
import { draggedMedia } from './media-drag'

const reveal = (node: HTMLButtonElement | null) => node?.scrollIntoView({ block: 'nearest' })

type Editor = 'library' | 'add' | 'rename' | 'text' | 'countdown'

export function ServiceOrder({ view, build, onThemes }: { view: ControlView; build: (mode: 'new' | 'item') => void; onThemes: () => void }) {
  const [rename, setRename] = useState<SongEdit | null>(null)
  const songImport = useSongImport()
  const [templates, setTemplates] = useState(false)
  const [macros, setMacros] = useState(false)
  const [query, setQuery] = useState('')
  const search = query.trim().toLowerCase()
  const results = view.library.filter(song => [song.title, song.firstLine].some(value => value.toLowerCase().includes(search)))
  const [editor, setEditor] = useState<Editor | null>(null)
  const [error, setError] = useState('')
  const [scripture, setScripture] = useState(false)
  const [until, setUntil] = useState(false)
  const item = view.items.find(i => i.id === view.selectedItemId)
  const open = (mode: Editor | null) => {
    setError('')
    setQuery('')
    setEditor(mode)
  }
  const send = async (action: Action) => {
    const result = await act(action)
    if (result?.ok) open(null)
    else setError(result?.error ?? 'Couldn’t change the service.')
  }
  const submit = (form: HTMLFormElement) => {
    const values = new FormData(form)
    const field = (name: string) => {
      const value = values.get(name)
      return typeof value === 'string' ? value : ''
    }
    const title = field('title')
    if (editor === 'rename' && item) {
      const action = { type: 'rename_item' as const, itemId: item.id, title }
      if (item.kind === 'song' && title.trim() && title.trim() !== item.title) {
        open(null)
        setRename(action)
      } else void send(action)
    }
    if (editor === 'text') void send({ type: 'add_text_item', title, text: field('text') })
    if (editor === 'countdown') {
      const time = until ? { until: field('time') } : { seconds: Number(values.get('minutes')) * 60 }
      void send({ type: 'add_countdown', title, ...time })
    }
  }
  return (
    <aside className="order panel" aria-label="Service order">
      <header>
        <h2>Service</h2>
        <button type="button" className="btn primary" title="Add a song, text, scripture, media or countdown" onClick={() => open('add')}>Add item</button>
      </header>
      <div className="order-buttons">
        <button className="btn" type="button" onClick={() => open('library')}>Song library</button>
        <button className="btn" type="button" onClick={() => setTemplates(true)}>Templates</button>
        {!view.macros.length && <button className="btn" type="button" title="Run several actions with one press" onClick={() => setMacros(true)}>Macros</button>}
      </div>
      {templates && <Templates names={view.templates} onClose={() => setTemplates(false)} />}
      {macros && <MacroEditor view={view} onClose={() => setMacros(false)} />}
      {songImport.review}
      {rename && <SongScope title={item?.title ?? ''} onChoose={scope => {
        setRename(null)
        if (scope) void send({ ...rename, scope })
      }} />}
      <div className="order-list" role="tablist" aria-label="Service items" aria-orientation="vertical"
        onDragOver={event => event.preventDefault()}
        onDrop={event => {
          const path = draggedMedia(event.dataTransfer)
          if (path) void send({ type: 'add_bin_cue', path })
        }}>
        {view.items.map(i => (
          <button key={i.id} ref={i.id === item?.id ? reveal : null} type="button" role="tab" className="service-tab" draggable
            aria-selected={i.id === item?.id} data-live={view.onAir && view.live?.itemId === i.id}
            onClick={() => void send({ type: 'select_item', itemId: i.id })}
            onDragStart={event => event.dataTransfer.setData('application/x-screen-buddy-item', i.id)}
            onDragOver={event => event.preventDefault()}
            onDrop={event => {
              event.preventDefault()
              const path = draggedMedia(event.dataTransfer)
              if (path) {
                event.stopPropagation()
                void send({ type: 'add_bin_cue', path, before: i.id })
                return
              }
              const id = event.dataTransfer.getData('application/x-screen-buddy-item')
              const from = view.items.findIndex(entry => entry.id === id)
              const to = view.items.indexOf(i)
              if (from < 0 || from === to) return
              void send({ type: 'move_item', itemId: id, before: from < to ? view.items[to + 1]?.id ?? null : i.id })
            }}>
            {i.cues[0]?.media && <MediaThumbnail cue={i.cues[0]} compact />}
            <span>{i.title}</span>
            {i.style && <OwnStyle />}
            <small data-kind={i.kind} />
          </button>
        ))}
        {!view.items.length && <div className="order-empty">
          <span className="mute">Add a song, text, scripture, media or countdown.</span>
          <SampleButton />
        </div>}
      </div>
      {view.macros.length > 0 && <MacroStrip view={view} edit={() => setMacros(true)} />}
      {item && <div className="order-buttons">
        <button className="btn" type="button" onClick={() => open('rename')}>Rename</button>
        <button className="btn destructive" type="button" onClick={() => void send({ type: 'delete_item', itemId: item.id })}>Delete</button>
      </div>}
      <div className="order-buttons">
        <button className="btn" type="button" disabled={!view.canUndo} title={hint('undo')} onClick={() => void send({ type: 'undo' })}>Undo</button>
        <button className="btn" type="button" disabled={!view.canRedo} title={hint('redo')} onClick={() => void send({ type: 'redo' })}>Redo</button>
      </div>
      {scripture && <ScripturePicker view={view} onClose={() => setScripture(false)} />}
      {error && !editor && <span role="alert" className="warn-text">{error}</span>}
      {editor && <Popover label={editor === 'library' ? 'Song library' : editor === 'rename' ? 'Rename item' : 'Add item'} onClose={() => open(null)}>
        {editor === 'library' ? <>
          <h3>Song library</h3>
          <input type="search" aria-label="Search songs" autoFocus value={query} placeholder="Title or first line"
            onChange={e => setQuery(e.target.value)} />
          <div className="library-results">
            {results.map(song => <button key={song.id} type="button" className="row" aria-label={'Add ' + song.title}
              onClick={() => void send({ type: 'add_library_song', libraryId: song.id })}>
              <span>{song.title}<small>{song.firstLine}</small></span> +
            </button>)}
            {!results.length && <span className="mute">{view.library.length ? 'No matching songs.' : 'Add a song to save it here.'}</span>}
          </div>
          <button type="button" className="btn" onClick={() => {
            open(null)
            songImport.pick()
          }}>Import songs…</button>
        </> : editor === 'add' ? <>
          <h3>Add item</h3>
          <button type="button" className="row" onClick={() => build('new')}>Song</button>
          <button type="button" className="row" onClick={() => open('text')}>Text</button>
          <button type="button" className="row" onClick={() => {
            open(null)
            onThemes()
          }}>Slide from a theme</button>
          <button type="button" className="row" onClick={() => {
            open(null)
            setScripture(true)
          }}>Scripture</button>
          <button type="button" className="row" onClick={() => {
            open(null)
            void window.media.add().then(result => { if (!result.ok) setError(result.error) }, (reason: unknown) => warn('media-add', reason))
          }}>Media</button>
          <button type="button" className="row" onClick={() => open('countdown')}>Countdown</button>
        </> : <form onSubmit={event => { event.preventDefault(); submit(event.currentTarget) }}>
          <label>Item title<SpellInput name="title" autoFocus defaultValue={editor === 'rename' ? item?.title : ''} /></label>
          {editor === 'text' && <label>Slide blocks
            <SpellTextarea name="text" required rows={7} placeholder="Leave a blank line between slides." />
          </label>}
          {editor === 'countdown' && <>
            <label>Count down by
              <select value={until ? 'time' : 'duration'} onChange={e => setUntil(e.target.value === 'time')}>
                <option value="duration">Duration</option><option value="time">Until a time</option>
              </select>
            </label>
            {until ? <label>Until<input required type="time" name="time" /></label>
              : <label>Minutes<input required type="number" min="1" defaultValue="5" name="minutes" /></label>}
          </>}
          {error && <span role="alert" className="warn-text">{error}</span>}
          <button type="submit" className="btn primary">{editor === 'rename' ? 'Save' : 'Add to service'}</button>
        </form>}
        <button type="button" className="btn" onClick={() => open(null)}>Cancel</button>
      </Popover>}
    </aside>
  )
}
