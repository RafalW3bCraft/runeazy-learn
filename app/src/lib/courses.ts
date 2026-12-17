import type { Lesson } from '@runeazy/learn-engine/types'
import type { CourseStep, TopicItem } from '@runeazy/learn-content/course/format'
import { CORE_STEPS } from './path'
import { lessonStatus, type Progress } from './progress'

/**
 * Courses teachers make from the topics (design: `@runeazy/learn-content/course`). The player is at /courses/, with the
 * course in the fragment (`/courses/#c1.…`); the studio is at /studio/. Both are pages of their own, outside the
 * topics' frame, like the checkout case: they load no stage.
 */

/** A topic's step as an address, as lib/route.ts writes it (tests/course-player.test.ts keeps the two the same). */
const STEP_SEGMENT: Record<CourseStep, string> = { learn: 'ideas', watch: 'examples', try: 'try', quiz: 'quiz', real: 'real', inside: 'inside' }
export const topicStepPath = (topicId: string, step: CourseStep) => `/learn/topic/${encodeURIComponent(topicId)}/${STEP_SEGMENT[step]}`

/** What the player shows for one topic of a course: where to go, and how far the learner has got. */
export interface TopicPlace {
  title: string
  /** The steps the teacher picked, or the core steps that make a topic complete (lib/path.ts CORE_STEPS). */
  steps: CourseStep[]
  /** From 0 to 1; 1 when the topic is complete. */
  share: number
  started: boolean
  complete: boolean
}

/** A topic of a course, from the catalogue and the learner's progress. Undefined when the topic has moved or gone. */
export function topicPlace(item: TopicItem, lesson: Lesson | undefined, progress: Progress): TopicPlace | undefined {
  if (!lesson) return undefined
  const status = lessonStatus(lesson, progress[item.topicId])
  return {
    title: lesson.meta.title,
    steps: item.steps ?? [...CORE_STEPS],
    share: status.share,
    started: status.started,
    complete: status.complete,
  }
}

const SAVED = 'learn-runeazy:courses:v1'
const ANSWERS = 'learn-runeazy:course-answers:v1'

/** A course the learner saved on this device: its link, and enough to list it. */
export interface SavedCourse {
  id: string
  title: string
  fragment: string
  savedAt: string
}

/** The answers given to one course's own questions: the option picked, by `item.question`. */
export type CourseAnswers = Record<string, number>

function read(key: string): unknown {
  try {
    const raw = localStorage.getItem(key)
    return raw === null ? undefined : JSON.parse(raw)
  } catch {
    return undefined
  }
}

function write(key: string, value: unknown) {
  try {
    localStorage.setItem(key, JSON.stringify(value))
  } catch {
    // Storage blocked: the course still plays, it just isn't kept.
  }
}

const isSaved = (v: unknown): v is SavedCourse =>
  typeof v === 'object' && v !== null && ['id', 'title', 'fragment', 'savedAt'].every((k) => typeof (v as Record<string, unknown>)[k] === 'string')

export function savedCourses(): SavedCourse[] {
  const raw = read(SAVED)
  return Array.isArray(raw) ? raw.filter(isSaved) : []
}

/** Keeps a course in the list, newest first, once per id. */
export function saveCourse(course: Omit<SavedCourse, 'savedAt'>, now = new Date()): SavedCourse[] {
  const list = [{ ...course, savedAt: now.toISOString() }, ...savedCourses().filter((c) => c.id !== course.id)]
  write(SAVED, list)
  return list
}

export function forgetCourse(id: string): SavedCourse[] {
  const list = savedCourses().filter((c) => c.id !== id)
  write(SAVED, list)
  return list
}

export function courseAnswers(courseId: string): CourseAnswers {
  const all = read(ANSWERS)
  const mine = typeof all === 'object' && all !== null ? (all as Record<string, unknown>)[courseId] : undefined
  if (typeof mine !== 'object' || mine === null) return {}
  return Object.fromEntries(Object.entries(mine).filter((e): e is [string, number] => Number.isInteger(e[1])))
}

export function answerQuestion(courseId: string, key: string, option: number): CourseAnswers {
  const all = read(ANSWERS)
  const store = typeof all === 'object' && all !== null ? (all as Record<string, CourseAnswers>) : {}
  const mine = { ...courseAnswers(courseId), [key]: option }
  write(ANSWERS, { ...store, [courseId]: mine })
  return mine
}
