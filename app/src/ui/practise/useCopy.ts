import { useEffect, useState } from 'react'

/** Copy text to the clipboard; `done` is true for a moment after, so the button can say "Copied". */
export function useCopy(): { done: boolean; copy: (text: string) => void } {
  const [done, setDone] = useState(false)
  useEffect(() => {
    if (!done) return
    const timer = setTimeout(() => setDone(false), 1600)
    return () => clearTimeout(timer)
  }, [done])
  return {
    done,
    copy: (text) => {
      void navigator.clipboard?.writeText(text).then(
        () => setDone(true),
        () => setDone(false),
      )
    },
  }
}
