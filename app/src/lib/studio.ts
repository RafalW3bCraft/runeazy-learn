import { COURSE_LIMITS, type Course, type CourseItem, type CourseQuestion, type CourseStep } from '@runeazy/learn-content/course/format'

/**
 * The studio's courses, kept in this browser. A draft may be unfinished (an empty title, a question with no options
 * yet), so it is kept as written and checked only when it is shared or exported (validateCourse).
 */
export interface StudioCourse {
  /** This browser's id for the draft: not the course's id, which comes from its content (courseId). */
  id: string
  updatedAt: string
  draft: Course
}

const KEY = 'learn-runeazy:studio:v1'

function readAll(): StudioCourse[] {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? '[]') as unknown
    return Array.isArray(raw) ? raw.filter(isStudioCourse) : []
  } catch {
    return []
  }
}

function writeAll(list: StudioCourse[]) {
  try {
    localStorage.setItem(KEY, JSON.stringify(list))
    return true
  } catch {
    return false
  }
}

const isStudioCourse = (v: unknown): v is StudioCourse => {
  if (typeof v !== 'object' || v === null) return false
  const c = v as Record<string, unknown>
  const d = c.draft as Record<string, unknown> | undefined
  return typeof c.id === 'string' && typeof c.updatedAt === 'string' && typeof d === 'object' && d !== null && typeof d.title === 'string' && Array.isArray(d.items)
}

/** The drafts, the last changed first. */
export const studioCourses = (): StudioCourse[] => readAll().sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))

export const studioCourse = (id: string): StudioCourse | undefined => readAll().find((c) => c.id === id)

/** Keeps a draft. False when the browser would not keep it (storage full or blocked). */
export function putStudioCourse(id: string, draft: Course, now = new Date()): boolean {
  const list = readAll().filter((c) => c.id !== id)
  return writeAll([{ id, updatedAt: now.toISOString(), draft }, ...list])
}

export function removeStudioCourse(id: string) {
  writeAll(readAll().filter((c) => c.id !== id))
}

export const newDraft = (): Course => ({ v: 1, title: '', items: [] })

export const newQuestion = (): CourseQuestion => ({ q: '', options: ['', ''], answer: 0 })

// What the editor does to a draft. Each returns a new draft and leaves the old one as it was.

export const addTopic = (d: Course, topicId: string): Course =>
  d.items.length >= COURSE_LIMITS.items ? d : { ...d, items: [...d.items, { kind: 'topic', topicId }] }

export const addNote = (d: Course): Course =>
  d.items.length >= COURSE_LIMITS.items ? d : { ...d, items: [...d.items, { kind: 'note', title: '', note: '' }] }

export const setItem = (d: Course, at: number, item: CourseItem): Course => ({ ...d, items: d.items.map((it, i) => (i === at ? item : it)) })

export const removeItem = (d: Course, at: number): Course => ({ ...d, items: d.items.filter((_, i) => i !== at) })

/** Moves an item by one place, up (-1) or down (+1). */
export function moveItem(d: Course, at: number, by: -1 | 1): Course {
  const to = at + by
  if (to < 0 || to >= d.items.length) return d
  const items = [...d.items]
  ;[items[at], items[to]] = [items[to], items[at]]
  return { ...d, items }
}

/** Picks or drops a step of a topic. With none picked the topic is taken whole (no `steps`). */
export function toggleStep(steps: CourseStep[] | undefined, step: CourseStep, order: readonly CourseStep[]): CourseStep[] | undefined {
  const now = steps?.includes(step) ? steps.filter((s) => s !== step) : [...(steps ?? []), step]
  return now.length ? order.filter((s) => now.includes(s)) : undefined
}
