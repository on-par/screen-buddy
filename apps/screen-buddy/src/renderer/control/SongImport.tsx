// Song import: pick ProPresenter text exports or SongSelect files, review the songs, add the ticked ones to the library.
// A thin adapter: main reads and matches the files; nothing changes until Add (`import_songs`).
import { useEffect, useRef, useState } from 'react'
import { splitLyrics, type LinesPerSlide } from '../../shared/lyrics'
import type { ImportedSong, SongFiles } from '../../shared/song-import'
import { warn } from '../../shared/warn'
import { act } from './parts'
import { SpellInput } from './spelling/SpellField'
import './song-import.css'

/** The Import songs button's click, and the review it opens. */
export function useSongImport() {
  const [files, setFiles] = useState<SongFiles | null>(null)
  return {
    pick: () => void window.songs.pick().then(setFiles, (error: unknown) => warn('songs-pick', error)),
    review: files && <SongReview files={files} close={() => setFiles(null)} />,
  }
}

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`

function matchText({ match }: ImportedSong): string {
  if (match.kind === 'new') return ''
  return match.kind === 'same' ? 'Already in your library' : `“${match.title}” is in your library with differences. Tick to add this version too.`
}

function SongRow({ song, title, setTitle, checked, toggle, lines }: {
  song: ImportedSong
  title: string
  setTitle: (title: string) => void
  checked: boolean
  toggle: () => void
  lines: LinesPerSlide
}) {
  const split = splitLyrics(song.lyrics, lines)
  const sections = split.ok ? split.sections : []
  const { authors, copyright, ccli } = song.credits
  const credits = [authors, copyright, ccli && `CCLI ${ccli}`].filter(Boolean).join(' · ')
  const known = song.match.kind === 'same'
  return (
    <li aria-label={song.title}>
      <input type="checkbox" aria-label={`Import ${song.title}`} checked={checked} disabled={known} onChange={toggle} />
      <div>
        <SpellInput aria-label="Song title" value={title} disabled={known} onChange={(e) => setTitle(e.target.value)} />
        {credits && <span className="mute">{credits}</span>}
        {song.match.kind !== 'new' && <span className={known ? 'mute' : 'warn-text'}>{matchText(song)}</span>}
        <details>
          <summary>{plural(sections.length, 'section')}, {plural(sections.reduce((n, s) => n + s.slides.length, 0), 'slide')}</summary>
          {sections.map((section) => (
            <section key={section.name}>
              <strong>{section.name}</strong>
              {section.slides.map((slide, i) => <p key={i}>{slide.join('\n')}</p>)}
            </section>
          ))}
        </details>
      </div>
      <span className="mute file">{song.file}</span>
    </li>
  )
}

function SongReview({ files, close }: { files: SongFiles; close: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null)
  useEffect(() => { dialog.current?.showModal() }, [])
  const [rows, setRows] = useState(() => files.songs.map((song) => ({ song, title: song.title, checked: song.match.kind === 'new' })))
  const [lines, setLines] = useState<LinesPerSlide | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const change = (index: number, next: { title?: string; checked?: boolean }) =>
    setRows((all) => all.map((row, i) => (i === index ? { ...row, ...next } : row)))
  const chosen = rows.filter((row) => row.checked)
  const add = async () => {
    setBusy(true)
    const result = await act({
      type: 'import_songs',
      songs: chosen.map(({ song, title }) => ({ title, lyrics: song.lyrics, linesPerSlide: lines ?? song.linesPerSlide, credits: song.credits })),
    })
    setBusy(false)
    if (result?.ok) close()
    else setError(result?.error ?? 'Could not import the songs.')
  }
  return (
    <dialog ref={dialog} className="song-import panel" aria-label="Import songs" onCancel={close}>
      <header>
        <h2>Import songs</h2>
        <label>Lines per slide{' '}
          <select value={lines ?? ''} onChange={(e) => setLines(([1, 2, 3, 4] as const).find((n) => String(n) === e.target.value) ?? null)}>
            <option value="">Automatic</option>
            {[1, 2, 3, 4].map((n) => <option key={n} value={n}>{n}</option>)}
          </select>
        </label>
      </header>
      {files.problems.length > 0 && (
        <ul className="problems" aria-label="Not imported">
          {files.problems.map(({ name, error: why }, i) => <li key={i}><strong>{name}</strong> {why}</li>)}
        </ul>
      )}
      <ul className="songs" aria-label="Songs found">
        {rows.map((row, i) => (
          <SongRow key={i} song={row.song} title={row.title} checked={row.checked} lines={lines ?? row.song.linesPerSlide}
            setTitle={(title) => change(i, { title })} toggle={() => change(i, { checked: !row.checked })} />
        ))}
        {!rows.length && <li>No songs to import.</li>}
      </ul>
      {error && <span role="alert" className="warn-text">{error}</span>}
      <footer>
        <button type="button" className="btn" onClick={close}>Cancel</button>
        <button type="button" className="btn primary" disabled={busy || !chosen.length} onClick={() => void add()}>
          Add {plural(chosen.length, 'song')} to library
        </button>
      </footer>
    </dialog>
  )
}
