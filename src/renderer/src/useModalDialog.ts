import { useEffect, useRef, type KeyboardEvent, type MouseEvent, type RefObject } from 'react'

const FOCUSABLE =
  'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'

/**
 * Shared modal behaviour (WCAG 2.4.3, 2.1.2): moves focus into the dialog on
 * mount, keeps Tab and Shift+Tab inside it and gives focus back to the element
 * that opened it. Escape stays with each dialog's own handler.
 *
 * @param dialogRef element with role="dialog" and tabIndex={-1}
 * @param initialFocus element to focus first; defaults to the dialog itself.
 *   Pass `null` when the dialog focuses a field on its own.
 * @returns keydown handler to put on the dialog element
 */
export function useModalDialog(
  dialogRef: RefObject<HTMLElement>,
  initialFocus?: RefObject<HTMLElement> | null
): (event: KeyboardEvent<HTMLElement>) => void {
  useEffect(() => {
    const previous = document.activeElement
    if (initialFocus !== null) (initialFocus?.current ?? dialogRef.current)?.focus()
    return () => {
      if (previous instanceof HTMLElement && previous.isConnected) previous.focus()
    }
    // Once per mount: the dialog and its first focus target do not change.
  }, [])

  return (event) => {
    if (event.key !== 'Tab' || !dialogRef.current) return
    const items = Array.from(dialogRef.current.querySelectorAll<HTMLElement>(FOCUSABLE))
    const first = items[0]
    const last = items[items.length - 1]
    if (!first || !last) return
    const active = document.activeElement
    const outside = !dialogRef.current.contains(active) || active === dialogRef.current
    if (event.shiftKey && (outside || active === first)) {
      event.preventDefault()
      last.focus()
    } else if (!event.shiftKey && (outside || active === last)) {
      event.preventDefault()
      first.focus()
    }
  }
}

/**
 * Backdrop handlers that close the dialog only when both press and release
 * happen on the backdrop itself (WCAG 2.5.2): a text selection dragged out of
 * the dialog does not close it.
 */
export function useBackdropClose(onClose: () => void): {
  onMouseDown: (event: MouseEvent<HTMLElement>) => void
  onClick: (event: MouseEvent<HTMLElement>) => void
} {
  const pressedOnBackdrop = useRef(false)
  return {
    onMouseDown: (event) => {
      pressedOnBackdrop.current = event.target === event.currentTarget
    },
    onClick: (event) => {
      if (pressedOnBackdrop.current && event.target === event.currentTarget) onClose()
      pressedOnBackdrop.current = false
    },
  }
}
