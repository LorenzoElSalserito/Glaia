/** The fields of Electron's `Input` that the shortcut checks need. */
export interface KeyInput {
  type: string
  key: string
  /** Physical key, e.g. "Digit3": the same on every keyboard layout. */
  code: string
  control: boolean
  meta: boolean
  alt: boolean
  shift: boolean
}

/** Key press with Ctrl (Cmd on macOS) and neither Alt nor Shift. */
function isPrimaryKeyDown(input: KeyInput): boolean {
  return input.type === 'keyDown' && (input.control || input.meta) && !input.alt && !input.shift
}

/** Ctrl+K, or Cmd+K on macOS, with no other modifier: opens the quick switcher. */
export function isQuickSwitcherInput(input: KeyInput): boolean {
  return isPrimaryKeyDown(input) && input.key.toLowerCase() === 'k'
}

/**
 * Ctrl+1…9 (Cmd+1…9 on macOS): index 0…8 of the provider to open, or null.
 * Reads the physical key, so on layouts where digits need Shift (AZERTY) the
 * key marked 1 still works without Shift.
 */
export function providerShortcutIndex(input: KeyInput): number | null {
  if (!isPrimaryKeyDown(input)) return null
  const match = /^(?:Digit|Numpad)([1-9])$/.exec(input.code)
  return match ? Number(match[1]) - 1 : null
}
