// Build view (spec 4.3, mockup 02): lyric paper, section clusters, arrangement strip, footer with Add to service.
// The split itself is the shared pure function (spec 8); this file only renders it and sends actions.
import { useMemo, useState } from 'react'
import { splitLyrics, type LinesPerSlide } from '../../shared/lyrics'
import type { Snapshot } from '../../shared/model'
import type { ControlView, ItemView } from '../../shared/view'
import { SongScope, type SongEdit } from './SongScope'
import { MusicIcon } from './icons'
import { act, Popover } from './parts'
import { Preview } from './Preview'

const SECTION_COLORS = ['#5eead4', '#a5b4fc', '#fcd34d', '#f9a8d4']
const PLACEHOLDER = 'Paste lyrics here. Add labels like Verse 1 or Chorus if you want, or just leave blank lines between parts.'

interface Cluster {
  key: string
  name: string
  slides: { id: string; lines: string[]; thumb: Snapshot }[]
}

/** One section: its chip and its slide cards. Item slides can be edited in place (AC 12). */
function SectionCluster({ cluster, color, itemId, onScreen, edit }: { edit: (change: SongEdit) => void; onScreen: boolean; cluster: Cluster; color: string; itemId: string | null }) {
  const [editing, setEditing] = useState<string | null>(null)
  const [text, setText] = useState('')
  const [pending, setPending] = useState<string | null>(null)
  const [error, setError] = useState('')
  const save = (slideId: string, confirmed = false) => {
    setEditing(null)
    if (!itemId) return
    if (!text.trim()) {
      setError('A slide needs at least one line.')
      return
    }
    if (onScreen && !confirmed) {
      setPending(slideId)
      return
    }
    setPending(null)
    if (cluster.slides.find(slide => slide.id === slideId)?.lines.join('\n') !== text) {
      edit({ type: 'update_slide', itemId, slideId, lines: text.split('\n') })
    }
  }
  return (
    <section className="cluster" aria-label={`${cluster.name} section`}>
      <div className="section-chip">
        <span className="swatch" style={{ background: color }} />
        <strong>{cluster.name}</strong>
        <span className="mono mute">
          {cluster.slides.length} {cluster.slides.length === 1 ? 'slide' : 'slides'}
        </span>
      </div>
      {error && <span role="alert" className="warn-text">{error}</span>}
      {pending && <div role="dialog" aria-label="Update live slide" className="buttons">
        This item is live.
        <button type="button" className="btn" onClick={() => setPending(null)}>Cancel</button>
        <button type="button" className="btn destructive" onClick={() => save(pending, true)}>Apply live</button>
      </div>}
      <div className="slide-cards">
        {cluster.slides.map((slide) =>
          editing === slide.id ? (
            <textarea
              key={slide.id}
              className="slide-card editing"
              aria-label="Slide text"
              autoFocus
              value={text}
              onChange={(e) => setText(e.target.value)}
              onBlur={() => save(slide.id)}
              onKeyDown={(e) => {
                if (e.key === 'Escape') setEditing(null)
                if (e.key === 'Enter' && e.metaKey) save(slide.id)
              }}
            />
          ) : (
            <button
              key={slide.id}
              type="button"
              className="slide-card"
              aria-label={`Slide ${slide.lines.join(' / ')}`}
              disabled={!itemId || Boolean(pending)}
              onClick={() => {
                setError('')
                setText(slide.lines.join('\n'))
                setEditing(slide.id)
              }}
            >
              <Preview snapshot={slide.thumb} label={slide.lines.join('\n')} />
            </button>
          ),
        )}
      </div>
    </section>
  )
}

