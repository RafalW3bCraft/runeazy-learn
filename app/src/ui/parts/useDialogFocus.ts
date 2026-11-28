import { useEffect, useRef } from 'react'

const FOCUSABLE = 'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'

/** The elements Tab can reach inside a box, in order. Pure over the DOM, for the tests. */
export const focusablesIn = (box: ParentNode): HTMLElement[] => Array.from(box.querySelectorAll<HTMLElement>(FOCUSABLE))

/**
 * A sheet's focus (DESIGN.md 12, keyboard): when it opens, focus moves into it (its close button, or `first`); Tab and
 * Shift Tab stay inside it; when it closes, focus goes back to what had it before (the button that opened it).
 */
export function useDialogFocus<T extends HTMLElement>(first?: string) {
  const box = useRef<T>(null)
  useEffect(() => {
    const el = box.current
    if (!el) return
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null
    const start = (first ? el.querySelector<HTMLElement>(first) : null) ?? focusablesIn(el)[0] ?? el
    start.focus()
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Tab') return
      const all = focusablesIn(el)
      if (!all.length) return e.preventDefault()
      const i = all.indexOf(document.activeElement as HTMLElement)
      if (e.shiftKey && (i <= 0)) {
        e.preventDefault()
        all[all.length - 1].focus()
      } else if (!e.shiftKey && (i === -1 || i === all.length - 1)) {
        e.preventDefault()
        all[0].focus()
      }
    }
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('keydown', onKey)
      if (opener && opener.isConnected) opener.focus()
    }
  }, [first])
  return box
}
