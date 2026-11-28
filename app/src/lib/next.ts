import type { Lesson } from '@runeazy/learn-engine/types'
import { nextTopic, previousTopic } from './course'
import { stepOrder, type PathStep } from './path'
import { useAppStore } from '../store/useAppStore'

export function openTopic(id: string) {
  return openActivity(id, 'learn')
}

export const activityRoute = (lessonId: string, path: PathStep) => ({ lessonId, path, list: path === 'quiz' ? undefined : true as const })

export function openActivity(lessonId: string, path: PathStep) {
  return useAppStore.getState().navigate(activityRoute(lessonId, path))
}

function releasedNeighbour(id: string, by: -1 | 1) {
  const adjacent = by < 0 ? previousTopic : nextTopic
  return adjacent(id)
}

export const nextReleasedTopic = (id: string) => releasedNeighbour(id, 1)

/**
 * Where Next leads from step `from` of a topic, in lesson order: its next step,
 * or after the last one the next topic of the course. Undefined when there is nowhere further.
 */
export function nextOf(lesson: Lesson, from: PathStep | 'outline'): { step: PathStep; topic?: undefined } | { step?: undefined; topic: { id: string; title: string } } | undefined {
  const order = stepOrder(lesson)
  const step = from === 'outline' ? order[0] : order[order.indexOf(from) + 1]
  if (step) return { step }
  const topic = nextReleasedTopic(lesson.meta.id)
  return topic ? { topic } : undefined
}

/** The move Next makes from a step (or the outline): the next step of stepOrder, else the next topic. One write. */
export function goOn(lesson: Lesson, from: PathStep | 'outline') {
  const next = nextOf(lesson, from)
  if (next?.step) openActivity(lesson.meta.id, next.step)
  else if (next?.topic) openTopic(next.topic.id)
}

/** The topic arrows: the topic before (-1) or after (1) this one in the course, opened as a topic opens. One write; nothing at either end. */
export function goTopic(id: string, by: -1 | 1) {
  const to = releasedNeighbour(id, by)
  if (to) openTopic(to.id)
}
