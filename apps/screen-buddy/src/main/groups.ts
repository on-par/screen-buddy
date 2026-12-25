// The service's named sections (issue 14): adding, renaming, moving and removing them, and which one an item is in.
// Items stay one flat list in play order, so cues, Next and Prev know nothing about sections.
import { inOrder, type Group } from '../shared/groups'
import type { Action, Item, Service } from '../shared/model'
import type { ShowState } from './show'

type GroupAction = Extract<Action, { type: 'add_group' | 'rename_group' | 'move_group' | 'delete_group' | 'select_group' }>

const groupsOf = (service: Service): Group[] => service.groups ?? []

const inGroup = <T extends Item>(item: T, groupId: string | undefined): T => {
  const { groupId: _old, ...rest } = item
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- the same item with only its group changed
  return { ...rest, ...(groupId !== undefined && { groupId }) } as T
}

/** The service with these items and sections, in play order. No sections leaves no trace in the file. */
export function withGroups(service: Service, items: Item[], groups: Group[]): Service {
  const { groups: _old, ...rest } = service
  // Spread over the whole service, so the fields keep their order: a move that is undone leaves the file as it was.
  return { ...(groups.length ? service : rest), items: inOrder(items, groups), ...(groups.length && { groups }) }
}

/** The selected section: the one new items go into while no item is selected. */
export const selectedGroup = (state: Pick<ShowState, 'service' | 'selectedItemId' | 'selectedGroupId'>): Group | null =>
  state.selectedItemId === null ? (groupsOf(state.service).find((g) => g.id === state.selectedGroupId) ?? null) : null

/** The item Next starts from when nothing is live: the selected one, else the first from the selected section on. */
export function startItemId(state: Pick<ShowState, 'service' | 'selectedItemId' | 'selectedGroupId'>): string | null {
  const group = selectedGroup(state)
  if (!group) return state.selectedItemId
  const groups = groupsOf(state.service)
  const later = new Set(groups.slice(groups.indexOf(group)).map((g) => g.id))
  return state.service.items.find((i) => i.groupId !== undefined && later.has(i.groupId))?.id ?? null
}

/**
 * Moves an item before another, or to the end of `groupId`. Without `groupId` it joins the section of the item it
 * goes before, or the last section.
 */
export function moveItem(service: Service, item: Item, before: string | null, groupId?: string | null): Service | string {
  const groups = groupsOf(service)
  const next = service.items.find((i) => i.id === before)
  if (before !== null && !next) return 'No such item.'
  if (typeof groupId === 'string' && !groups.some((g) => g.id === groupId)) return 'No such section.'
  const target = groupId === undefined ? (next ? next.groupId : groups.at(-1)?.id) : (groupId ?? undefined)
  const rest = service.items.filter((i) => i !== item)
  const at = next?.groupId === target ? rest.findIndex((i) => i === next) : -1
  return withGroups(service, rest.toSpliced(at < 0 ? rest.length : at, 0, inGroup(item, target)), groups)
}

export function applyGroup(state: ShowState, action: GroupAction): ShowState | string {
  const { service } = state
  const { items } = service
  const groups = groupsOf(service)
  if (action.type === 'add_group') {
    const name = action.name.trim()
    if (!name) return 'Name the section.'
    let n = groups.length + 1
    while (groups.some((g) => g.id === `group-${n}`)) n++
    const group = { id: `group-${n}`, name }
    if (action.from === undefined) {
      return { ...state, service: withGroups(service, items, [...groups, group]), selectedItemId: null, selectedGroupId: group.id }
    }
    const start = items.findIndex((i) => i.id === action.from)
    const first = items[start]
    if (!first) return 'No such item.'
    // The heading goes above this item: what follows it in the same section comes along, so the order stays.
    const moved = items.map((i, at) => (at >= start && i.groupId === first.groupId ? inGroup(i, group.id) : i))
    const at = groups.findIndex((g) => g.id === first.groupId) + 1
    return { ...state, service: withGroups(service, moved, groups.toSpliced(at, 0, group)) }
  }
  const at = groups.findIndex((g) => g.id === action.groupId)
  const group = groups[at]
  if (!group) return 'No such section.'
  switch (action.type) {
    case 'select_group':
      return { ...state, selectedItemId: null, selectedGroupId: group.id }
    case 'rename_group': {
      const name = action.name.trim()
      if (!name) return 'Name the section.'
      return name === group.name ? state : { ...state, service: withGroups(service, items, groups.with(at, { ...group, name })) }
    }
    case 'move_group': {
      if (action.before === group.id) return state
      const rest = groups.filter((g) => g !== group)
      const to = action.before === null ? rest.length : rest.findIndex((g) => g.id === action.before)
      return to < 0 ? 'No such section.' : { ...state, service: withGroups(service, items, rest.toSpliced(to, 0, group)) }
    }
    default: {
      // delete_group: the heading goes and its items stay where they are, at the end of the section above.
      const above = groups[at - 1]?.id
      const kept = items.map((i) => (i.groupId === group.id ? inGroup(i, above) : i))
      const selected = selectedGroup(state) === group ? (items.find((i) => i.groupId === group.id) ?? items[0])?.id ?? null : state.selectedItemId
      return {
        ...state, service: withGroups(service, kept, groups.filter((g) => g !== group)), selectedItemId: selected,
        notice: { id: (state.notice?.id ?? 0) + 1, text: `Removed the ${group.name} heading. Its items are still in the service.`, undo: true },
      }
    }
  }
}

/** Does this item fill an empty slot? Timers and other slots go beside it. */
const fills = (item: Item) => item.kind !== 'slot' && item.kind !== 'countdown'

/**
 * Puts items an action has just added in their place: into the empty slot they were added on, else into the section of
 * the item they were added beside, else at the end of the selected section. Every way of adding goes through here.
 */
export function placeAdded(before: ShowState, after: ShowState, action: Action | null): ShowState {
  const { items } = after.service
  if (!action || items === before.service.items) return after
  const old = new Set(before.service.items.map((i) => i.id))
  const added = items.filter((i) => !old.has(i.id))
  if (!added.length) return after
  const rest = items.filter((i) => old.has(i.id))
  const groups = groupsOf(after.service)
  const named = 'after' in action ? action.after : 'before' in action ? action.before : undefined
  const chosen = 'groupId' in action ? action.groupId : undefined
  // A deck sends null for "End of service"; every other action leaves its place out to mean the selection.
  const beside = named ?? (chosen === undefined && action.type !== 'add_deck' ? before.selectedItemId : null)
  const anchor = rest.find((i) => i.id === beside)
  const put = (list: Item[]): ShowState => ({ ...after, service: withGroups(after.service, list, groups) })
  if (anchor?.kind === 'slot' && added.every(fills)) {
    return put(rest.flatMap((i) => (i === anchor ? added.map((a) => inGroup(a, anchor.groupId)) : [i])))
  }
  if (!groups.length) return after
  if (anchor) {
    const at = rest.indexOf(anchor) + ('before' in action && action.before === anchor.id ? 0 : 1)
    return put(rest.toSpliced(at, 0, ...added.map((a) => inGroup(a, anchor.groupId))))
  }
  const target = groups.find((g) => g.id === chosen) ?? selectedGroup(before) ?? groups.at(-1)
  return put([...rest, ...added.map((a) => inGroup(a, target?.id))])
}
