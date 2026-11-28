import { getLesson } from '@runeazy/learn-content/lessons'
import { courseTopic } from '../../../lib/course'
import { goOn, nextReleasedTopic, openTopic } from '../../../lib/next'
import { PATH, stepOrder, type PathStep } from '../../../lib/path'
import { useAppStore } from '../../../store/useAppStore'
import type { NextSpec } from '../types'

/** What Next says for a step it leads to: "Next" and the step's name, or "Next topic" and the topic. */
const stepName = (step: PathStep) => PATH[step].label

/**
 * The title block of a topic step at the step level: the position "Caching · Try it", Next to the next step of
 * stepOrder (or the next topic), Then the one after it, Back to the step before it (or the topics). Each screen's own
 * useNext starts from it and names the items inside the step.
 */
export function useStepNext(at: PathStep | 'outline'): NextSpec {
  const lessonId = useAppStore((s) => s.lessonId)
  const lesson = getLesson(lessonId)
  if (!lesson) return { position: ['Topics'], next: { small: 'Next', large: 'Topics', onClick: () => useAppStore.getState().navigate({}) } }
  const title = courseTopic(lesson.meta.id)?.title ?? lesson.meta.title
  const order = stepOrder(lesson)
  const i = at === 'outline' ? -1 : order.indexOf(at)
  const after = order.slice(i + 1)
  const topic = nextReleasedTopic(lesson.meta.id)
  const s = useAppStore.getState
  const position = [title, at === 'outline' ? 'Outline' : stepName(at)]
  const before = i > 0 ? order[i - 1] : undefined
  const back: NextSpec['back'] = before
    ? { label: 'Back', onClick: () => s().goPath(before) }
    : { label: 'Topic home', name: "Back to this topic's home page", onClick: () => openTopic(lesson.meta.id) }
  const next: NextSpec['next'] = after[0]
    ? { small: 'Next', large: stepName(after[0]), onClick: () => goOn(lesson, at) }
    : topic
      ? { small: 'Next topic', large: topic.title, onClick: () => openTopic(topic.id) }
      : { small: 'The last topic', large: 'All topics', onClick: () => s().navigate({}) }
  const then: NextSpec['then'] = after[1]
    ? { lead: stepName(after[1]) }
    : after[0] && topic
      ? { lead: topic.title }
      : undefined
  return { position, back, next, then }
}
