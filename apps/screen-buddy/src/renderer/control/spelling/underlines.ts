// Red wavy underlines under a text field (spec 12.2). A field's own text can't take a CSS custom highlight, so its words
// are laid out again, unseen, exactly on top of it, and the misspelled ones are highlighted there. The copy lives in a
// closed shadow root, so nothing else on the page (labels, search, screen readers) meets the words twice.
import type { Word } from '../../../shared/spelling'
import { warn } from '../../../shared/warn'
import { openSpellMenu } from './menu'
import { onSpelling, underlining } from './store'

export type Field = HTMLInputElement | HTMLTextAreaElement

/** How long after the last change a text is checked (spec 12.2). */
const PAUSE_MS = 150

const highlight = new Highlight()
CSS.highlights.set('spelling', highlight)

// Everything that decides where a letter lands.
const TYPOGRAPHY = [
  'font-family', 'font-size', 'font-weight', 'font-style', 'font-stretch', 'font-variation-settings', 'font-feature-settings', 'font-kerning',
  'line-height', 'letter-spacing', 'word-spacing', 'text-align', 'text-indent', 'text-transform', 'text-rendering', 'tab-size', 'direction',
  'padding-top', 'padding-right', 'padding-bottom', 'padding-left',
]
const STYLE = `
  .box { position: absolute; box-sizing: border-box; overflow: hidden; color: transparent; }
  .box.line { display: flex; align-items: center; }
  .words { white-space: pre-wrap; overflow-wrap: break-word; }
  .line .words { white-space: pre; flex: 1 0 auto; }
  ::highlight(spelling) { text-decoration: underline wavy var(--color-spell) 1.5px; text-underline-offset: 2px; }
`
const END = '\u200b' // gives a last empty line its height, as the field does
let names = 0

export interface Underlines {
  /** Call when the field may have a new text without an input event. */
  sync(): void
  detach(): void
}

/** Checks `field` as its text changes and underlines what is wrong. `host` is an empty element beside it. */
export function attachUnderlines(field: Field, host: HTMLElement, shadow: ShadowRoot): Underlines {
  const box = document.createElement('div')
  const words = document.createElement('div')
  const text = document.createTextNode('')
  const style = document.createElement('style')
  style.textContent = STYLE
  box.className = field instanceof HTMLInputElement ? 'box line' : 'box'
  words.className = 'words'
  words.append(text, END)
  box.append(words)
  shadow.replaceChildren(style, box)

  const anchor = `--spelling-${++names}`
  field.style.setProperty('anchor-name', anchor)
  host.style.setProperty('position-anchor', anchor)

  let ranges: Range[] = []
  let timer: ReturnType<typeof setTimeout> | undefined
  let asked = 0

  const show = (found: Word[]) => {
    for (const range of ranges) highlight.delete(range)
    ranges = found.map(({ start, end }) => {
      const range = document.createRange()
      range.setStart(text, start)
      range.setEnd(text, end)
      highlight.add(range)
      return range
    })
  }
  const check = () => {
    clearTimeout(timer)
    const mine = ++asked
    if (!underlining() || !text.data.trim()) {
      show([])
      return
    }
    const wanted = text.data
    window.spelling.check(wanted).then((found) => {
      // Typed on since: a newer check is on its way.
      if (mine === asked && wanted === text.data) show(found)
    }, (error: unknown) => warn('spelling-check', error))
  }
  const place = () => {
    const from = getComputedStyle(field)
    for (const name of TYPOGRAPHY) box.style.setProperty(name, from.getPropertyValue(name))
    // The visible part of the field, without its border or a scrollbar.
    box.style.left = `${field.clientLeft}px`
    // A one-line field can be too low to show the wave under its letters, so its box is a little taller each way.
    const spare = field instanceof HTMLInputElement ? 4 : 0
    box.style.top = `${field.clientTop - spare}px`
    box.style.width = `${field.clientWidth}px`
    box.style.height = `${field.clientHeight + spare * 2}px`
    scroll()
  }
  const scroll = () => {
    box.scrollTop = field.scrollTop
    box.scrollLeft = field.scrollLeft
  }
  const sync = () => {
    const next = field.value
    const last = text.data
    if (next === last) return
    // Change only what changed, so the underlines of the other words stay on their words until the next check.
    let head = 0
    const shorter = Math.min(next.length, last.length)
    while (head < shorter && next[head] === last[head]) head++
    let tail = 0
    while (tail < shorter - head && next[next.length - 1 - tail] === last[last.length - 1 - tail]) tail++
    text.replaceData(head, last.length - head - tail, next.slice(head, next.length - tail))
    scroll()
    clearTimeout(timer)
    timer = setTimeout(check, PAUSE_MS)
  }

  const wrong = () => ranges.filter((range) => !range.collapsed)
  const onMenu = (event: MouseEvent) => {
    scroll() // the field may have scrolled since the last frame
    const hit = wrong().find((range) => [...range.getClientRects()].some((r) =>
      event.clientX >= r.left && event.clientX <= r.right && event.clientY >= r.top && event.clientY <= r.bottom))
    if (!hit) return
    event.preventDefault()
    const { startOffset: start, endOffset: end } = hit
    openSpellMenu({
      word: text.data.slice(start, end), x: event.clientX, y: event.clientY, within: field.closest('dialog') ?? document.body, field,
      pick(replacement) {
        field.focus()
        field.setSelectionRange(start, end)
        // Typed in by the browser, so ⌘Z in the field takes it back.
        // oxlint-disable-next-line typescript/no-deprecated -- no other API keeps a field's own undo history
        document.execCommand('insertText', false, replacement)
      },
    })
  }
  /** ⌘; goes to the next misspelled word, round to the first after the last (spec 12.2). */
  const onKey = (event: KeyboardEvent) => {
    if (event.key !== ';' || !event.metaKey || event.altKey || event.ctrlKey) return
    event.preventDefault()
    const all = wrong()
    const caret = field.selectionStart ?? 0
    const next = all.find((range) => range.startOffset > caret) ?? all[0]
    if (!next) return
    field.setSelectionRange(next.startOffset, next.endOffset)
    scroll() // measure where the field is now: its scroll event comes only with the next frame
    const at = next.getBoundingClientRect()
    const seen = box.getBoundingClientRect()
    if (at.top < seen.top || at.bottom > seen.bottom) field.scrollTop += at.top - seen.top - seen.height / 2
    if (at.left < seen.left || at.right > seen.right) field.scrollLeft += at.left - seen.left - seen.width / 2
    scroll()
  }

  const resized = new ResizeObserver(place)
  resized.observe(field)
  const listening = new AbortController()
  const { signal } = listening
  field.addEventListener('input', sync, { signal })
  field.addEventListener('scroll', scroll, { signal })
  field.addEventListener('selectionchange', () => requestAnimationFrame(scroll), { signal })
  field.addEventListener('contextmenu', (event) => {
    if (event instanceof MouseEvent) onMenu(event)
  }, { signal })
  field.addEventListener('keydown', (event) => {
    if (event instanceof KeyboardEvent) onKey(event)
  }, { signal })
  const offSpelling = onSpelling(check)
  void document.fonts.ready.then(place)
  place()
  sync()

  return {
    sync,
    detach() {
      clearTimeout(timer)
      asked++
      show([])
      offSpelling()
      listening.abort()
      resized.disconnect()
      field.style.removeProperty('anchor-name')
    },
  }
}
