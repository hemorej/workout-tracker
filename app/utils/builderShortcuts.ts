/** Workout builder keyboard shortcuts: the key mapping and the list shown in the help dialog. */

export type BuilderShortcut =
  | 'help' | 'escape' | 'selectPrevious' | 'selectNext'
  | 'movePrevious' | 'moveNext' | 'duplicate' | 'remove' | 'download'

export interface ShortcutKey {
  key: string
  shiftKey: boolean
  metaKey: boolean
  ctrlKey: boolean
  altKey: boolean
}

export const BUILDER_SHORTCUT_HELP: readonly { keys: string[], label: string }[] = [
  { keys: ['←', '→'], label: 'Select previous / next block' },
  { keys: ['⇧ ←', '⇧ →'], label: 'Move selected block' },
  { keys: ['D'], label: 'Duplicate selected block' },
  { keys: ['⌫', 'Delete'], label: 'Remove selected block' },
  { keys: ['E'], label: 'Download .zwo' },
  { keys: ['Esc'], label: 'Close dialog or deselect' },
  { keys: ['⌘ /', '⌘ ?'], label: 'Show or hide shortcuts' },
]

export function builderShortcut(e: ShortcutKey): BuilderShortcut | null {
  // Ctrl stands in for ⌘ on Windows and Linux. Only the help alias takes a modifier,
  // so browser shortcuts such as ⌘D and ⌘← keep working.
  if (e.metaKey || e.ctrlKey) {
    // Match the typed character: the physical Slash key is '-' or 'z' on other layouts.
    return (e.key === '/' || e.key === '?') && !e.altKey ? 'help' : null
  }
  if (e.altKey) return null
  if (e.key === 'ArrowLeft') return e.shiftKey ? 'movePrevious' : 'selectPrevious'
  if (e.key === 'ArrowRight') return e.shiftKey ? 'moveNext' : 'selectNext'
  if (e.shiftKey) return null
  switch (e.key.toLowerCase()) {
    case 'escape': return 'escape'
    case 'd': return 'duplicate'
    case 'backspace':
    case 'delete': return 'remove'
    case 'e': return 'download'
    default: return null
  }
}
