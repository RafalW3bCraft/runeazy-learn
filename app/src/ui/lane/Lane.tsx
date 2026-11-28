import { useMemo } from 'react'
import { getLesson } from '@runeazy/learn-content/lessons'
import { activityRoute, openActivity } from '../../lib/next'
import { outline as outlineOf } from '../../lib/outline'
import { CORE_STEPS, LANE, pathSteps, type PathStep } from '../../lib/path'
import { formatRoute } from '../../lib/route'
import { pathNow, useAppStore } from '../../store/useAppStore'
import { CoreMeter } from './CoreMeter'
import { StepGroup } from './StepGroup'
import { StepTab, type StepCount } from './StepTab'
import { TopicId } from './TopicId'

/**
 * The lane of a topic (nav.lane): the topic arrows with its number and name, its six steps under three brackets
 * (only the steps it has), and the core meter. Clicking a step is one move.
 */
export function Lane() {
  const lessonId = useAppStore((s) => s.lessonId)
  const p = useAppStore((s) => (s.lessonId ? s.progress[s.lessonId] : undefined))
  const here = useAppStore(pathNow)
  const lesson = getLesson(lessonId)
  const o = useMemo(() => (lesson ? outlineOf(lesson, p) : undefined), [lesson, p])
  if (!lesson || !o) return <nav className="lane is-topic" aria-label="Steps of this topic" />
  const has = pathSteps(lesson)
  const counts: Record<PathStep, StepCount> = {
    learn: o.ideas,
    watch: o.examples,
    try: o.experiments,
    quiz: o.quiz,
    real: o.real,
    inside: o.views,
  }
  const go = (step: PathStep) => () => { void openActivity(lesson.meta.id, step) }
  return (
    <nav className="lane is-topic" aria-label="Steps of this topic">
      <TopicId id={lesson.meta.id} />
      <div className="steps">
        {LANE.map((g) => {
          const steps = g.steps.filter((s) => has.includes(s))
          if (!steps.length) return null
          return (
            <StepGroup key={g.group} name={g.group} here={Boolean(here && steps.includes(here))}>
              {steps.map((step) => (
                <StepTab
                  key={step}
                  step={step}
                  count={counts[step]}
                  here={here === step}
                  core={CORE_STEPS.includes(step)}
                  href={formatRoute(activityRoute(lesson.meta.id, step))}
                  onGo={go(step)}
                />
              ))}
            </StepGroup>
          )
        })}
      </div>
      <CoreMeter outline={o} />
    </nav>
  )
}
