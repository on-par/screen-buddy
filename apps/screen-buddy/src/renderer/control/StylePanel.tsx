// The Lyric Style panel (addendum A1): a thin adapter that shows the effective style at the chosen scope
// and sends set_lyric_style, reset_lyric_style and apply_style_to_all_songs. No style logic lives here.
import { useState, type CSSProperties, type JSX, type KeyboardEvent, type ReactNode } from 'react'
import type { Action, Snapshot, StyleScope } from '../../shared/model'
import type { ControlView } from '../../shared/view'
import {
  BUNDLED_FONTS,
  ownFields,
  resolveStyle,
  type Align,
  type LyricStyle,
  type OutlineWidth,
  type Position,
  type ResolvedStyle,
  type Shadow,
  type StyleField,
} from '../../shared/style'
import { Popover, act } from './parts'
import { Preview } from './Preview'
import './style-panel.css'

// Local Font Access API (Q-U): typed here, narrowly, because the DOM lib does not ship it yet.
interface LocalFontData {
  family: string
}
type LocalFontsWindow = Window & { queryLocalFonts: () => Promise<LocalFontData[]> }
const hasLocalFonts = (w: Window): w is LocalFontsWindow => 'queryLocalFonts' in w && typeof w.queryLocalFonts === 'function'

const LABELS: Record<StyleField, string> = {
  font: 'Font',
  size: 'Size',
  color: 'Color',
  align: 'Align',
  position: 'Position',
  lineSpacing: 'Spacing',
  shadow: 'Shadow',
  outline: 'Outline',
  caps: 'ALL CAPS',
}
const SCOPES: { scope: StyleScope; label: string }[] = [
  { scope: 'item', label: 'This song' },
  { scope: 'service', label: 'This service' },
  { scope: 'app', label: 'All songs' },
]
const RESET_ALL: Record<StyleScope, string> = {
  item: 'Reset all to service style',
  service: 'Reset all to the all-songs style',
  app: 'Reset all to the built-in style',
}
const COLORS = ['#FFFFFF', '#FFFBE8', '#FFE27A', '#9FF3DF', '#BCD0FF', '#000000']
const OUTLINE_COLORS = ['#0A0B12', '#FFFFFF', '#FF4D6A']
const ALIGNS: Align[] = ['left', 'center', 'right']
const POSITIONS: { mode: Position['mode']; label: string }[] = [
  { mode: 'top', label: 'Top' },
  { mode: 'middle', label: 'Middle' },
  { mode: 'lower', label: 'Lower third' },
  { mode: 'custom', label: 'Custom' },
]
const SHADOWS: { value: Shadow; label: string; summary: string }[] = [
  { value: 'off', label: 'Off', summary: 'No shadow' },
  { value: 'soft', label: 'Soft', summary: 'Soft shadow' },
  { value: 'strong', label: 'Strong', summary: 'Strong shadow' },
]
const OUTLINES: { value: OutlineWidth; label: string; summary: string }[] = [
  { value: 'off', label: 'Off', summary: 'no outline' },
  { value: 'thin', label: 'Thin', summary: 'thin outline' },
  { value: 'medium', label: 'Medium', summary: 'medium outline' },
  { value: 'thick', label: 'Thick', summary: 'thick outline' },
]
const HEX = /^#?([0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/

/** The CSS family a font name is drawn with in the panel (bundled names map to their fontsource families). */
const cssFamily = (family: string): string =>
  `"${BUNDLED_FONTS.includes(family) ? `${family} Variable` : family.replace(/["'\\]/g, '')}", "Inter Variable", sans-serif`

