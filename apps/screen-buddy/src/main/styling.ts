// Lyric style edits (A1 5 and 6, Beckett Q-V): where an edit is written, resets, and Apply to all songs.
import type { Action, Item, Service } from '../shared/model'
import { mergeStyle, parseStyle, resolveStyle, STYLE_FIELDS, withoutFields, type LyricStyle, type ResolvedStyle } from '../shared/style'

type StyleAction = Extract<Action, { type: 'set_lyric_style' | 'reset_lyric_style' | 'apply_style_to_all_songs' }>

/** The style levels the action layer changes: the service (with its items) and all songs on this Mac. */
export interface StyleLevels {
  service: Service
  appStyle: LyricStyle
}

/** The style an item's slides are drawn with: item, then service, then all songs, then built-in, per field. */
export const styleOf = (item: Item | undefined, levels: StyleLevels): ResolvedStyle =>
  resolveStyle(item?.kind === 'song' ? item.style : undefined, levels.service.style, levels.appStyle)

const SCOPES: unknown[] = ['item', 'service', 'app']

/** The schema edge for style actions: the shape beyond `type`, checked before anything is trusted. */
export function isStyleAction(a: Record<string, unknown>): boolean {
  const itemId = a['itemId'] === undefined || typeof a['itemId'] === 'string'
  switch (a['type']) {
    case 'set_lyric_style':
      return SCOPES.includes(a['scope']) && itemId && typeof a['style'] === 'object' && a['style'] !== null
    case 'reset_lyric_style': {
      const fields = a['fields']
      const known = fields === undefined || (Array.isArray(fields) && fields.every((f) => (STYLE_FIELDS as unknown[]).includes(f)))
      return SCOPES.includes(a['scope']) && itemId && known
    }
    default:
      return SCOPES.includes(a['from']) && itemId
  }
}

const withItemStyle = (service: Service, itemId: string, change: (style: LyricStyle | undefined) => LyricStyle | undefined): Service => ({
  ...service,
  items: service.items.map((item) => {
    if (item.id !== itemId || item.kind !== 'song') return item
    const { style: old, ...rest } = item
    const style = change(old)
    return style ? { ...rest, style } : rest
  }),
})

const withServiceStyle = (service: Service, style: LyricStyle | undefined): Service => {
  const { style: _old, ...rest } = service
  return style ? { ...rest, style } : rest
}

/** Applies one style action, or says why not (an unknown song, or a style field out of range). */
export function applyStyle(levels: StyleLevels, action: StyleAction): StyleLevels | string {
  const scope = action.type === 'apply_style_to_all_songs' ? action.from : action.scope
  const found = levels.service.items.find((i) => i.id === action.itemId)
  const item = found?.kind === 'song' ? found : undefined
  if (scope === 'item' && !item) return 'Pick a song to style.'
  switch (action.type) {
    case 'set_lyric_style': {
      // The schema edge for the style itself (Q-V): a bad field is refused by name.
      const edit = parseStyle(action.style)
      if (typeof edit === 'string') return edit
      if (scope === 'item') return { ...levels, service: withItemStyle(levels.service, String(item?.id), (s) => mergeStyle(s, edit)) }
      if (scope === 'service') return { ...levels, service: withServiceStyle(levels.service, mergeStyle(levels.service.style, edit)) }
      return { ...levels, appStyle: mergeStyle(levels.appStyle, edit) }
    }
    case 'reset_lyric_style': {
      const fields = action.fields ?? STYLE_FIELDS
      if (scope === 'item') return { ...levels, service: withItemStyle(levels.service, String(item?.id), (s) => withoutFields(s, fields)) }
      if (scope === 'service') return { ...levels, service: withServiceStyle(levels.service, withoutFields(levels.service.style, fields)) }
      return { ...levels, appStyle: withoutFields(levels.appStyle, fields) ?? {} }
    }
    default: {
      // apply_style_to_all_songs
      // Every song follows this level: a song's own style moves up to the service; then no song keeps its own.
      const lifted =
        scope === 'item' ? mergeStyle(levels.service.style, item?.style ?? {}) : scope === 'service' ? levels.service.style : undefined
      const items = levels.service.items.map((i) => {
        if (i.kind !== 'song') return i
        const { style: _own, ...rest } = i
        return rest
      })
      return { ...levels, service: withServiceStyle({ ...levels.service, items }, lifted) }
    }
  }
}
