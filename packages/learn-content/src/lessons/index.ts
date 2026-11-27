import type { Lesson } from '@runeazy/learn-engine/types'
import { createLessonLoader, type LessonPayload } from './loader'
import { catalogue, hooks, urls, readData, searchUrl } from 'virtual:lesson-catalogue'
import { invalidateIdeas } from './ideas'
import { ROADMAP } from './roadmap'

/**
 * Catalogue entries contain card/progress information only. Loading a topic hydrates its stable entry before
 * navigation. The Vite plugin emits one content-hashed JSON asset per lesson, rather than bundling the course.
 */
export const lessons: Lesson[] = catalogue
const loader = createLessonLoader(lessons, async (id) => await readData(urls[id]) as LessonPayload, invalidateIdeas)
export const lessonHooks = hooks
export const lessonExplainSpecs = loader.specs
export const getLesson = loader.get
export const isLessonLoaded = loader.isLoaded
export const loadLesson = loader.load

/** React Suspense entry point, used by the rotating home-page preview. */
export function readLesson(id: string): Lesson {
  const error = loader.error(id)
  if (error) throw error
  if (!isLessonLoaded(id)) throw loadLesson(id)
  return getLesson(id)!
}

/** Separate prose-only index, downloaded when the search sheet opens. */
export async function loadSearchLessons(): Promise<Lesson[]> {
  return await readData(searchUrl) as Lesson[]
}

/** Test/content-authoring fixture: explicitly load every complete lesson. Never called by the app. */
export const loadAllLessons = () => Promise.all(lessons.map((lesson) => loadLesson(lesson.meta.id)))

export const curriculum = ROADMAP.map((item, i) => ({ ...item, number: i + 1, lesson: getLesson(item.id) }))
export type CurriculumItem = (typeof curriculum)[number]
