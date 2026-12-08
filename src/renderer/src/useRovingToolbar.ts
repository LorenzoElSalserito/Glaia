import { useEffect, useRef } from 'react'
import type React from 'react'

/**
 * Roving tabindex for a role="toolbar" (WAI-ARIA toolbar pattern): Tab enters
 * and leaves the toolbar in one stop, Left/Right/Home/End move between its
 * enabled buttons. Tabindex is set on the DOM directly, after every render,
 * so a button that becomes disabled never leaves the toolbar unreachable.
 */
export function useRovingToolbar(toolbarRef: React.RefObject<HTMLElement>): {
  onKeyDown: (event: React.KeyboardEvent<HTMLElement>) => void
  onFocus: (event: React.FocusEvent<HTMLElement>) => void
} {
  const active = useRef<HTMLButtonElement | null>(null)

  const buttons = () =>
    Array.from(toolbarRef.current?.querySelectorAll<HTMLButtonElement>('button:not(:disabled)') ?? [])

  useEffect(() => {
    const enabled = buttons()
    if (!active.current || !enabled.includes(active.current)) active.current = enabled[0] ?? null
    for (const button of Array.from(toolbarRef.current?.querySelectorAll<HTMLButtonElement>('button') ?? [])) {
      button.tabIndex = button === active.current ? 0 : -1
    }
  })

  // React's onFocus bubbles, so the toolbar sees every button taking the
  // focus, by keyboard or by click; the Tab stop follows it.
  const onFocus = (event: React.FocusEvent<HTMLElement>) => {
    if (!(event.target instanceof HTMLButtonElement)) return
    if (active.current) active.current.tabIndex = -1
    active.current = event.target
    event.target.tabIndex = 0
  }

  const onKeyDown = (event: React.KeyboardEvent<HTMLElement>) => {
    const keys = ['ArrowLeft', 'ArrowRight', 'Home', 'End']
    if (!keys.includes(event.key) || event.altKey || event.ctrlKey || event.metaKey) return
    const enabled = buttons()
    if (enabled.length === 0) return
    const at = enabled.indexOf(document.activeElement as HTMLButtonElement)
    const last = enabled.length - 1
    const next =
      event.key === 'Home' ? 0
        : event.key === 'End' ? last
          : event.key === 'ArrowRight' ? (at >= last ? 0 : at + 1)
            : at <= 0 ? last : at - 1
    event.preventDefault()
    enabled[next]?.focus()
  }

  return { onKeyDown, onFocus }
}
