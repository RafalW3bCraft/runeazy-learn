import type { Lesson } from '@runeazy/learn-engine/types'
import { createLessonLoader, type LessonPayload } from './loader'
import { catalogue, hookQuestions, urls, readData, searchUrl, hooksUrl } from 'virtual:lesson-catalogue'
import type { HookSpec } from './explain/hook'
import { invalidateIdeas } from './ideas'
import { ROADMAP } from './roadmap'

/**
 * Catalogue entries contain card/progress information only. Loading a topic hydrates its stable entry before
 * navigation. The Vite plugin emits one content-hashed JSON asset per lesson, rather than bundling the course.
 */
export const lessons: Lesson[] = catalogue
const loader = createLessonLoader(lessons, async (id) => await readData(urls[id]) as LessonPayload, invalidateIdeas)
/** Each topic's hook question, from the catalogue. */
export const lessonHookQuestions = hookQuestions
let hooksRequest: Promise<Record<string, HookSpec>> | undefined
/** Every topic's hook picture, one download shared by all callers; a failed download can be tried again. */
export function loadLessonHooks(): Promise<Record<string, HookSpec>> {
  hooksRequest ??= (readData(hooksUrl) as Promise<Record<string, HookSpec>>).catch((error: unknown) => {
    hooksRequest = undefined
    throw error
  })
  return hooksRequest
}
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
