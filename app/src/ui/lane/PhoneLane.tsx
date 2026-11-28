import { useMemo } from 'react'
import { getLesson } from '@runeazy/learn-content/lessons'
import { activityRoute, openActivity } from '../../lib/next'
import { outline as outlineOf } from '../../lib/outline'
import { CORE_STEPS, stepOrder, type PathStep } from '../../lib/path'
import { formatRoute } from '../../lib/route'
import { pathNow, useAppStore } from '../../store/useAppStore'
import { StepTab, type StepCount } from './StepTab'

/** The same activity links as desktop, in a grid of touch targets. */
export function PhoneLane() {
  const lessonId = useAppStore(s => s.lessonId)
  const progress = useAppStore(s => s.lessonId ? s.progress[s.lessonId] : undefined)
  const here = useAppStore(pathNow)
  const lesson = getLesson(lessonId)
  const overview = useMemo(() => lesson && outlineOf(lesson, progress), [lesson, progress])
  if (!lessonId || !lesson || !overview) return null
  const counts: Record<PathStep, StepCount> = {
    learn: overview.ideas, watch: overview.examples, try: overview.experiments,
    quiz: overview.quiz, real: overview.real, inside: overview.views,
  }
  return (
    <nav className="ph-lane p-lane" aria-label="Steps of this topic">
      {stepOrder(lesson).map(step => (
        <StepTab key={step} step={step} count={counts[step]} here={here === step} core={CORE_STEPS.includes(step)}
          href={formatRoute(activityRoute(lessonId, step))} onGo={() => { void openActivity(lessonId, step) }} />
      ))}
    </nav>
  )
}
