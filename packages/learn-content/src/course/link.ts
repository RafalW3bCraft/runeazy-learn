/**
 * A course carried in a link: `/courses/#c1.<data>`, where `<data>` is the course as JSON, compressed with the
 * browser's own deflate and written in base64url. Everything after `#` stays in the browser, so the server never sees
 * a course. `c1` is the format's version: a later one gets `c2`, and `c1` links keep opening.
 *
 * A link can be made by anyone, so reading one checks everything again: its length, how far it expands, and the
 * course itself.
 */
import { validateCourse, type Course, type CourseProblem } from './format'

export const COURSE_LINK_PREFIX = 'c1.'

/** The most `<data>` a link may carry, in characters. */
export const COURSE_LINK_MAX = 16 * 1024
/** Where a link starts to be too long for some places (SMS, old forms): the studio warns past it. */
export const COURSE_LINK_WARN = 4 * 1024
/** How far `<data>` may expand: a small link must not become a huge course. */
export const COURSE_LINK_EXPANDS_TO = 64 * 1024

export type CourseLinkWrite = { ok: true; fragment: string; size: number } | { ok: false; reason: 'too-long'; size: number }

export type CourseLinkRead =
  | { ok: true; course: Course; id: string }
  | { ok: false; reason: 'not-a-course' | 'too-long' | 'unreadable' }
  | { ok: false; reason: 'invalid'; problems: CourseProblem[] }

/** The fragment for a course, without the `#`, or how long it would have been. */
export async function encodeCourseLink(course: Course): Promise<CourseLinkWrite> {
  const data = toBase64Url(await deflate(new TextEncoder().encode(JSON.stringify(course))))
  if (data.length > COURSE_LINK_MAX) return { ok: false, reason: 'too-long', size: data.length }
  return { ok: true, fragment: COURSE_LINK_PREFIX + data, size: data.length }
}

/** Reads a link's fragment (with or without its `#`): the course and its id, or why it can't be opened. */
export async function decodeCourseLink(fragment: string): Promise<CourseLinkRead> {
  const f = fragment.startsWith('#') ? fragment.slice(1) : fragment
  if (!f.startsWith(COURSE_LINK_PREFIX)) return { ok: false, reason: 'not-a-course' }
  const data = f.slice(COURSE_LINK_PREFIX.length)
  if (data.length > COURSE_LINK_MAX) return { ok: false, reason: 'too-long' }
  const bytes = fromBase64Url(data)
  if (!bytes) return { ok: false, reason: 'unreadable' }
  const json = await inflate(bytes, COURSE_LINK_EXPANDS_TO)
  if (json === undefined) return { ok: false, reason: 'unreadable' }
  let raw: unknown
  try {
    raw = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(json))
  } catch {
    return { ok: false, reason: 'unreadable' }
  }
  const check = validateCourse(raw)
  if (!check.ok) return { ok: false, reason: 'invalid', problems: check.problems }
  return { ok: true, course: check.course, id: await courseId(check.course) }
}

/**
 * A course's identity: the first 16 hex digits of the SHA-256 of its checked JSON. A changed course is a new course, so
 * a learner's answers to one version are never shown against another's questions.
 */
export async function courseId(course: Course): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify(course)))
  return [...new Uint8Array(digest)]
    .slice(0, 8)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('')
}

async function deflate(bytes: Uint8Array): Promise<Uint8Array> {
  const stream = new Blob([bytes as BlobPart]).stream().pipeThrough(new CompressionStream('deflate-raw'))
  return new Uint8Array(await new Response(stream).arrayBuffer())
}

/** Inflates `bytes`, stopping as soon as the result passes `max` bytes. Undefined when it is too big or isn't deflate. */
async function inflate(bytes: Uint8Array, max: number): Promise<Uint8Array | undefined> {
  const reader = new Blob([bytes as BlobPart]).stream().pipeThrough(new DecompressionStream('deflate-raw')).getReader()
  const chunks: Uint8Array[] = []
  let size = 0
  try {
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      size += value.byteLength
      if (size > max) {
        await reader.cancel()
        return undefined
      }
      chunks.push(value)
    }
  } catch {
    return undefined
  }
  const out = new Uint8Array(size)
  let at = 0
  for (const c of chunks) {
    out.set(c, at)
    at += c.byteLength
  }
  return out
}

function toBase64Url(bytes: Uint8Array): string {
  let s = ''
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

function fromBase64Url(data: string): Uint8Array | undefined {
  if (!/^[A-Za-z0-9_-]*$/.test(data) || data.length % 4 === 1) return undefined
  try {
    const s = atob(data.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (data.length % 4)) % 4))
    return Uint8Array.from(s, (c) => c.charCodeAt(0))
  } catch {
    return undefined
  }
}
