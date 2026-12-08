const isMac = typeof navigator !== 'undefined' && /Mac/.test(navigator.platform)

/** Visible label of the Ctrl+1…9 shortcut for catalog position `index`, or null past nine. */
export function shortcutLabel(index: number): string | null {
  if (index < 0 || index > 8) return null
  return isMac ? `⌘${index + 1}` : `Ctrl+${index + 1}`
}

/** `aria-keyshortcuts` value for the same shortcut. */
export function shortcutAria(index: number): string | undefined {
  if (index < 0 || index > 8) return undefined
  return `${isMac ? 'Meta' : 'Control'}+${index + 1}`
}
