import { useLayoutEffect, useRef } from 'react'
import { createPortal } from 'react-dom'
import { choose, closeSpellMenu, useSpellMenu, wordActions, type MenuState } from './menu'

/** The word menu (spec 12.2): suggestions, best first, then the three ways to stop flagging the word. */
export function SpellMenu() {
  const menu = useSpellMenu()
  return menu && createPortal(<Menu menu={menu} />, menu.within)
}

const itemId = (n: number) => `spell-menu-${n}`

function Menu({ menu }: { menu: MenuState }) {
  const ref = useRef<HTMLDivElement>(null)
  const { x, y, field, active, suggestions } = menu
  const rows = suggestions?.length ?? 0
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return undefined
    // The top layer, so no card or dialog clips it. The suggestions arriving make it taller, so it is placed again.
    el.dataset['rows'] = String(rows)
    if (!el.matches(':popover-open')) el.showPopover()
    el.style.left = `${Math.max(8, Math.min(x, window.innerWidth - el.offsetWidth - 8))}px`
    el.style.top = `${y + el.offsetHeight + 12 > window.innerHeight ? Math.max(8, y - el.offsetHeight - 4) : y + 4}px`
    return undefined
  }, [x, y, rows])
  useLayoutEffect(() => {
    if (field) return undefined
    const opener = document.activeElement
    ref.current?.focus()
    return () => {
      if (opener instanceof HTMLElement) opener.focus()
    }
  }, [field])
  useLayoutEffect(() => {
    const focused = field ?? ref.current
    focused?.setAttribute('aria-activedescendant', itemId(active))
    return () => focused?.removeAttribute('aria-activedescendant')
  }, [field, active])
  useLayoutEffect(() => {
    const el = ref.current
    // A click in the menu must not blur the field or count as a click outside the popover it is in.
    const inside = (event: MouseEvent) => {
      event.preventDefault()
      event.stopPropagation()
    }
    const outside = (event: Event) => {
      if (!(event.target instanceof Node) || !el?.contains(event.target)) closeSpellMenu()
    }
    el?.addEventListener('mousedown', inside)
    window.addEventListener('mousedown', outside, true)
    window.addEventListener('wheel', outside, true)
    window.addEventListener('blur', closeSpellMenu)
    return () => {
      el?.removeEventListener('mousedown', inside)
      window.removeEventListener('mousedown', outside, true)
      window.removeEventListener('wheel', outside, true)
      window.removeEventListener('blur', closeSpellMenu)
    }
  }, [])
  const item = (label: string, n: number, run: () => void, className?: string) => (
    <button key={n} id={itemId(n)} type="button" role="menuitem" tabIndex={-1} data-active={n === active || undefined} className={className}
      onClick={() => choose(run)}>{label}</button>
  )
  return (
    <div ref={ref} popover="manual" role="menu" tabIndex={-1} aria-label={`Spelling of ${menu.word}`} className="spell-menu">
      {suggestions?.map((suggestion, n) => item(suggestion, n, () => menu.pick(suggestion), 'suggestion'))}
      {!rows && <span className="mute">{suggestions ? 'No suggestions' : 'Looking…'}</span>}
      <hr />
      {wordActions(menu).map(({ label, run }, n) => item(label, rows + n, run))}
    </div>
  )
}
