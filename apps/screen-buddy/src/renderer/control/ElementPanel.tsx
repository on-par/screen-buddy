// The designer's side panel: what to fill in, or, with something selected, how it looks.
import { useState, type ReactNode } from 'react'
import { designFiles, MAX_THEME_NAME, TEXT_SIZE, type DesignElement, type TextElement } from '../../shared/design'
import { change, copyElement, freeName, restack, type DesignDraft } from '../../shared/design-edit'
import { BUNDLED_FONTS, type ResolvedStyle } from '../../shared/style'
import type { ControlView } from '../../shared/view'
import { SpellTextarea } from './spelling/SpellField'
import { slideMedia } from '../../shared/media'
import { MediaChoice } from './MediaChoice'

export type Edit = (change: Partial<DesignDraft>, tag?: string) => void
interface Props {
  draft: DesignDraft
  edit: Edit
  view: ControlView
  /** Editing a theme: its fields stay empty, and its fixed text is what it says everywhere. */
  theme: boolean
}

const opacityOf = (color: string): number => Math.round((parseInt(color.slice(7) || 'FF', 16) / 255) * 100)
const withOpacity = (color: string, percent: number): string =>
  color.slice(0, 7).toUpperCase() + (percent >= 100 ? '' : Math.round((percent / 100) * 255).toString(16).padStart(2, '0').toUpperCase())

function Range({ label, value, min, max, step, text, onChange }: { label: string; value: number; min: number; max: number; step: number; text: string; onChange: (value: number) => void }) {
  return (
    <label className="design-row">
      <span>{label}</span>
      <input type="range" aria-label={label} aria-valuetext={text} min={min} max={max} step={step} value={value} onChange={(event) => onChange(event.currentTarget.valueAsNumber)} />
      <output className="mono">{text}</output>
    </label>
  )
}

function Color({ label, color, onChange }: { label: string; color: string; onChange: (color: string) => void }) {
  return (
    <label className="design-row">
      <span>{label}</span>
      <input type="color" aria-label={label} value={color.slice(0, 7).toLowerCase()} onChange={(event) => onChange(withOpacity(event.currentTarget.value, opacityOf(color)))} />
    </label>
  )
}

function Choice<T extends string>({ label, options, value, onChange }: { label: string; options: readonly (readonly [T, string])[]; value: T; onChange: (value: T) => void }) {
  return (
    <div className="design-row">
      <span>{label}</span>
      <div className="design-choice" role="group" aria-label={label}>
        {options.map(([option, name]) => <button key={option} type="button" aria-pressed={option === value} onClick={() => onChange(option)}>{name}</button>)}
      </div>
    </div>
  )
}

function Check({ label, hint, checked, onChange }: { label: string; hint?: string; checked: boolean; onChange: (on: boolean) => void }) {
  return (
    <label className="design-check">
      <input type="checkbox" checked={checked} onChange={(event) => onChange(event.currentTarget.checked)} />
      <span>{label}{hint && <small>{hint}</small>}</span>
    </label>
  )
}

/** What a text field says. */
function Words({ element, draft, edit, label = element.name }: Pick<Props, 'draft' | 'edit'> & { element: TextElement; label?: string }) {
  const value = element.words ? draft.words : element.text
  return (
    <label className="design-field">
      <span>{label}</span>
      <SpellTextarea aria-label={label} rows={element.words ? 4 : 2} value={value} onChange={(event) => {
        const text = event.currentTarget.value
        if (element.words) edit({ words: text }, 'words')
        else edit({ elements: change(draft.elements, element.id, (e) => (e.kind === 'text' ? { ...e, text } : e)) }, `text-${element.id}`)
      }} />
    </label>
  )
}

