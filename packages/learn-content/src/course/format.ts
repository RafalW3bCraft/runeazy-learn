/**
 * A course a teacher makes from Learn's topics: the topics in their order, the steps of each to take, and the teacher's
 * own notes and questions between them. It is data only: topic ids, text and questions. It can't add scenes, scripts,
 * styles or labs, so a course from anyone is safe to open.
 *
 * `validateCourse` is the one check, used when a course is written, saved, read from a link and read from a file. It
 * returns a new object holding only what the format allows, in a fixed order, so two equal courses are equal as JSON.
 */

/** The steps of a topic a course can point at: the same six a topic has on screen (the app's `PathStep`). */
export const COURSE_STEPS = ['learn', 'watch', 'try', 'quiz', 'real', 'inside'] as const
export type CourseStep = (typeof COURSE_STEPS)[number]

/** A question of the teacher's own, in the shape a topic's quiz.json uses. */
export interface CourseQuestion {
  q: string
  options: string[]
  /** The right option, counted from 0. */
  answer: number
  explain?: string
  hint?: string
}

/** A Learn topic in the course, all of it or the steps the teacher picked, with their note and questions. */
export interface TopicItem {
  kind: 'topic'
  topicId: string
  steps?: CourseStep[]
  note?: string
  questions?: CourseQuestion[]
}

/** A note of the teacher's own between topics. */
export interface NoteItem {
  kind: 'note'
  title: string
  note: string
}

export type CourseItem = TopicItem | NoteItem

export interface Course {
  /** The format's version. */
  v: 1
  title: string
  summary?: string
  /** The teacher's name as they write it. Plain text. */
  by?: string
  items: CourseItem[]
}

/** How much a course may hold. Notes are markdown; every other text is plain. */
export const COURSE_LIMITS = {
  title: 120,
  summary: 500,
  by: 80,
  items: 40,
  note: 2000,
  questions: 10,
  question: 500,
  options: { min: 2, max: 6 },
  option: 200,
  explain: 1000,
  hint: 500,
  topicId: 80,
} as const

/** What is wrong, and where: `items.2.questions.0.answer`. */
export interface CourseProblem {
  at: string
  problem: string
}

export type CourseCheck = { ok: true; course: Course } | { ok: false; problems: CourseProblem[] }

const TOPIC_ID = /^[a-z0-9]+(?:-[a-z0-9]+)*$/
const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)

