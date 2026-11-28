import { useEffect, useRef, useState } from 'react'

/** Whether a scrolling box has more below what it shows (1 px of slack). Pure, for the tests. */
export const moreBelow = (box: { scrollHeight: number; clientHeight: number; scrollTop: number }) => box.scrollHeight - box.clientHeight - box.scrollTop > 1

/**
 * A region that scrolls says so (DESIGN.md 10, rule 6: nothing is cut by its box without a sign): while there is more
 * below, it carries `is-more`, which fades its foot. Watches its size, its scroll and its contents.
 */
export function useMoreBelow<T extends HTMLElement>() {
  const ref = useRef<T>(null)
  const [more, setMore] = useState(false)
  useEffect(() => {
    const el = ref.current
    if (!el) return
    const check = () => setMore(moreBelow(el))
    check()
    el.addEventListener('scroll', check, { passive: true })
    const ro = typeof ResizeObserver === 'function' ? new ResizeObserver(check) : undefined
    ro?.observe(el)
    const mo = typeof MutationObserver === 'function' ? new MutationObserver(check) : undefined
    mo?.observe(el, { childList: true, subtree: true, characterData: true })
    return () => {
      el.removeEventListener('scroll', check)
      ro?.disconnect()
      mo?.disconnect()
    }
  }, [])
  return { ref, more }
}