/** Arrangement strip (spec 8.5): play order; for a song in the service, remove an entry or add a section again. */
function Arrangement({ names, item, edit }: { edit: (change: SongEdit) => void; names: { key: string; name: string; color: string }[]; item: ItemView | null }) {
  const [adding, setAdding] = useState(false)
  const set = (sectionIds: string[]) => item && edit({ type: 'set_arrangement', itemId: item.id, sectionIds })
  return (
    <div className="arrangement glass" aria-label="Arrangement">
      <h3>Arrangement</h3>
      <div className="entries">
        {names.map((entry, i) => (
          <span key={entry.key} className="entry">
            <span className="swatch" style={{ background: entry.color }} />
            {entry.name}
            {item && (
              <button
                type="button"
                className="x"
                aria-label={`Remove ${entry.name} from the arrangement`}
                onClick={() => set(item.arrangement.filter((_, n) => n !== i))}
              >
                ×
              </button>
            )}
          </span>
        ))}
        {item && (
          <span className="anchor">
            <button type="button" className="entry add" onClick={() => setAdding(true)}>
              + section
            </button>
            {adding && (
              <Popover label="Add a section" onClose={() => setAdding(false)}>
                {item.sections.map((s) => (
                  <button
                    key={s.id}
                    type="button"
                    className="row"
                    onClick={() => {
                      setAdding(false)
                      set([...item.arrangement, s.id])
                    }}
                  >
                    {s.name}
                  </button>
                ))}
              </Popover>
            )}
          </span>
        )}
      </div>
    </div>
  )
}

const draftThumb = (slide: Snapshot['layers'][number]): Snapshot => ({
  layers: [{ kind: 'background', media: { type: 'media', ref: { type: 'builtin', id: 'aurora' } }, dim: 0, opacity: 1 }, slide],
  transition: { kind: 'cut' },
  at: 0,
})

/** OWN STYLE badge (A1 5): the song has its own lyric style. */
export const OwnStyle = () => <span className="own-style mono">Own style</span>

export interface Draft {
  title: string
  lyrics: string
}

/**
 * The Build view. `mode` is the song being worked on: a new paste ('new') or a song already in the service.
 * `draftSlide` turns draft lines into the slide layer a new song would get, so draft cards match the screens.
 */
