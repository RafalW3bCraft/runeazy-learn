import { describe, expect, it } from 'vitest'
import { COURSE_LIMITS, courseTopics, validateCourse, type Course } from '@runeazy/learn-content/course/format'
import { COURSE_LINK_MAX, courseId, decodeCourseLink, encodeCourseLink } from '@runeazy/learn-content/course/link'
import { COURSE_FILE_MAX, courseFile, readCourseFile } from '@runeazy/learn-content/course/file'

const week3: Course = {
  v: 1,
  title: 'Week 3: how a request reaches a server',
  by: 'Ms. Rao',
  items: [
    {
      kind: 'topic',
      topicId: 'dns',
      steps: ['learn', 'try'],
      note: 'Watch the resolver walk, then **break the TTL** in Try it.',
      questions: [{ q: 'A record has a TTL of 1 hour. When do all users see the change?', options: ['Instantly', 'Within about an hour'], answer: 1 }],
    },
    { kind: 'note', title: 'Before the CDN', note: 'Think about where your users are.' },
    { kind: 'topic', topicId: 'cdn' },
  ],
}

const problemsOf = (raw: unknown) => {
  const check = validateCourse(raw)
  return check.ok ? [] : check.problems.map((p) => `${p.at} ${p.problem}`)
}

/** Base64url of raw deflate, made outside the code under test. */
async function packed(text: string): Promise<string> {
  const stream = new Blob([text]).stream().pipeThrough(new CompressionStream('deflate-raw'))
  const bytes = new Uint8Array(await new Response(stream).arrayBuffer())
  return 'c1.' + Buffer.from(bytes).toString('base64url')
}

describe('a course is checked', () => {
  it('accepts a good course and returns it as it was', () => {
    const check = validateCourse(week3)
    expect(check.ok).toBe(true)
    expect(check.ok && check.course).toEqual(week3)
    expect(courseTopics(week3)).toEqual(['dns', 'cdn'])
  })

  it('keeps only what the format allows, trimmed, in one order', () => {
    const messy = {
      items: [{ note: 'n', title: ' A note ', kind: 'note', extra: 1 }, { kind: 'topic', topicId: 'dns', steps: ['try', 'learn'], note: '  ' }],
      title: '  Course ',
      v: 1,
      script: '<script>alert(1)</script>',
      summary: '',
    }
    const check = validateCourse(messy)
    expect(check.ok && JSON.stringify(check.course)).toBe(
      JSON.stringify({
        v: 1,
        title: 'Course',
        items: [
          { kind: 'note', title: 'A note', note: 'n' },
          { kind: 'topic', topicId: 'dns', steps: ['learn', 'try'] },
        ],
      }),
    )
  })

  it('names every problem, with where it is', () => {
    expect(problemsOf(null)).toEqual([' is not a course'])
    expect(problemsOf({ v: 2, title: '', items: [] })).toEqual(['v must be 1, the version this app reads', 'title is empty', 'items must hold at least one topic or note'])
    expect(
      problemsOf({
        v: 1,
        title: 'x',
        items: [
          { kind: 'topic', topicId: '../etc/passwd' },
          { kind: 'topic', topicId: 'dns', steps: ['learn', 'learn'] },
          { kind: 'topic', topicId: 'dns', steps: ['sandbox'] },
          { kind: 'topic', topicId: 'dns', questions: [{ q: 'q', options: ['a'], answer: 0 }] },
          { kind: 'topic', topicId: 'dns', questions: [{ q: 'q', options: ['a', 'b'], answer: 2 }] },
          { kind: 'video', url: 'https://example.com/a.mp4' },
          { kind: 'note', title: 't' },
        ],
      }),
    ).toEqual([
      'items.0.topicId must be a topic id: lower-case letters, digits and hyphens',
      'items.1.steps names a step twice',
      'items.2.steps must be steps from learn, watch, try, quiz, real, inside',
      'items.3.questions.0.options must have 2 to 6 options',
      'items.4.questions.0.answer must name one of the options',
      'items.5.kind must be "topic" or "note"',
      'items.6.note is missing',
    ])
  })

  it('holds to its limits', () => {
    const long = (n: number) => 'x'.repeat(n)
    expect(validateCourse({ ...week3, title: long(COURSE_LIMITS.title) }).ok).toBe(true)
    expect(problemsOf({ ...week3, title: long(COURSE_LIMITS.title + 1) })).toEqual(['title is longer than 120 characters'])
    expect(problemsOf({ ...week3, items: Array(COURSE_LIMITS.items + 1).fill({ kind: 'topic', topicId: 'dns' }) })).toEqual(['items may hold at most 40'])
    const tooMany = Array(COURSE_LIMITS.questions + 1).fill({ q: 'q', options: ['a', 'b'], answer: 0 })
    expect(problemsOf({ ...week3, items: [{ kind: 'topic', topicId: 'dns', questions: tooMany }] })).toEqual(['items.0.questions may hold at most 10 questions'])
    expect(problemsOf({ ...week3, items: [{ kind: 'note', title: 't', note: long(COURSE_LIMITS.note + 1) }] })).toEqual(['items.0.note is longer than 2000 characters'])
  })
})

