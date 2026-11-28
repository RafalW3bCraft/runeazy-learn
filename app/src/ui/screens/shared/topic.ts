import type { InsideView, Lesson, Walkthrough } from '@runeazy/learn-engine/types'
import { getLesson } from '@runeazy/learn-content/lessons'
import { stageLesson } from '../../../lib/path'
import { insideNow, useAppStore, walkthroughNow } from '../../../store/useAppStore'

/** What a topic screen draws from: the topic, what the stage plays for this step, the scene in play, the Inside view. */
export interface TopicNow {
  lesson: Lesson
  /** The lesson as the stage plays it on this step (the ideas, the examples, the real system). */
  stage: Lesson
  walkthrough?: Walkthrough
  /** The Inside view on the stage, on the Inside step. */
  view?: InsideView
}

/** The open topic as the screens need it; undefined when no topic is open. */
export function useTopic(): TopicNow | undefined {
  const lessonId = useAppStore((s) => s.lessonId)
  const step = useAppStore((s) => s.step)
  const walkthrough = useAppStore(walkthroughNow)
  const view = useAppStore((s) => insideNow(s).view)
  const lesson = getLesson(lessonId)
  if (!lesson) return undefined
  return { lesson, stage: stageLesson(lesson, step), walkthrough, view: step === 'inside' ? lesson.inside?.[view] : undefined }
}
