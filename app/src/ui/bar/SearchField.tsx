import { Search } from 'lucide-react'
import { lazy, Suspense, useEffect, useState } from 'react'
import { Loading } from '../Loading'
const SearchSheet = lazy(() => import('./SearchSheet').then((module) => ({ default: module.SearchSheet })))

/** The search shortcut as this computer writes it. */
export const SHORTCUT = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform) ? '⌘K' : 'Ctrl K'

/** The search field in the bar: it opens the search sheet (Cmd K or Ctrl K, or "/" when not typing). In a laptop window it says "Search". */
export function SearchField({ compact }: { compact?: boolean }) {
  const [open, setOpen] = useState(false)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null
      const typing = Boolean(el && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName)))
      if ((e.key === 'k' || e.key === 'K') && (e.metaKey || e.ctrlKey)) {
        e.preventDefault()
        setOpen((o) => !o)
      } else if (e.key === '/' && !typing) {
        e.preventDefault()
        setOpen(true)
      }
    }
    addEventListener('keydown', onKey)
    return () => removeEventListener('keydown', onKey)
  }, [])
  return (
    <>
      {compact ? (
        <button type="button" className="ibtn t44" aria-label={`Search (${SHORTCUT})`} onClick={() => setOpen(true)}>
          <Search className="ic" aria-hidden />
        </button>
      ) : (
        // No aria-label: the button's name is the label it shows (the long or short one, as the width
        // allows) and the shortcut, so a voice-control user can say what they see.
        <button type="button" className="search" onClick={() => setOpen(true)}>
          <Search className="ic" aria-hidden />
          <span className="s-l">Search topics, tools and more</span>
          <span className="s-s">Search</span>
          <kbd>{SHORTCUT}</kbd>
        </button>
      )}
      {open && <Suspense fallback={<div className="lesson-loading"><Loading label="Loading search…" /><button onClick={() => setOpen(false)}>Close</button></div>}><SearchSheet onClose={() => setOpen(false)} /></Suspense>}
    </>
  )
}