const joinNames = (names: string[]): string =>
  names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names.at(-1) ?? ''}`

const send = (action: Action) => void act(action)

const round = (value: number, places: number): number => Number(value.toFixed(places))

type LocalFonts = { state: 'idle' | 'loading' | 'error' } | { state: 'ready'; families: string[] }

export function StylePanel(props: {
  view: ControlView
  /** The song being styled, or null (then scope starts on This service and This song is disabled). */
  itemId: string | null
  /** Lines of the slide to show in the preview (the selected song's first slide, or a sample). */
  previewLines: string[]
  onClose: () => void
}): JSX.Element {
  const { view, itemId, previewLines, onClose } = props
  const item = itemId === null ? undefined : view.items.find((i) => i.id === itemId)

  const [scope, setScope] = useState<StyleScope>(itemId ? 'item' : 'service')
  const [scopeFor, setScopeFor] = useState(itemId)
  if (scopeFor !== itemId) {
    setScopeFor(itemId)
    setScope(itemId ? 'item' : 'service')
  }
  const activeScope: StyleScope = scope === 'item' && !item ? 'service' : scope

  const itemStyle = item?.style ?? undefined
  const serviceStyle = view.serviceStyle ?? undefined
  const appStyle = view.appStyle
  const effective: ResolvedStyle =
    activeScope === 'item'
      ? resolveStyle(itemStyle, serviceStyle, appStyle)
      : activeScope === 'service'
        ? resolveStyle(serviceStyle, appStyle)
        : resolveStyle(appStyle)
  const own = ownFields(activeScope === 'item' ? itemStyle : activeScope === 'service' ? serviceStyle : appStyle)

  const snapshot: Snapshot = {
    layers: [
      { kind: 'background', media: { type: 'media', ref: { type: 'builtin', id: 'aurora' } }, dim: 0, opacity: 1 },
      { kind: 'slide', lines: previewLines, opacity: 1, style: effective },
    ],
    transition: { kind: 'cut' },
    at: 0,
  }

  const target = (): { scope: StyleScope; itemId?: string } =>
    activeScope === 'item' && item ? { scope: 'item', itemId: item.id } : { scope: activeScope }
  const set = (style: LyricStyle) => send({ type: 'set_lyric_style', ...target(), style })
  const reset = (fields?: StyleField[]) =>
    send(fields ? { type: 'reset_lyric_style', ...target(), fields } : { type: 'reset_lyric_style', ...target() })

  const itemOwn = ownFields(itemStyle)
  const ownItems = view.items.filter((i) => ownFields(i.style ?? undefined).length > 0)
  const [menu, setMenu] = useState<'font' | 'reset' | 'apply' | null>(null)
  const closeMenu = () => setMenu(null)
  const [expanded, setExpanded] = useState(false)
  const [localFonts, setLocalFonts] = useState<LocalFonts>({ state: 'idle' })

  /** Lists this Mac's font families (Q-U), once, when the font menu first opens or on Try again. */
  const loadFonts = () => {
    if (!hasLocalFonts(window)) {
      console.warn('[screen-buddy] list-fonts failed code=unavailable')
      setLocalFonts({ state: 'error' })
      return
    }
    setLocalFonts({ state: 'loading' })
    window.queryLocalFonts().then(
      (fonts) => {
        const families = [...new Set(fonts.map((f) => f.family))].filter((f) => !BUNDLED_FONTS.includes(f)).toSorted((a, b) => a.localeCompare(b))
        setLocalFonts({ state: 'ready', families })
      },
      (error: unknown) => {
        console.warn(`[screen-buddy] list-fonts failed code=${error instanceof Error ? error.name : 'unavailable'}`)
        setLocalFonts({ state: 'error' })
      },
    )
  }
  const toggleFontMenu = () => {
    if (menu !== 'font' && localFonts.state === 'idle') loadFonts()
    setMenu(menu === 'font' ? null : 'font')
  }

  const applyAll = () => {
    setMenu(null)
    send(activeScope === 'item' && item ? { type: 'apply_style_to_all_songs', from: 'item', itemId: item.id } : { type: 'apply_style_to_all_songs', from: activeScope })
  }

  const row = (field: StyleField, label: string, control: ReactNode) => (
    <div className="sp-row">
      <span className="sp-label">{label}</span>
      <span className={`sp-dot${own.includes(field) ? ' on' : ''}`} aria-hidden="true" />
      <div className="sp-control">{control}</div>
      {own.includes(field) ? (
        <button type="button" className="sp-reset" aria-label={`Reset ${label}`} title={`Reset ${label}`} onClick={() => reset([field])}>
          <ResetIcon />
        </button>
      ) : (
        <span className="sp-reset-gap" />
      )}
    </div>
  )

  const caption = {
    item: `Changes here affect “${item?.title ?? ''}” only.`,
    service: "Changes here affect every song in this service that doesn't have its own style.",
    app: 'Changes here are the starting style for every service on this Mac.',
  }[activeScope]

  const shadowSummary = SHADOWS.find((s) => s.value === effective.shadow)?.summary ?? ''
  const outlineSummary = OUTLINES.find((o) => o.value === effective.outline.width)?.summary ?? ''
  const summary = `${shadowSummary} · ${outlineSummary}${effective.caps ? ' · all caps' : ''}`

  return (
    <aside className="style-panel glass" aria-label="Lyric style">
      <header className="sp-head">
        <div className="sp-tabs" role="tablist" aria-label="Style panel tabs">
          <button type="button" role="tab" aria-selected="true" className="sp-tab">
            <TextIcon /> Lyrics
          </button>
          <button type="button" role="tab" aria-selected="false" aria-disabled="true" className="sp-tab" tabIndex={-1}>
            <ImageIcon /> Background
          </button>
        </div>
        <button type="button" className="sp-close" aria-label="Close style panel" onClick={onClose}>
          <CloseIcon />
        </button>
      </header>

      <div className="sp-body">
        <div className="sp-subject">
          <span className="sp-title">{item ? item.title : 'This service'}</span>
          {item && itemOwn.length > 0 ? (
            <span className="sp-badge own" title={`Own: ${itemOwn.map((f) => LABELS[f]).join(', ')}`}>
              <BrushIcon /> OWN STYLE
            </span>
          ) : (
            <span className="sp-badge">{ownFields(serviceStyle).length > 0 ? 'SERVICE STYLE' : 'ALL SONGS'}</span>
          )}
          {item && itemOwn.length > 0 && (
            <button type="button" className="sp-link" onClick={() => send({ type: 'reset_lyric_style', scope: 'item', itemId: item.id })}>
              Use service style
            </button>
          )}
        </div>

        <div className="sp-seg sp-scope" role="group" aria-label="Style scope">
          {SCOPES.map((s) => (
            <button
              key={s.scope}
              type="button"
              aria-pressed={activeScope === s.scope}
              disabled={s.scope === 'item' && !item}
              onClick={() => setScope(s.scope)}
            >
              {s.label}
            </button>
          ))}
        </div>
        <p className="sp-caption">{caption}</p>

        <div className="sp-preview">
          <Preview snapshot={snapshot} label={previewLines.join(' / ') || 'Style preview'} />
          <div className="sp-safe" aria-hidden="true" />
        </div>
        <p className="sp-preview-caption">
          <span className="sp-live-dot" aria-hidden="true" />
          Main · live preview
          {view.onAir && <span className="sp-onair">Changes reach the screens within 1 second.</span>}
        </p>

        <div className="sp-rows">
          {row(
            'font',
            'Font',
            <div className="sp-font">
              <button
                type="button"
                className="sp-select"
                aria-label={`Font, ${effective.font.family}`}
                aria-haspopup="dialog"
                aria-expanded={menu === 'font'}
                style={{ fontFamily: cssFamily(effective.font.family) }}
                onClick={toggleFontMenu}
              >
                <span>{effective.font.family}</span>
                <ChevronIcon />
              </button>
              <button
                type="button"
                className="sp-icon-btn sp-bold"
                aria-label="Bold"
                aria-pressed={effective.font.bold}
                onClick={() => set({ font: { family: effective.font.family, bold: !effective.font.bold } })}
              >
                B
              </button>
              {menu === 'font' && (
                <FontMenu
                  current={effective.font.family}
                  local={localFonts}
                  onRetry={loadFonts}
                  onClose={closeMenu}
                  onPick={(family) => {
                    setMenu(null)
                    set({ font: { family, bold: effective.font.bold } })
                  }}
                />
              )}
            </div>,
          )}
          {row(
            'size',
            'Size',
            <Slider label="Size" min={2.5} max={9} step={0.1} value={effective.size} text={`${effective.size.toFixed(1)}%`} onChange={(v) => set({ size: round(v, 1) })} />,
          )}
          {row(
            'color',
            'Color',
            <div className="sp-colors">
              {COLORS.map((c) => (
                <button
                  key={c}
                  type="button"
                  className="sp-swatch"
                  aria-label={`Color ${c}`}
                  aria-pressed={effective.color.toUpperCase() === c}
                  style={{ background: c }}
                  onClick={() => set({ color: c })}
                />
              ))}
              <HexField color={effective.color} onColor={(color) => set({ color })} />
            </div>,
          )}
          {row(
            'align',
            'Align',
            <div className="sp-aligns">
              {ALIGNS.map((a) => (
                <button key={a} type="button" className="sp-icon-btn" aria-label={`Align ${a}`} aria-pressed={effective.align === a} onClick={() => set({ align: a })}>
                  <AlignIcon align={a} />
                </button>
              ))}
            </div>,
          )}
          {row(
            'position',
            'Position',
            <div className="sp-seg" role="group" aria-label="Position">
              {POSITIONS.map((p) => (
                <button
                  key={p.mode}
                  type="button"
                  aria-pressed={effective.position.mode === p.mode}
                  onClick={() => set({ position: p.mode === 'custom' ? { mode: 'custom', offset: 50 } : { mode: p.mode } })}
                >
                  {p.label}
                </button>
              ))}
            </div>,
          )}
          {effective.position.mode === 'custom' &&
            row(
              'position',
              'Offset',
              <Slider
                label="Offset"
                min={10}
                max={90}
                step={1}
                value={effective.position.offset}
                text={`${Math.round(effective.position.offset)}%`}
                onChange={(v) => set({ position: { mode: 'custom', offset: Math.round(v) } })}
              />,
            )}
          {row(
            'lineSpacing',
            'Spacing',
            <Slider label="Spacing" min={1} max={1.8} step={0.02} value={effective.lineSpacing} text={effective.lineSpacing.toFixed(2)} onChange={(v) => set({ lineSpacing: round(v, 2) })} />,
          )}
        </div>

        {effective.shadow === 'off' && effective.outline.width === 'off' && (
          <p className="sp-hint">The background is bright. A shadow or outline keeps white text readable.</p>
        )}

        <div className={`sp-expander${expanded ? ' open' : ''}`}>
          <button type="button" className="sp-expander-head" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
            <ChevronIcon right />
            <span className="sp-expander-title">Shadow and outline</span>
            <span className="sp-expander-summary">{summary}</span>
          </button>
          {expanded && (
            <div className="sp-rows">
              {row(
                'shadow',
                'Shadow',
                <div className="sp-seg" role="group" aria-label="Shadow">
                  {SHADOWS.map((s) => (
                    <button key={s.value} type="button" aria-pressed={effective.shadow === s.value} onClick={() => set({ shadow: s.value })}>
                      {s.label}
                    </button>
                  ))}
                </div>,
              )}
              {row(
                'outline',
                'Outline',
                <div className="sp-outline">
                  <div className="sp-seg" role="group" aria-label="Outline">
                    {OUTLINES.map((o) => (
                      <button
                        key={o.value}
                        type="button"
                        aria-pressed={effective.outline.width === o.value}
                        onClick={() => set({ outline: { width: o.value, color: effective.outline.color } })}
                      >
                        {o.label}
                      </button>
                    ))}
                  </div>
                  <div className="sp-colors">
                    {OUTLINE_COLORS.map((c) => (
                      <button
                        key={c}
                        type="button"
                        className="sp-swatch"
                        aria-label={`Outline color ${c}`}
                        aria-pressed={effective.outline.color.toUpperCase() === c}
                        style={{ background: c }}
                        onClick={() => set({ outline: { width: effective.outline.width, color: c } })}
                      />
                    ))}
                    <span className="sp-hex-value mono">{effective.outline.color.toUpperCase()}</span>
                  </div>
                </div>,
              )}
              {row(
                'caps',
                'ALL CAPS',
                <div className="sp-caps">
                  <button
                    type="button"
                    role="switch"
                    className="sp-switch"
                    aria-label="ALL CAPS"
                    aria-checked={effective.caps}
                    onClick={() => set({ caps: !effective.caps })}
                  >
                    <span />
                  </button>
                  <span className="sp-caps-hint">Display only.</span>
                </div>,
              )}
            </div>
          )}
        </div>
      </div>

      <footer className="sp-foot">
        <div className="sp-anchor">
          <button type="button" className="btn" aria-haspopup="menu" aria-expanded={menu === 'reset'} onClick={() => setMenu(menu === 'reset' ? null : 'reset')}>
            <ResetIcon /> Reset
          </button>
          {menu === 'reset' && (
            <Popover label="Reset" className="sp-up" onClose={closeMenu}>
              <button
                type="button"
                className="row"
                onClick={() => {
                  setMenu(null)
                  reset()
                }}
              >
                <span className="sp-menu-item">
                  <ResetIcon /> {RESET_ALL[activeScope]}
                </span>
              </button>
            </Popover>
          )}
        </div>
        <div className="sp-anchor">
          <button type="button" className="btn primary" onClick={() => (ownItems.length > 0 ? setMenu('apply') : applyAll())}>
            Apply to all songs
          </button>
          {menu === 'apply' && (
            <Popover label="Apply this style to all songs?" className="sp-up right sp-confirm" onClose={closeMenu}>
              <h3>Apply this style to all songs?</h3>
              <p className="sp-confirm-body">
                {ownItems.length} {ownItems.length === 1 ? 'song has its' : 'songs have their'} own style: <strong>{joinNames(ownItems.map((i) => i.title))}</strong>. They will use the
                service style instead. You can undo this in one step.
              </p>
              <div className="buttons">
                <button type="button" className="btn" onClick={closeMenu}>
                  Cancel
                </button>
                <button type="button" className="btn primary" onClick={applyAll}>
                  Apply to all songs
                </button>
              </div>
            </Popover>
          )}
        </div>
      </footer>
    </aside>
  )
}

function Slider(props: { label: string; min: number; max: number; step: number; value: number; text: string; onChange: (value: number) => void }) {
  const { label, min, max, step, value, text, onChange } = props
  const fill: CSSProperties & Record<'--fill', string> = { '--fill': `${(((value - min) / (max - min)) * 100).toFixed(1)}%` }
  return (
    <div className="sp-slider">
      <input
        type="range"
        aria-label={label}
        min={min}
        max={max}
        step={step}
        value={value}
        style={fill}
        onChange={(event) => onChange(Number(event.currentTarget.value))}
      />
      <span className="sp-value mono">{text}</span>
    </div>
  )
}

/** Hex field: sends '#RRGGBB' (or '#RRGGBBAA') uppercase on valid input; invalid input keeps the last good color. */
function HexField({ color, onColor }: { color: string; onColor: (color: string) => void }) {
  const [draft, setDraft] = useState<string | null>(null)
  const shown = draft ?? color.replace('#', '').toUpperCase()
  const invalid = draft !== null && !HEX.test(draft.trim())
  return (
    <span className="sp-hex">
      <input
        className={`sp-hex-input mono${invalid ? ' invalid' : ''}`}
        aria-label="Hex color"
        aria-invalid={invalid}
        spellCheck={false}
        maxLength={9}
        value={shown}
        onChange={(event) => {
          const text = event.currentTarget.value
          setDraft(text)
          const match = HEX.exec(text.trim())
          if (match?.[1] !== undefined) onColor(`#${match[1].toUpperCase()}`)
        }}
        onBlur={() => {
          if (!invalid) setDraft(null)
        }}
      />
      {invalid && <span className="sp-hex-error">Use 6 letters or numbers, like FFFBE8.</span>}
    </span>
  )
}

