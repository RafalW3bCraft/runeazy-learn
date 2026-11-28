import { ArrowRight, Box, Check, Code2 } from 'lucide-react'
import { useEffect, useMemo, useRef } from 'react'
import { getLesson } from '@runeazy/learn-content/lessons'
import { getLab } from '@runeazy/learn-content/lessons/labs'
import type { PathStep } from '../../lib/path'
import { formatRoute, type Route } from '../../lib/route'
import { activitySection, type Open } from '../../lib/topicHome'
import { pathNow, useAppStore } from '../../store/useAppStore'
import { Bar } from '../bar/Bar'
import { EXPLAINERS } from '../explain/registry'
import { Lane } from '../lane/Lane'
import { PhoneLane } from '../lane/PhoneLane'
import { CheckoutLink } from './CheckoutLink'
import { PhoneTop } from './PhoneFrame'
import './activityIndex.css'

const titles: Record<PathStep, string> = {
  learn: 'Ideas', watch: 'Examples', try: 'Experiments', real: 'Real system', inside: 'Inside views', quiz: 'Quiz',
}

function itemRoute(lessonId: string, open: Open): Route {
  switch (open.to) {
    case 'idea': return { lessonId, path: 'learn', example: open.id }
    case 'example': return { lessonId, path: 'watch', example: open.id }
    case 'inside': return { lessonId, path: 'inside', example: open.id, step: 1 }
    case 'experiment': return { lessonId, path: 'try', practice: { kind: 'experiment', index: open.index } }
    case 'mission': return { lessonId, path: 'try', practice: { kind: 'challenge', id: open.id } }
    case 'step': return { lessonId, path: open.step }
  }
}

export function ActivityIndex({ phone }: { phone: boolean }) {
  const lessonId = useAppStore(s => s.lessonId)
  const progress = useAppStore(s => lessonId ? s.progress[lessonId] : undefined)
  const path = useAppStore(pathNow)
  const lesson = getLesson(lessonId)
  const section = useMemo(() => lesson && activitySection(lesson, progress, path), [lesson, progress, path])
  const main = useRef<HTMLElement>(null)
  const heading = useRef<HTMLHeadingElement>(null)
  useEffect(() => {
    main.current?.scrollTo({ top: 0 })
    heading.current?.focus({ preventScroll: true })
  }, [lessonId, path])
  if (!lessonId || !lesson) return null
  const lab = path === 'try' ? getLab(lessonId) : undefined
  const title = path === 'try' && lesson.missions.length ? 'Challenges' : titles[path]
  return (
    <div className={`activity-index${phone ? ' is-phone' : ''}`}>
      {phone ? <><PhoneTop /><PhoneLane /></> : <><Bar /><Lane /></>}
      <main ref={main} aria-labelledby="activity-index-title">
        <div className="activity-index-content">
          <header className="activity-index-header">
            <h1 id="activity-index-title" ref={heading} tabIndex={-1}>{title}</h1>
            {section && <span>{section.done} of {section.items.length} done</span>}
          </header>
          {section ? (
            <ol className="activity-index-list">
              {section.items.map((item, index) => {
                const href = formatRoute(itemRoute(lessonId, item.open))
                const diagram = item.open.to === 'idea' ? EXPLAINERS[lessonId]?.[item.open.id] : undefined
                const meta = diagram ? `${diagram.steps.length} diagram steps` : item.meta
                return (
                  <li key={href}>
                    <a className="activity-index-item" href={href}>
                      <span className="activity-index-no" aria-hidden>
                        {item.done ? <Check size={16} /> : index + 1}
                      </span>
                      <span className="activity-index-text">
                        <strong>{item.title}</strong>
                        <span className="activity-index-meta">
                          {item.tag && <span className="activity-index-tag">{item.tag}</span>}
                          {meta}
                          {item.done && <span className="sr-only">, completed</span>}
                        </span>
                        {path === 'real' && lesson.real?.headline && <span className="activity-index-summary">{lesson.real.headline}</span>}
                      </span>
                      <ArrowRight size={18} aria-hidden />
                    </a>
                  </li>
                )
              })}
            </ol>
          ) : <p className="activity-index-empty">No items are available for this activity.</p>}
          {path === 'try' && (
            <div className="activity-index-tools">
              <a className="btn" href={formatRoute({ lessonId, path, practice: { kind: 'sandbox' } })}><Box size={17} aria-hidden /> Sandbox</a>
              {lab && <a className="btn" href={formatRoute({ lessonId, path, practice: { kind: 'lab' } })}><Code2 size={17} aria-hidden /> Code lab</a>}
            </div>
          )}
          {path === 'real' && <CheckoutLink screen="real" />}
        </div>
      </main>
    </div>
  )
}