export function Build({
  styling,
  view,
  lines,
  draft,
  setDraft,
  mode,
  setMode,
  draftSlide,
  onImport,
}: {
  styling: boolean
  view: ControlView
  lines: LinesPerSlide
  draft: Draft
  setDraft: (draft: Draft) => void
  mode: 'new' | 'item'
  setMode: (mode: 'new' | 'item') => void
  draftSlide: (lines: string[]) => Snapshot['layers'][number]
  /** Opens Import notes (spec 9.1). */
  onImport: () => void
}) {
  const [error, setError] = useState<string | null>(null)
  const item = mode === 'item' ? (view.items.find((i) => i.id === view.selectedItemId) ?? null) : null
  const [pending, setPending] = useState<SongEdit | null>(null)
  const applyEdit = (change: SongEdit) => {
    void act(change).then(result => {
      if (result && !result.ok) setError(result.error)
    })
  }
  const edit = (change: SongEdit) => item?.kind === 'song' ? setPending(change) : applyEdit(change)
  const split = useMemo(() => splitLyrics(draft.lyrics, lines), [draft.lyrics, lines])

  const clusters: Cluster[] = item
    ? item.sections.map((s) => ({ key: s.id, name: s.name, slides: s.slides }))
    : split.ok
      ? split.sections.map((s, n) => ({
          key: `${n}`,
          name: s.name,
          slides: s.slides.map((slideLines, i) => ({ id: `${n}-${i}`, lines: slideLines, thumb: draftThumb(draftSlide(slideLines)) })),
        }))
      : []
  const colorOf = (key: string) => SECTION_COLORS[clusters.findIndex((c) => c.key === key) % SECTION_COLORS.length] ?? SECTION_COLORS[0]
  const order = item ? item.arrangement : split.ok ? split.arrangement.map(String) : []
  const names = order.flatMap((key, i) => {
    const cluster = clusters.find((c) => c.key === key)
    return cluster ? [{ key: `${key}-${i}`, name: cluster.name, color: colorOf(key) ?? '' }] : []
  })
  const slideCount = order.reduce((n, key) => n + (clusters.find((c) => c.key === key)?.slides.length ?? 0), 0)
  const hint = draft.lyrics.length && !split.ok ? split.error : null

  const add = async () => {
    const result = await act({ type: 'add_song_from_lyrics', title: draft.title, lyrics: draft.lyrics, linesPerSlide: lines })
    if (!result) return
    if (!result.ok) {
      setError(result.error)
      return
    }
    setError(null)
    setDraft({ title: '', lyrics: '' })
    setMode('item')
  }

  return (
    <div className={`build${styling ? ' styling' : ''}`}>
      {mode === 'new' ? (
        <div className="paper" aria-label="Lyric paper">
          <div className="paper-head">
            <span className="mute">Pasted lyrics</span>
            <button type="button" className="btn" onClick={onImport}>Import notes</button>
            <input
              aria-label="Song title"
              placeholder="Song title"
              value={draft.title}
              onChange={(e) => setDraft({ ...draft, title: e.target.value })}
            />
          </div>
          <textarea
            aria-label="Lyrics"
            placeholder={PLACEHOLDER}
            value={draft.lyrics}
            spellCheck={false}
            onChange={(e) => {
              setError(null)
              setDraft({ ...draft, lyrics: e.target.value })
            }}
          />
          {(error ?? hint) && (
            <div className="paper-hint" role="status">
              {error ?? hint}
            </div>
          )}
        </div>
      ) : (
        <div className="paper collapsed glass">
          <MusicIcon />
          <strong>{item?.title}</strong>
          <span className="mute">Click a slide to edit it. It changes everywhere that section repeats.</span>
          {item?.notes.length ? (
            <ul className="notes-list" aria-label="Speaker notes">{item.notes.map((n, i) => <li key={i}>{n}</li>)}</ul>
          ) : null}
        </div>
      )}

      {pending && <SongScope title={item?.title ?? ''} onChoose={scope => {
        setPending(null)
        if (scope) applyEdit({ ...pending, scope })
      }} />}
      {item && error && <div role="alert" className="warn-text">{error}</div>}
      <div className="clusters" aria-label="Sections">
        {clusters.length ? (
          clusters.map((cluster) => <SectionCluster edit={edit} onScreen={view.onAir && view.onScreenItem === item?.id} key={`${item?.id ?? 'draft'}-${cluster.key}`} cluster={cluster} color={colorOf(cluster.key) ?? ''} itemId={item?.id ?? null} />)
        ) : (
          <div className="ghost-cluster">Slides appear here</div>
        )}
        {item?.kind !== 'text' && clusters.length > 0 && <Arrangement edit={edit} names={names} item={item} />}
      </div>

      {mode === 'new' && (
        <div className="build-footer glass">
          <span className="spark">✦</span>
          <div>
            <strong>
              {slideCount} {slideCount === 1 ? 'slide' : 'slides'} in {clusters.length} {clusters.length === 1 ? 'section' : 'sections'}
            </strong>
            <div className="mute">Change the order after you add it</div>
          </div>
          <button type="button" className="btn primary" disabled={!split.ok} onClick={() => void add()}>
            Add to service
          </button>
        </div>
      )}

      <div className="service-strip glass" role="tablist" aria-label="Service">
        {view.items.map((i) => (
          <button
            key={i.id}
            type="button"
            role="tab"
            className="service-tab"
            aria-selected={mode === 'item' && i.id === view.selectedItemId}
            onClick={() => {
              setMode('item')
              void act({ type: 'select_item', itemId: i.id })
            }}
          >
            <MusicIcon />
            {i.title}
            {i.style && <OwnStyle />}
          </button>
        ))}
        <button type="button" role="tab" className="service-tab new" aria-selected={mode === 'new'} onClick={() => setMode('new')}>
          + New song
        </button>
      </div>
    </div>
  )
}