function FontMenu(props: { current: string; local: LocalFonts; onRetry: () => void; onPick: (family: string) => void; onClose: () => void }) {
  const { current, local, onRetry, onPick, onClose } = props
  const [query, setQuery] = useState('')
  const [active, setActive] = useState(0)

  const needle = query.trim().toLowerCase()
  const matches = (family: string) => family.toLowerCase().includes(needle)
  const bundled = BUNDLED_FONTS.filter(matches)
  const mac = local.state === 'ready' ? local.families.filter(matches) : []
  const all = [...bundled, ...mac]

  const onKey = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'ArrowDown') {
      event.preventDefault()
      setActive(Math.min(active + 1, all.length - 1))
    } else if (event.key === 'ArrowUp') {
      event.preventDefault()
      setActive(Math.max(active - 1, 0))
    } else if (event.key === 'Enter') {
      const family = all[active]
      if (family !== undefined) onPick(family)
    }
  }

  const option = (family: string, index: number, tag?: string) => (
    <button
      key={family}
      type="button"
      className={`sp-font-option${index === active ? ' active' : ''}`}
      aria-current={family === current ? 'true' : undefined}
      style={{ fontFamily: cssFamily(family) }}
      onMouseEnter={() => setActive(index)}
      onClick={() => onPick(family)}
    >
      <span>{family}</span>
      {family === current ? <CheckIcon /> : tag && <small className="mono">{tag}</small>}
    </button>
  )

  return (
    <Popover label="Fonts" className="sp-font-menu" onClose={onClose}>
      <label className="sp-search">
        <SearchIcon />
        <input
          // oxlint-disable-next-line jsx-a11y/no-autofocus -- the menu opens to type a font name
          autoFocus
          aria-label="Search fonts"
          placeholder="Search fonts"
          value={query}
          onChange={(event) => {
            setQuery(event.currentTarget.value)
            setActive(0)
          }}
          onKeyDown={onKey}
        />
      </label>
      <div className="sp-font-section mono">Bundled with Screen Buddy</div>
      {bundled.map((f, i) => option(f, i, 'Bundled'))}
      <div className="sp-font-section mono">On this Mac</div>
      {local.state === 'loading' && (
        <div className="sp-font-loading">
          <span className="sp-skeleton" />
          <span className="sp-skeleton" />
          <span className="sp-skeleton" />
          <span className="sp-spinner-line">
            <span className="sp-spinner" aria-hidden="true" /> Finding fonts on this Mac…
          </span>
        </div>
      )}
      {local.state === 'error' && (
        <div className="sp-warn-row" role="alert">
          <WarnIcon />
          <span>
            Couldn't list this Mac's fonts. The bundled fonts still work.{' '}
            <button type="button" className="sp-link" onClick={onRetry}>
              Try again
            </button>
          </span>
        </div>
      )}
      {mac.map((f, i) => option(f, bundled.length + i))}
      <p className="sp-font-note">Fonts from this Mac won't travel with the service file. Another Mac without the font shows Inter and lists it in Check service.</p>
    </Popover>
  )
}