/** Nothing selected: every field to fill in, in reading order, then the background. */
export function FillIn(props: Props) {
  const { draft, edit, view, theme } = props
  const fields = draft.elements.filter((e) => e.kind !== 'shape' && !e.fixed && !theme).toSorted((a, b) => a.box.y - b.box.y || a.box.x - b.box.x)
  return (
    <>
      {theme ? <p className="mute">Click something on the slide to change it. Text stays empty here: each slide fills in its own.</p>
        : <h3>Fill in</h3>}
      {fields.map((e) => (e.kind === 'text' ? <Words key={e.id} element={e} draft={draft} edit={edit} /> : e.kind === 'picture' && (
        <div key={e.id} className="design-field">
          <span>{e.name}</span>
          <MediaChoice label={e.name} media={view.media} current={e.file?.path}
            onPick={(file) => edit({ elements: change(draft.elements, e.id, (old) => (old.kind === 'picture' ? { ...old, file } : old)) })} />
        </div>
      )))}
      <h3>Background</h3>
      <Background {...props} />
    </>
  )
}

function Background({ draft, edit, view, theme }: Props) {
  const spec = draft.background
  const kind = spec === null ? 'none' : spec.media.type === 'color' ? 'color' : 'media'
  const file = spec?.media.type === 'media' && spec.media.ref.type === 'file' ? spec.media.ref.path : undefined
  return (
    <>
      <div className="design-choice" role="group" aria-label="Background">
        <button type="button" aria-pressed={kind === 'none'} onClick={() => edit({ background: null })}>{theme ? 'Leave as it is' : 'From the service'}</button>
        <button type="button" aria-pressed={kind === 'color'} onClick={() => edit({ background: { media: { type: 'color', value: '#14161D' }, dim: 0 } })}>Color</button>
      </div>
      {spec?.media.type === 'color' && <Color label="Background color" color={spec.media.value} onChange={(value) => edit({ background: { ...spec, media: { type: 'color', value } } }, 'background')} />}
      <MediaChoice videos label="Background media" media={view.media} current={file} onPick={(picked) => edit({ background: slideMedia(picked, view.defaultBackground.spec) })} />
      {kind === 'media' && spec && <Range label="Dim" min={0} max={80} step={1} value={Math.round(spec.dim * 100)} text={`${Math.round(spec.dim * 100)}%`} onChange={(dim) => edit({ background: { ...spec, dim: dim / 100 } }, 'dim')} />}
    </>
  )
}