/** Checks a course and returns a clean copy of it, or every problem found. */
export function validateCourse(raw: unknown): CourseCheck {
  const problems: CourseProblem[] = []
  const fail = (at: string, problem: string) => {
    problems.push({ at, problem })
    return undefined
  }

  /** A string of 1 to `max` characters after trimming (`required`), or absent or empty (optional). */
  const text = (v: unknown, at: string, max: number, required: boolean): string | undefined => {
    if (v === undefined || v === null) return required ? fail(at, 'is missing') : undefined
    if (typeof v !== 'string') return fail(at, 'must be text')
    const t = v.trim()
    if (!t) return required ? fail(at, 'is empty') : undefined
    if (t.length > max) return fail(at, `is longer than ${max} characters`)
    return t
  }

  const question = (v: unknown, at: string): CourseQuestion | undefined => {
    if (!isRecord(v)) return fail(at, 'must be a question')
    const q = text(v.q, `${at}.q`, COURSE_LIMITS.question, true)
    let options: string[] | undefined
    if (!Array.isArray(v.options)) fail(`${at}.options`, 'must be a list')
    else if (v.options.length < COURSE_LIMITS.options.min || v.options.length > COURSE_LIMITS.options.max) {
      fail(`${at}.options`, `must have ${COURSE_LIMITS.options.min} to ${COURSE_LIMITS.options.max} options`)
    } else {
      const each = v.options.map((o, i) => text(o, `${at}.options.${i}`, COURSE_LIMITS.option, true))
      if (each.every((o) => o !== undefined)) options = each as string[]
    }
    const answer = v.answer
    if (typeof answer !== 'number' || !Number.isInteger(answer)) fail(`${at}.answer`, 'must be a whole number')
    else if (options && (answer < 0 || answer >= options.length)) fail(`${at}.answer`, 'must name one of the options')
    const explain = text(v.explain, `${at}.explain`, COURSE_LIMITS.explain, false)
    const hint = text(v.hint, `${at}.hint`, COURSE_LIMITS.hint, false)
    if (q === undefined || options === undefined || typeof answer !== 'number') return undefined
    return { q, options, answer, ...(explain ? { explain } : {}), ...(hint ? { hint } : {}) }
  }

  const item = (v: unknown, at: string): CourseItem | undefined => {
    if (!isRecord(v)) return fail(at, 'must be a topic or a note')
    if (v.kind === 'note') {
      const title = text(v.title, `${at}.title`, COURSE_LIMITS.title, true)
      const note = text(v.note, `${at}.note`, COURSE_LIMITS.note, true)
      return title !== undefined && note !== undefined ? { kind: 'note', title, note } : undefined
    }
    if (v.kind !== 'topic') return fail(`${at}.kind`, 'must be "topic" or "note"')
    let topicId: string | undefined
    if (typeof v.topicId !== 'string' || !TOPIC_ID.test(v.topicId) || v.topicId.length > COURSE_LIMITS.topicId) {
      fail(`${at}.topicId`, 'must be a topic id: lower-case letters, digits and hyphens')
    } else topicId = v.topicId
    let steps: CourseStep[] | undefined
    if (v.steps !== undefined) {
      if (!Array.isArray(v.steps) || v.steps.length === 0) fail(`${at}.steps`, 'must list at least one step')
      else if (!v.steps.every((s): s is CourseStep => (COURSE_STEPS as readonly unknown[]).includes(s))) {
        fail(`${at}.steps`, `must be steps from ${COURSE_STEPS.join(', ')}`)
      } else if (new Set(v.steps).size !== v.steps.length) fail(`${at}.steps`, 'names a step twice')
      // Kept in the topic's own order, so the same choice is the same course.
      else steps = COURSE_STEPS.filter((s) => (v.steps as CourseStep[]).includes(s))
    }
    const note = text(v.note, `${at}.note`, COURSE_LIMITS.note, false)
    let questions: CourseQuestion[] | undefined
    if (v.questions !== undefined) {
      if (!Array.isArray(v.questions)) fail(`${at}.questions`, 'must be a list')
      else if (v.questions.length > COURSE_LIMITS.questions) {
        fail(`${at}.questions`, `may hold at most ${COURSE_LIMITS.questions} questions`)
      } else {
        const each = v.questions.map((q, i) => question(q, `${at}.questions.${i}`))
        if (each.every((q) => q !== undefined) && each.length) questions = each as CourseQuestion[]
      }
    }
    if (topicId === undefined) return undefined
    return {
      kind: 'topic',
      topicId,
      ...(steps ? { steps } : {}),
      ...(note ? { note } : {}),
      ...(questions ? { questions } : {}),
    }
  }

  if (!isRecord(raw)) return { ok: false, problems: [{ at: '', problem: 'is not a course' }] }
  if (raw.v !== 1) fail('v', 'must be 1, the version this app reads')
  const title = text(raw.title, 'title', COURSE_LIMITS.title, true)
  const summary = text(raw.summary, 'summary', COURSE_LIMITS.summary, false)
  const by = text(raw.by, 'by', COURSE_LIMITS.by, false)
  let items: CourseItem[] = []
  if (!Array.isArray(raw.items) || raw.items.length === 0) fail('items', 'must hold at least one topic or note')
  else if (raw.items.length > COURSE_LIMITS.items) fail('items', `may hold at most ${COURSE_LIMITS.items}`)
  else items = raw.items.map((v, i) => item(v, `items.${i}`)).filter((v): v is CourseItem => v !== undefined)

  if (problems.length || title === undefined) return { ok: false, problems }
  return { ok: true, course: { v: 1, title, ...(summary ? { summary } : {}), ...(by ? { by } : {}), items } }
}

/** The topics a course names, in order, each once. */
export function courseTopics(course: Course): string[] {
  return [...new Set(course.items.flatMap((i) => (i.kind === 'topic' ? [i.topicId] : [])))]
}
