import { FlaskConical } from 'lucide-react'
import type { MouseEvent } from 'react'
import { courseTopic, topicNumber } from '../../lib/course'
import { realSystem, sameCompany } from '../../lib/realWorld'
import { formatRoute, type Route } from '../../lib/route'
import { useAppStore } from '../../store/useAppStore'

/** A link that is also an address: a click is one move in the app (one Back entry), a middle click a new tab. */
const go = (route: Route) => (e: MouseEvent) => {
  if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return
  e.preventDefault()
  useAppStore.getState().navigate(route)
}

/**
 * "More from Facebook" (15): the company's other real systems, a row each, as the contents page draws a topic: its
 * number, the system with its topic under it (the door to that topic's Real system), and the flask (Practise).
 */
export function MoreFromCompany({ lessonId }: { lessonId: string }) {
  const here = realSystem(lessonId)
  const others = sameCompany(lessonId)
  if (!here || !others.length) return null
  return (
    <div className="panel more">
      <span className="p-h">
        More from {here.company}
        <span>{others.length === 1 ? '1 more system' : `${others.length} more systems`}</span>
      </span>
      {others.map((s) => {
        const topic = courseTopic(s.id)
        const real: Route = { lessonId: s.id, path: 'real' }
        const practise: Route = { lessonId: s.id, path: 'try' }
        const title = topic?.title ?? s.lesson.meta.title
        return (
          <div key={s.id} className="c-row">
            <span className="c-no">{topicNumber(s.id)}</span>
            <a className="c-nm" href={formatRoute(real)} onClick={go(real)}>
              {s.system}
              <small>{title}</small>
            </a>
            <span className="c-st" />
            <a className="c-door" href={formatRoute(practise)} onClick={go(practise)} aria-label={`Practise ${title}`} title={`Practise ${title}`}>
              <FlaskConical className="ic is-s" aria-hidden />
            </a>
          </div>
        )
      })}
    </div>
  )
}
