// The service's named sections (issue 14): Pre-service, Worship, Sermon… The code calls them groups, because a song's
// verses and choruses are already "sections". Items stay one flat list in play order; each names its group. Items in
// no group come first. Everything here is order only: nothing can change what is live.

export interface Group {
  id: string
  name: string
}

interface Row {
  id: string
  groupId?: string
}

/** Where a moved item goes: before another item of `groupId`, or at its end (null). `groupId` null: in no section. */
export interface Place {
  before: string | null
  groupId: string | null
}

/** Names offered when adding a section. */
export const GROUP_NAMES = ['Pre-service', 'Worship', 'Sermon', 'Response']

const inside = <T extends Row>(items: T[], groupId: string | null): T[] => items.filter((i) => (i.groupId ?? null) === groupId)

/** The items in play order: those in no group, then group by group. The order inside each group stays. */
export function inOrder<T extends Row>(items: T[], groups: Group[]): T[] {
  const at = new Map<string | undefined, number>(groups.map((g, i) => [g.id, i]))
  return items.toSorted((a, b) => (at.get(a.groupId) ?? -1) - (at.get(b.groupId) ?? -1))
}

/** One place up (-1) or down (1). Past the edge of its section, an item enters the next one, even an empty one. */
export function stepItem(items: Row[], groups: Group[], id: string, step: 1 | -1): Place | null {
  const item = items.find((i) => i.id === id)
  if (!item) return null
  const groupId = item.groupId ?? null
  const mates = inside(items, groupId)
  const at = mates.indexOf(item)
  if (mates[at + step]) return { before: mates[step === 1 ? at + 2 : at - 1]?.id ?? null, groupId }
  const zones = [...(inside(items, null).length ? [null] : []), ...groups.map((g) => g.id)]
  const zone = zones[zones.indexOf(groupId) + step]
  if (zone === undefined) return null
  return { before: step === 1 ? (inside(items, zone)[0]?.id ?? null) : null, groupId: zone }
}

/** An item dropped on another takes its place: after it when dragged down, before it when dragged up. */
export function dropOnItem(items: Row[], id: string, overId: string): Place | null {
  const from = items.findIndex((i) => i.id === id)
  const to = items.findIndex((i) => i.id === overId)
  const over = items[to]
  if (from < 0 || !over || from === to) return null
  const groupId = over.groupId ?? null
  if (from > to) return { before: overId, groupId }
  const mates = inside(items, groupId)
  return { before: mates[mates.indexOf(over) + 1]?.id ?? null, groupId }
}

/** An item dropped on a section's heading goes first in it, or last when the section is collapsed. */
export const dropOnGroup = (items: Row[], id: string, groupId: string, collapsed: boolean): Place => ({
  before: collapsed ? null : (inside(items, groupId).find((i) => i.id !== id)?.id ?? null),
  groupId,
})

/** The section a moved section goes before (null: last), one place up or down; undefined at the edge. */
export function stepGroup(groups: Group[], id: string, step: 1 | -1): string | null | undefined {
  const at = groups.findIndex((g) => g.id === id)
  if (at < 0 || !groups[at + step]) return undefined
  return groups[step === 1 ? at + 2 : at - 1]?.id ?? null
}

/**
 * The section a dragged section goes before (null: last) when dropped on section `overId`, whose place it takes. Null
 * `overId` is above every section. Undefined when nothing moves.
 */
export function dropGroup(groups: Group[], id: string, overId: string | null): string | null | undefined {
  const from = groups.findIndex((g) => g.id === id)
  const to = groups.findIndex((g) => g.id === overId)
  if (from < 0 || from === Math.max(0, to)) return undefined
  return groups[from < to ? to + 1 : Math.max(0, to)]?.id ?? null
}
