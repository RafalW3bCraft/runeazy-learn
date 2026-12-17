import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { COURSE_STEPS, type Course } from '@runeazy/learn-content/course/format'
import { getLesson } from '@runeazy/learn-content/lessons'
import { formatRoute } from '../src/lib/route'
import { answerQuestion, courseAnswers, forgetCourse, saveCourse, savedCourses, topicStepPath } from '../src/lib/courses'
import { isCoursesPath } from '../src/lib/coursesPath'
import { emptyProgress, type Progress } from '../src/lib/progress'
import { CourseText, safeHref } from '../src/ui/course/CourseText'
import { CourseView } from '../src/ui/course/CourseView'
import { storage } from './support/app'

afterEach(() => vi.unstubAllGlobals())

const text = (html: string) => html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim()
const note = (markdown: string) => renderToStaticMarkup(createElement(CourseText, { markdown }))

const course: Course = {
  v: 1,
  title: 'Week 3',
  by: 'Ms. Rao',
  summary: 'How a request reaches a server.',
  items: [
    { kind: 'topic', topicId: 'dns', steps: ['learn', 'try'], note: 'Break the **TTL**.', questions: [{ q: 'When do all users see it?', options: ['Now', 'Within the TTL'], answer: 1, hint: 'Think about caches.', explain: 'Caches keep answers until the TTL ends.' }] },
    { kind: 'note', title: 'Between', note: 'Read this first.' },
    { kind: 'topic', topicId: 'caching' },
    { kind: 'topic', topicId: 'a-topic-that-moved' },
  ],
}

const view = (progress: Progress = {}, answers = {}) =>
  renderToStaticMarkup(createElement(CourseView, { course, lessonOf: getLesson, progress, answers }))

describe('where the player is', () => {
  it('answers /courses/ and nothing else', () => {
    expect(isCoursesPath('/courses/')).toBe(true)
    expect(isCoursesPath('/courses')).toBe(true)
    expect(isCoursesPath('/courses/x')).toBe(false)
    expect(isCoursesPath('/learn/topic/courses')).toBe(false)
  })

  it('sends each step to the same address the app writes', () => {
    for (const step of COURSE_STEPS) expect(topicStepPath('dns', step)).toBe(formatRoute({ lessonId: 'dns', path: step }))
  })
})

describe("a teacher's note is drawn safely", () => {
  it('keeps paragraphs, emphasis, lists, code and https links, with where they go', () => {
    const html = note('One **two** *three* `four`\n\n- a\n- b\n\n1. c\n\n```\nx < y\n```\n\n[Docs](https://example.com/page)')
    expect(html).toContain('<strong>two</strong>')
    expect(html).toContain('<em>three</em>')
    expect(html).toContain('four</code>')
    expect(html).toMatch(/<ul[^>]*><li>a<\/li><li>b<\/li><\/ul>/)
    expect(html).toMatch(/<ol[^>]*><li>c<\/li><\/ol>/)
    expect(html).toContain('x &lt; y')
    expect(html).toMatch(/<a href="https:\/\/example.com\/page" target="_blank" rel="noopener noreferrer nofollow"/)
    expect(text(html)).toContain('Docs (example.com)')
  })

  it('draws no markup, image or unsafe link from what a stranger wrote', () => {
    const html = note('<script>alert(1)</script>\n\nHi <img src=x onerror=alert(1)> there\n\n![pic](https://example.com/a.png)\n\n[js](javascript:alert(1)) [data](data:text/html,x) [http](http://example.com)\n\n# Big')
    // Shown as text, escaped: no element is made from it, and no link.
    expect(html).not.toMatch(/<(script|img|h1)\b|href=/)
    expect(html).not.toContain('<a ')
    expect(text(html)).toContain('&lt;script&gt;alert(1)&lt;/script&gt;')
    expect(text(html)).toContain('pic')
    expect(text(html)).toContain('js data http')
    expect(text(html)).toContain('Big')
  })

  it('follows https links only', () => {
    expect(safeHref('https://example.com')?.hostname).toBe('example.com')
    for (const href of ['http://example.com', 'javascript:alert(1)', '//example.com', '/learn', 'mailto:a@b.c']) expect(safeHref(href)).toBeUndefined()
  })
})

describe('a course as a learner sees it', () => {
  it('says a teacher made it, not Learn', () => {
    expect(text(view())).toContain('Made by a teacher (Ms. Rao). Not written or checked by Learn.')
  })

  it('lists its topics with their titles, the steps picked, and notes', () => {
    const t = text(view())
    expect(t).toContain(getLesson('dns')!.meta.title)
    expect(t).toContain(getLesson('caching')!.meta.title)
    expect(t).toContain('Break the TTL')
    expect(t).toContain('Between Read this first.')
    const html = view()
    expect(html).toContain(`href="${topicStepPath('dns', 'learn')}"`)
    expect(html).toContain(`href="${topicStepPath('dns', 'try')}"`)
    // A topic with no steps picked goes through the core steps.
    expect(html).toContain(`href="${topicStepPath('caching', 'quiz')}"`)
  })

  it('shows a topic that moved without failing the rest', () => {
    expect(text(view())).toContain('This topic has moved. Find it in Learn')
  })

  it('shows how far the learner has got from the progress Learn keeps', () => {
    expect(text(view())).toContain('Start')
    const p: Progress = { dns: { ...emptyProgress(), real: true } }
    expect(text(view(p))).toContain('Continue')
  })

  it("marks the teacher's questions at once", () => {
    expect(text(view({}, {}))).not.toContain('Not quite')
    expect(text(view({}, { '0.0': 0 }))).toContain('Not quite. Think about caches.')
    expect(text(view({}, { '0.0': 1 }))).toContain('Right. Caches keep answers until the TTL ends.')
  })
})

describe('courses kept on this device', () => {
  it('saves, lists newest first, once each, and forgets', () => {
    storage()
    expect(savedCourses()).toEqual([])
    saveCourse({ id: 'a', title: 'A', fragment: 'c1.a' }, new Date('2026-12-17T10:00:00Z'))
    saveCourse({ id: 'b', title: 'B', fragment: 'c1.b' }, new Date('2026-12-17T11:00:00Z'))
    saveCourse({ id: 'a', title: 'A', fragment: 'c1.a' }, new Date('2026-12-17T12:00:00Z'))
    expect(savedCourses().map((c) => c.id)).toEqual(['a', 'b'])
    expect(forgetCourse('a').map((c) => c.id)).toEqual(['b'])
  })

  it("keeps each course's answers apart", () => {
    storage()
    answerQuestion('one', '0.0', 1)
    answerQuestion('two', '0.0', 0)
    expect(courseAnswers('one')).toEqual({ '0.0': 1 })
    expect(courseAnswers('two')).toEqual({ '0.0': 0 })
  })

  it('reads nothing it did not write', () => {
    storage({ 'learn-runeazy:courses:v1': '[{"id":1},{"id":"a","title":"A","fragment":"c1.a","savedAt":"x"}]', 'learn-runeazy:course-answers:v1': '{"one":{"0.0":"x","0.1":2}}' })
    expect(savedCourses().map((c) => c.id)).toEqual(['a'])
    expect(courseAnswers('one')).toEqual({ '0.1': 2 })
  })

  it('still plays when storage is blocked', () => {
    vi.stubGlobal('localStorage', undefined)
    expect(savedCourses()).toEqual([])
    expect(() => saveCourse({ id: 'a', title: 'A', fragment: 'c1.a' })).not.toThrow()
  })
})
