import { useAppStore } from '../../store/useAppStore'
import { BrandMark } from '../bar/Brand'
import { Search } from 'lucide-react'
import { useEffect, useState } from 'react'
import { landingCounts } from '../../lib/landing'
import { SHORTCUT } from '../bar/SearchField'
import { SearchSheet } from '../bar/SearchSheet'
import { SheetSwitch } from '../bar/SheetSwitch'
import { useIsPhone } from '@runeazy/learn-engine/stage/useIsPhone'

/** The landing's search: "Search 48 topics", opening the app's search sheet (Cmd K or Ctrl K, or /). */
function LandingSearch({ compact }: { compact: boolean }) {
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
  const label = `Search ${landingCounts().topics} topics`
  return (
    <>
      {compact ? (
        <button type="button" className="ibtn t44" aria-label={`${label} (${SHORTCUT})`} onClick={() => setOpen(true)}>
          <Search className="ic" aria-hidden />
        </button>
      ) : (
        <button type="button" className="search" aria-label={`${label} (${SHORTCUT})`} onClick={() => setOpen(true)}>
          <Search className="ic" aria-hidden />
          <span>{label}</span>
          <kbd>{SHORTCUT}</kbd>
        </button>
      )}
      {open && <SearchSheet onClose={() => setOpen(false)} />}
    </>
  )
}

/** The landing's own top bar (07): the brand, Topics, How it works, search, the sheet. */
export function LandingTop() {
  const phone = useIsPhone()
  const go = (route: Parameters<ReturnType<typeof useAppStore.getState>['navigate']>[0]) => (e: React.MouseEvent) => {
    e.preventDefault()
    useAppStore.getState().navigate(route)
  }
  return (
    <header className="lp-top">
      <a className="brand" href="/welcome" onClick={(e) => (e.preventDefault(), scrollTo({ top: 0 }))}>
        <BrandMark />
        <b>RunEazy</b>
      </a>
      <nav aria-label="Sections">
        <a href="/learn" onClick={go({})}>
          Topics
        </a>
        <a
          href="#how"
          onClick={(e) => {
            e.preventDefault()
            document.getElementById('how')?.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' })
          }}
        >
          How it works
        </a>
      </nav>
      <div className="right">
        <LandingSearch compact={phone} />
        <SheetSwitch compact={phone} />
      </div>
    </header>
  )
}
