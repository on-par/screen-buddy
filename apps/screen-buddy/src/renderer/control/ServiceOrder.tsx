import { useState } from 'react'
import type { Action } from '../../shared/model'
import type { ControlView } from '../../shared/view'
import { Templates } from './Templates'
import { MacroEditor, MacroStrip } from './Macros'
import { SongScope, type SongEdit } from './SongScope'
import { useSongImport } from './SongImport'
import { ScripturePicker } from './ScripturePicker'
import { act, Popover } from './parts'
import { hint } from '../../shared/shortcuts'
import { SpellInput, SpellTextarea } from './spelling/SpellField'
import { warn } from '../../shared/warn'
import { GROUP_NAMES, stepGroup, stepItem } from '../../shared/groups'
import { ServiceList } from './ServiceList'

type Editor = 'library' | 'add' | 'rename' | 'text' | 'countdown' | 'slot' | 'section'
const EDITOR_NAMES: Partial<Record<Editor, string>> = { library: 'Song library', section: 'Add section', slot: 'Add empty slot' }

export function ServiceOrder({ view, build, onThemes, onBrowse, ...list }: {
  view: ControlView
  build: (mode: 'new' | 'item') => void
  onThemes: () => void
  /** The operator picked something in the list: the slides go back from search results to it. */
  onBrowse: () => void
  collapsed: ReadonlySet<string>
  onCollapse: (groupId: string) => void
}) {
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
  const group = view.groups.find(g => g.id === view.selectedGroupId)
  const chosen = item ? { id: item.id, name: item.title } : group
  const open = (mode: Editor | null) => {
    if (mode === 'add' || mode === 'library') onBrowse() // What is added shows up, not a search.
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
    if (editor === 'rename' && group) void send({ type: 'rename_group', groupId: group.id, name: title })
    if (editor === 'slot') void send({ type: 'add_slot', title })
    if (editor === 'section') void send({ type: 'add_group', name: title, ...(field('from') && { from: field('from') }) })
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
  const move = (id: string, step: 1 | -1) => {
    const place = stepItem(view.items, view.groups, id, step)
    if (place) void send({ type: 'move_item', itemId: id, ...place })
    const before = stepGroup(view.groups, id, step)
    if (before !== undefined) void send({ type: 'move_group', groupId: id, before })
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
      <ServiceList view={view} move={move} send={action => {
        if (action.type === 'select_item' || action.type === 'select_group') onBrowse()
        void send(action)
      }} {...list} />
      {view.macros.length > 0 && <MacroStrip view={view} edit={() => setMacros(true)} />}
      {chosen && <div className="order-buttons">
        <button className="btn step" type="button" aria-label={`Move ${chosen.name} up`} title="Move up (⌥↑)" onClick={() => move(chosen.id, -1)}>↑</button>
        <button className="btn step" type="button" aria-label={`Move ${chosen.name} down`} title="Move down (⌥↓)" onClick={() => move(chosen.id, 1)}>↓</button>
        <button className="btn" type="button" onClick={() => open('rename')}>Rename</button>
        {item ? <button className="btn destructive" type="button" onClick={() => void send({ type: 'delete_item', itemId: item.id })}>Delete</button>
          : group && <button className="btn" type="button" title="Take this heading away and keep its items"
            onClick={() => {
              // A later section may get the same id: it must not start collapsed.
              if (list.collapsed.has(group.id)) list.onCollapse(group.id)
              void send({ type: 'delete_group', groupId: group.id })
            }}>Ungroup</button>}
      </div>}
      <div className="order-buttons">
        <button className="btn" type="button" disabled={!view.canUndo} title={hint('undo')} onClick={() => void send({ type: 'undo' })}>Undo</button>
        <button className="btn" type="button" disabled={!view.canRedo} title={hint('redo')} onClick={() => void send({ type: 'redo' })}>Redo</button>
      </div>
      {scripture && <ScripturePicker view={view} onClose={() => setScripture(false)} />}
      {error && !editor && <span role="alert" className="warn-text">{error}</span>}
      {editor && <Popover label={editor === 'rename' ? (group ? 'Rename section' : 'Rename item') : EDITOR_NAMES[editor] ?? 'Add item'} onClose={() => open(null)}>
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
          <h3>Plan the service</h3>
          <button type="button" className="row" onClick={() => open('section')}><span>Section<small>A heading, such as Worship</small></span></button>
          <button type="button" className="row" onClick={() => open('slot')}><span>Empty slot<small>A place to fill in later</small></span></button>
        </> : <form onSubmit={event => { event.preventDefault(); submit(event.currentTarget) }}>
          {editor === 'section' ? <SectionFields view={view} />
            : editor === 'slot' ? <>
              <label>What goes here<input name="title" autoFocus placeholder="Opening song" /></label>
              <span className="mute">Select the slot and add an item to fill it. The audience never sees an empty slot, and Next skips it.</span>
            </>
            : editor === 'rename' && (group || item?.kind === 'slot') ? <label>{group ? 'Section name' : 'What goes here'}<input name="title" autoFocus defaultValue={chosen?.name} /></label>
            : <label>Item title<SpellInput name="title" autoFocus defaultValue={editor === 'rename' ? item?.title : ''} /></label>}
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

/** The name and place of a new section. */
function SectionFields({ view }: { view: ControlView }) {
  const [name, setName] = useState('')
  const item = view.items.find(i => i.id === view.selectedItemId)
  return <>
    <label>Section name<input name="title" autoFocus required value={name} onChange={event => setName(event.target.value)} /></label>
    <div className="name-choices">
      {GROUP_NAMES.map(choice => <button key={choice} type="button" className="btn" onClick={() => setName(choice)}>{choice}</button>)}
    </div>
    {/* The first heading in a service that has items is there to sort them; later ones are mostly new parts. */}
    {item && <label>Where
      <select name="from" defaultValue={view.groups.length ? '' : item.id}>
        <option value={item.id}>Above {item.title}</option>
        <option value="">At the end, empty</option>
      </select>
    </label>}
  </>
}