/** The selected element: its words or picture, its look, and its place in the stack. */
export function ElementPanel({ element, draft, edit, view, theme, fonts, select }: Props & { element: DesignElement; fonts: string[]; select: (id: string | null) => void }) {
  const { elements } = draft
  const [named] = useState(element.name)
  const at = elements.indexOf(element)
  const set = (next: (e: DesignElement) => DesignElement, tag?: string) => edit({ elements: change(elements, element.id, next) }, tag && `${tag}-${element.id}`)
  let look: ReactNode
  if (element.kind === 'text') {
    const { style } = element
    const restyle = (part: Partial<ResolvedStyle>, tag?: string) => set((e) => (e.kind === 'text' ? { ...e, style: { ...e.style, ...part } } : e), tag)
    const families = [...new Set([...BUNDLED_FONTS, style.font.family, ...fonts])]
    look = (
      <>
        {!element.fixed && theme ? null : <Words element={element} draft={draft} edit={edit} label="Text" />}
        <label className="design-row">
          <span>Font</span>
          <select aria-label="Font" value={style.font.family} onChange={(event) => restyle({ font: { ...style.font, family: event.currentTarget.value } })}>
            {families.map((family) => <option key={family}>{family}</option>)}
          </select>
          <button type="button" className="btn" aria-label="Bold" aria-pressed={style.font.bold} onClick={() => restyle({ font: { ...style.font, bold: !style.font.bold } })}>B</button>
        </label>
        <Range label="Size" min={TEXT_SIZE.min} max={TEXT_SIZE.max} step={0.1} value={style.size} text={style.size.toFixed(1)} onChange={(size) => restyle({ size }, 'size')} />
        <Color label="Color" color={style.color} onChange={(color) => restyle({ color }, 'color')} />
        <Choice label="Align" options={[['left', 'Left'], ['center', 'Center'], ['right', 'Right']]} value={style.align} onChange={(align) => restyle({ align })} />
        <Choice label="In its box" options={[['top', 'Top'], ['middle', 'Middle'], ['lower', 'Bottom']]} value={style.position.mode === 'custom' ? 'middle' : style.position.mode} onChange={(mode) => restyle({ position: { mode } })} />
        <Range label="Line spacing" min={1} max={1.8} step={0.02} value={style.lineSpacing} text={style.lineSpacing.toFixed(2)} onChange={(lineSpacing) => restyle({ lineSpacing }, 'spacing')} />
        <Choice label="Shadow" options={[['off', 'Off'], ['soft', 'Soft'], ['strong', 'Strong']]} value={style.shadow} onChange={(shadow) => restyle({ shadow })} />
        <Check label="ALL CAPS" checked={style.caps} onChange={(caps) => restyle({ caps })} />
      </>
    )
  } else if (element.kind === 'picture') {
    look = (
      <>
        {!element.fixed && theme ? null : <MediaChoice label="Picture" media={view.media} current={element.file?.path} onPick={(file) => set((e) => (e.kind === 'picture' ? { ...e, file } : e))} />}
        {designFiles([element]).length > 0 && <button type="button" className="btn" onClick={() => set((e) => (e.kind === 'picture' ? { ...e, file: null } : e))}>Take the picture out</button>}
        <Choice label="Picture" options={[['fill', 'Fill the box'], ['fit', 'Show all of it']]} value={element.fit} onChange={(fit) => set((e) => (e.kind === 'picture' ? { ...e, fit } : e))} />
      </>
    )
  } else {
    look = (
      <>
        <Color label="Color" color={element.color} onChange={(color) => set((e) => (e.kind === 'shape' ? { ...e, color } : e), 'color')} />
        <Range label="Opacity" min={5} max={100} step={1} value={opacityOf(element.color)} text={`${opacityOf(element.color)}%`}
          onChange={(value) => set((e) => (e.kind === 'shape' ? { ...e, color: withOpacity(e.color, value) } : e), 'opacity')} />
      </>
    )
  }
  return (
    <>
      <button type="button" className="design-back" onClick={() => select(null)}>← All fields</button>
      <label className="design-field">
        <span>Name</span>
        <input key={element.id} aria-label="Name" maxLength={MAX_THEME_NAME} defaultValue={element.name} onChange={(event) => {
          // Kept while typing: ⌘Enter and a click on the slide can come before the field loses the focus.
          const name = freeName(elements, event.currentTarget.value.trim() || named, element.id)
          set((e) => ({ ...e, name }), 'name')
        }} onBlur={(event) => {
          event.currentTarget.value = element.name
        }} />
      </label>
      {look}
      {element.kind !== 'shape' && !(element.kind === 'text' && element.words) && (
        <Check label="Same on every slide" hint="Kept in the theme, like a church name or logo" checked={element.fixed === true} onChange={(on) => set((e) => {
          if (e.kind === 'shape') return e
          const { fixed: _fixed, ...rest } = e
          return on ? { ...rest, fixed: true } : rest
        })} />
      )}
      <div className="design-actions">
        <button type="button" className="btn" disabled={at === elements.length - 1} onClick={() => edit({ elements: restack(elements, element.id, 1) })}>Bring forward</button>
        <button type="button" className="btn" disabled={at === 0} onClick={() => edit({ elements: restack(elements, element.id, -1) })}>Send back</button>
        <button type="button" className="btn" title="⌘D" onClick={() => {
          const copy = copyElement(elements, element.id)
          edit({ elements: copy.elements })
          select(copy.id)
        }}>Duplicate</button>
        <button type="button" className="btn destructive" title="Delete" onClick={() => {
          edit({ elements: elements.filter((e) => e !== element) })
          select(null)
        }}>Delete</button>
      </div>
    </>
  )
}