// Small inline icons (stroke follows currentColor).
const Svg = ({ children, size = 14 }: { children: ReactNode; size?: number }) => (
  <svg width={size} height={size} viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    {children}
  </svg>
)
const TextIcon = () => (
  <Svg size={12}>
    <path d="M3 3h10M8 3v10" />
  </Svg>
)
const ImageIcon = () => (
  <Svg size={12}>
    <rect x="2.5" y="2.5" width="11" height="11" rx="2" />
    <path d="M2.5 11l3.5-3.5 3 3 2-2 2.5 2.5" />
  </Svg>
)
const CloseIcon = () => (
  <Svg>
    <path d="M4 4l8 8M12 4l-8 8" />
  </Svg>
)
const ChevronIcon = ({ right = false }: { right?: boolean }) => (
  <Svg size={12}>
    <path d={right ? 'M6 4l4 4-4 4' : 'M4 6l4 4 4-4'} />
  </Svg>
)
const ResetIcon = () => (
  <Svg size={12}>
    <path d="M3 8a5 5 0 1 0 1.5-3.5M3 2.5v3h3" />
  </Svg>
)
const BrushIcon = () => (
  <Svg size={10}>
    <path d="M13 3L7 9M7 9l-1.5 1.5c-1 1-2.5.5-3 2.5 2 0 3.5-.5 4.5-1.5L8.5 10.5z" />
  </Svg>
)
const CheckIcon = () => (
  <Svg size={12}>
    <path d="M3.5 8.5l3 3 6-7" />
  </Svg>
)
const SearchIcon = () => (
  <Svg size={13}>
    <circle cx="7" cy="7" r="4.5" />
    <path d="M10.5 10.5L14 14" />
  </Svg>
)
const WarnIcon = () => (
  <Svg>
    <path d="M8 2l6.5 11.5h-13zM8 6.5v3.5M8 12v.01" />
  </Svg>
)
const AlignIcon = ({ align }: { align: Align }) => {
  const short = align === 'left' ? 'M3 8h7' : align === 'right' ? 'M6 8h7' : 'M4.5 8h7'
  return (
    <Svg>
      <path d={`M3 4h10 ${short} M3 12h10`} />
    </Svg>
  )
}
