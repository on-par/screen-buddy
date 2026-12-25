// The text fields that check spelling (spec 12.2). Use these for words that end up on a screen; a plain <input> or
// <textarea> stays unchecked, which is what names, addresses, numbers and search boxes want.
import { useEffect, useLayoutEffect, useRef, type ComponentProps, type RefObject } from 'react'
import { attachUnderlines, type Field, type Underlines } from './underlines'
import './spelling.css'

const roots = new WeakMap<HTMLElement, ShadowRoot>()
/** The host's closed shadow root, made once: a host can't get a second one. */
function rootOf(host: HTMLElement): ShadowRoot {
  const root = roots.get(host) ?? host.attachShadow({ mode: 'closed' })
  roots.set(host, root)
  return root
}

function useUnderlines<T extends Field>(ref?: RefObject<T | null>) {
  const own = useRef<T>(null)
  const field = ref ?? own
  const host = useRef<HTMLSpanElement>(null)
  const underlines = useRef<Underlines>(null)
  useEffect(() => {
    if (!field.current || !host.current) return undefined
    const attached = attachUnderlines(field.current, host.current, rootOf(host.current))
    underlines.current = attached
    return () => {
      underlines.current = null
      attached.detach()
    }
  }, [field])
  // React sets a controlled field's text without an input event.
  useLayoutEffect(() => underlines.current?.sync())
  return { field, underlines: <span ref={host} className="spell-underlines" aria-hidden="true" /> }
}

export function SpellTextarea({ ref, ...props }: Omit<ComponentProps<'textarea'>, 'ref'> & { ref?: RefObject<HTMLTextAreaElement | null> }) {
  const { field, underlines } = useUnderlines<HTMLTextAreaElement>(ref)
  return <><textarea {...props} ref={field} />{underlines}</>
}

export function SpellInput(props: Omit<ComponentProps<'input'>, 'ref' | 'type'>) {
  const { field, underlines } = useUnderlines<HTMLInputElement>()
  return <><input {...props} ref={field} />{underlines}</>
}
