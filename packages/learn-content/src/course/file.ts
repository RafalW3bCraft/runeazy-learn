/**
 * A course as a file, `course.json`: what the studio exports and imports, and what a contributor sends by pull request
 * to become a curated course. The same checks as a link, without the compression.
 */
import { validateCourse, type Course, type CourseProblem } from './format'

/** The most a course file may hold, in bytes: the same as a link may expand to. */
export const COURSE_FILE_MAX = 64 * 1024

/** A course as the text of `course.json`. */
export function courseFile(course: Course): string {
  return JSON.stringify(course, null, 2) + '\n'
}

/** Reads the text of a `course.json`. */
export function readCourseFile(
  text: string,
): { ok: true; course: Course } | { ok: false; reason: 'too-big' | 'not-json' } | { ok: false; reason: 'invalid'; problems: CourseProblem[] } {
  if (new TextEncoder().encode(text).byteLength > COURSE_FILE_MAX) return { ok: false, reason: 'too-big' }
  let raw: unknown
  try {
    raw = JSON.parse(text)
  } catch {
    return { ok: false, reason: 'not-json' }
  }
  const check = validateCourse(raw)
  return check.ok ? check : { ok: false, reason: 'invalid', problems: check.problems }
}