describe('a course in a link', () => {
  it('goes there and back, with the same id', async () => {
    const link = await encodeCourseLink(week3)
    expect(link.ok).toBe(true)
    if (!link.ok) return
    expect(link.fragment).toMatch(/^c1\.[A-Za-z0-9_-]+$/)
    const read = await decodeCourseLink('#' + link.fragment)
    expect(read).toEqual({ ok: true, course: week3, id: await courseId(week3) })
  })

  it('has an id that changes with the course', async () => {
    const id = await courseId(week3)
    expect(id).toMatch(/^[0-9a-f]{16}$/)
    expect(await courseId({ ...week3, title: 'Week 4' })).not.toBe(id)
  })

  it('refuses a course too big for a link', async () => {
    // Text that doesn't compress: 40 notes of random letters.
    const noise = () => Array.from({ length: COURSE_LIMITS.note }, () => String.fromCharCode(33 + Math.floor(Math.random() * 90))).join('')
    const big: Course = { v: 1, title: 'Big', items: Array.from({ length: 40 }, (_, i) => ({ kind: 'note' as const, title: `${i}`, note: noise() })) }
    const link = await encodeCourseLink(big)
    expect(link.ok).toBe(false)
    expect(!link.ok && link.size).toBeGreaterThan(COURSE_LINK_MAX)
    expect(await decodeCourseLink('c1.' + 'A'.repeat(COURSE_LINK_MAX + 4))).toEqual({ ok: false, reason: 'too-long' })
  })

  it('opens nothing from a link that is not a course, is corrupt, or is wrong', async () => {
    expect(await decodeCourseLink('#/dns/learn')).toEqual({ ok: false, reason: 'not-a-course' })
    expect(await decodeCourseLink('c2.abc')).toEqual({ ok: false, reason: 'not-a-course' })
    expect(await decodeCourseLink('c1.not base64!')).toEqual({ ok: false, reason: 'unreadable' })
    expect(await decodeCourseLink('c1.AAAAAAAA')).toEqual({ ok: false, reason: 'unreadable' })
    expect(await decodeCourseLink(await packed('{"v":1,'))).toEqual({ ok: false, reason: 'unreadable' })
    const read = await decodeCourseLink(await packed(JSON.stringify({ v: 1, title: 'x', items: [{ kind: 'topic', topicId: 'DNS' }] })))
    expect(read).toEqual({ ok: false, reason: 'invalid', problems: [{ at: 'items.0.topicId', problem: 'must be a topic id: lower-case letters, digits and hyphens' }] })
  })

  it('stops a small link that would expand into a huge one', async () => {
    const bomb = await packed(JSON.stringify({ v: 1, title: 'x', items: [{ kind: 'note', title: 't', note: 'n' }], pad: ' '.repeat(2_000_000) }))
    expect(bomb.length).toBeLessThan(COURSE_LINK_MAX)
    expect(await decodeCourseLink(bomb)).toEqual({ ok: false, reason: 'unreadable' })
  })
})

describe('a course as a file', () => {
  it('goes there and back', () => {
    expect(readCourseFile(courseFile(week3))).toEqual({ ok: true, course: week3 })
  })

  it('refuses what is not a course file', () => {
    expect(readCourseFile('not json')).toEqual({ ok: false, reason: 'not-json' })
    expect(readCourseFile(' '.repeat(COURSE_FILE_MAX + 1))).toEqual({ ok: false, reason: 'too-big' })
    expect(readCourseFile('{"v":1}')).toMatchObject({ ok: false, reason: 'invalid' })
  })
})
