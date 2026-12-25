// The keyboard shortcuts the app answers to, as the help list and the tooltips show them. The keys themselves are
// handled in keys.ts (Show), App.tsx, SlideGrid.tsx (⌘F), ServiceList.tsx (⌥↑, ⌥↓), AssistantDock.tsx (⌘J) and ShortcutsHelp.tsx (?); shortcuts.spec.ts checks this
// list against keys.ts.
import type { KeyPress } from './keys'

interface Shortcut {
  id: string
  does: string
  /** Any one of these does it. */
  keys: readonly string[]
}

export const SHORTCUTS = [
  {
    title: 'Run the show',
    items: [
      { id: 'next', does: 'Next slide', keys: ['Space', '→'] },
      { id: 'prev', does: 'Previous slide', keys: ['←'] },
      { id: 'black', does: 'Black on or off', keys: ['B'] },
      { id: 'logo', does: 'Logo on or off', keys: ['L'] },
      { id: 'clearAll', does: 'Clear every layer', keys: ['Esc'] },
      { id: 'macro', does: 'Run the macro with that number', keys: ['1 to 9'] },
      { id: 'undo', does: 'Undo', keys: ['⌘Z'] },
      { id: 'redo', does: 'Redo', keys: ['⇧⌘Z'] },
    ],
  },
  {
    title: 'Clear or restore one layer',
    items: [
      { id: 'background', does: 'Background', keys: ['F1', '⌥⌘1'] },
      { id: 'slide', does: 'Slide', keys: ['F2', '⌥⌘2'] },
      { id: 'lowerThird', does: 'Lower third', keys: ['F3', '⌥⌘3'] },
      { id: 'overlay', does: 'Overlay', keys: ['F4', '⌥⌘4'] },
    ],
  },
  {
    title: 'Video and audio slides',
    items: [
      { id: 'play', does: 'Play or pause', keys: ['K'] },
      { id: 'restart', does: 'Restart', keys: ['R'] },
      { id: 'sound', does: 'Sound on or off', keys: ['M'] },
      { id: 'back', does: 'Back 5 seconds', keys: ['⇧←'] },
      { id: 'forward', does: 'Forward 5 seconds', keys: ['⇧→'] },
    ],
  },
  {
    title: 'Service and panels',
    items: [
      { id: 'save', does: 'Save', keys: ['⌘S'] },
      { id: 'saveAs', does: 'Save as', keys: ['⇧⌘S'] },
      { id: 'open', does: 'Open a service', keys: ['⌘O'] },
      { id: 'create', does: 'New service', keys: ['⌘N'] },
      { id: 'importNotes', does: 'Import notes', keys: ['⇧⌘I'] },
      { id: 'find', does: 'Find a slide', keys: ['⌘F'] },
      { id: 'moveUp', does: 'Move up in the service list', keys: ['⌥↑'] },
      { id: 'moveDown', does: 'Move down in the service list', keys: ['⌥↓'] },
      { id: 'media', does: 'Media bin', keys: ['⇧⌘M'] },
      { id: 'check', does: 'Check service', keys: ['⇧⌘K'] },
      { id: 'assistant', does: 'Assistant', keys: ['⌘J'] },
      { id: 'style', does: 'Lyric style', keys: ['T'] },
      { id: 'settings', does: 'Settings', keys: ['⌘,'] },
      { id: 'help', does: 'Keyboard shortcuts', keys: ['?'] },
    ],
  },
] as const satisfies { title: string; items: readonly Shortcut[] }[]

export type ShortcutId = (typeof SHORTCUTS)[number]['items'][number]['id']

const BY_ID = new Map<ShortcutId, Shortcut>(SHORTCUTS.flatMap((group) => group.items.map((item) => [item.id, item] as const)))

/** A tooltip with its keys, "Undo (⌘Z)". `text` replaces the name in the list. */
export function hint(id: ShortcutId, text?: string): string {
  const shortcut = BY_ID.get(id)
  return `${text ?? shortcut?.does} (${shortcut?.keys.join(' or ')})`
}

/** `?`, however this keyboard types it. */
export const isHelpKey = (press: KeyPress): boolean => press.key === '?' && !press.metaKey && !press.altKey && !press.ctrlKey
