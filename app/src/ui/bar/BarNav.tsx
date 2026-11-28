import { BookOpen, CloudCog, Microscope, Wrench, type LucideIcon } from 'lucide-react'
import { cls } from '@runeazy/learn-engine/lib/cls'
import { screenNow, useAppStore } from '../../store/useAppStore'
import { useHomeView, type HomeView } from '../explore/homeView'

type Section = 'learn' | 'tools' | 'internals' | 'cloud'

const SECTIONS: [Section, string, string, LucideIcon][] = [
  ['learn', 'Learn', '/learn', BookOpen],
  ['tools', 'Tools', '/tools', Wrench],
  ['internals', 'Internals', '/internals', Microscope],
  ['cloud', 'Build a cloud', '/build-a-cloud', CloudCog],
]

const VIEW_OF: Record<Section, HomeView> = { learn: { view: 'topics' }, tools: { view: 'software', place: 'tools' }, internals: { view: 'software', place: 'internals' }, cloud: { view: 'software', place: 'cloud' } }

/**
 * The app's one navigation, the same on every page: Learn (the ideas, and every topic's own pages), Tools (using
 * software, for developers), Internals (how it works inside, for engineers), and Build a cloud (running software as a
 * hosted service, for cloud builders). Real systems belongs to Learn.
 */
export function BarNav() {
  const view = useHomeView((s) => s.view)
  const here = useAppStore((s): Section | undefined => {
    if (screenNow(s) === 'canvas') return undefined
    if (s.home && s.realm === 'real') return 'learn'
    if (!s.home && s.lessonId) return 'learn'
    if (view.view === 'software') return view.place === 'internals' ? 'internals' : view.place === 'cloud' ? 'cloud' : 'tools'
    return view.view === 'explore' ? undefined : 'learn'
  })
  const go = (to: Section) => (e: React.MouseEvent) => {
    e.preventDefault()
    const s = useAppStore.getState()
    useHomeView.getState().set(VIEW_OF[to])
    s.navigate({})
    document.querySelector('.bts-page')?.scrollTo({ top: 0 })
  }
  return (
    <nav className="bar-nav" aria-label="Sections">
      {SECTIONS.map(([to, label, href, Icon]) => (
        <a key={to} className={cls(here === to && 'is-here')} href={href} aria-current={here === to ? 'page' : undefined} onClick={go(to)}>
          <Icon className="ic" aria-hidden />
          <span>{label}</span>
        </a>
      ))}
    </nav>
  )
}
