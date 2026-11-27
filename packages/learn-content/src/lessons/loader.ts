import type { Lesson } from '@runeazy/learn-engine/types'
import type { ExplainSpec } from './explain/spec'

export interface LessonPayload { lesson: Lesson; explain: ExplainSpec[] }

/** Stable catalogue identities keep existing course/progress references valid after hydration. */
export function createLessonLoader(entries: Lesson[], fetchLesson: (id: string) => Promise<LessonPayload>, hydrated: (lesson: Lesson) => void) {
  const byId = new Map(entries.map((lesson) => [lesson.meta.id, lesson]))
  const loaded = new Set<string>()
  const pending = new Map<string, Promise<Lesson>>()
  const errors = new Map<string, unknown>()
  const specs: Record<string, ExplainSpec[]> = {}
  const get = (id: string | null | undefined) => id ? byId.get(id) : undefined
  function load(id: string): Promise<Lesson> {
    const entry = byId.get(id)
    if (!entry) return Promise.reject(new Error(`Unknown topic: ${id}`))
    if (loaded.has(id)) return Promise.resolve(entry)
    const waiting = pending.get(id)
    if (waiting) return waiting
    errors.delete(id)
    const request = fetchLesson(id).then((data) => {
      if (data.lesson?.meta.id !== id || !Array.isArray(data.lesson.scene?.nodes) || !Array.isArray(data.lesson.quiz) || !Array.isArray(data.explain)) {
        throw new Error('The downloaded lesson does not match this topic.')
      }
      Object.assign(entry, data.lesson)
      specs[id] = data.explain
      hydrated(entry)
      loaded.add(id)
      return entry
    }).catch((error: unknown) => {
      errors.set(id, error)
      throw error
    }).finally(() => pending.delete(id))
    pending.set(id, request)
    return request
  }
  return { get, load, specs, error: (id: string) => errors.get(id), isLoaded: (id: string) => loaded.has(id) }
}
