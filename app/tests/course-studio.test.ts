import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { COURSE_LIMITS, COURSE_STEPS, validateCourse, type Course } from '@runeazy/learn-content/course/format'
import { getLesson } from '@runeazy/learn-content/lessons'
import { isCoursesPath, isStudioPath, STUDIO_OPEN } from '../src/lib/coursesPath'
import { addNote, addTopic, moveItem, newDraft, newQuestion, putStudioCourse, removeItem, removeStudioCourse, studioCourse, studioCourses, toggleStep } from '../src/lib/studio'
import StudioPage, { describe as say } from '../src/ui/course/StudioPage'
import { storage } from './support/app'
import { TeachLink } from '../src/ui/explore/Explore'
import CoursePage from '../src/ui/course/CoursePage'

afterEach(() => vi.unstubAllGlobals())

const text = (html: string) => html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim()

describe('where the studio is', () => {
  it('answers /studio/ and nothing else', () => {
    expect(isStudioPath('/studio/')).toBe(true)
    expect(isStudioPath('/studio')).toBe(true)
    expect(isStudioPath('/studio/x')).toBe(false)
    expect(isCoursesPath('/studio/')).toBe(false)
  })
})

describe('the way in', () => {
  it('is hidden for now: nothing in the player links to it', () => {
    expect(STUDIO_OPEN).toBe(false)
    storage()
    vi.stubGlobal('location', { hash: '', pathname: '/courses/', origin: 'http://localhost' })
    const html = renderToStaticMarkup(createElement(CoursePage))
    expect(html).not.toContain('/studio/')
    expect(text(html)).toContain('When a teacher sends you a course link, open it and save it here.')
  })

  it('the Learn page line, for when it opens, points teachers to the studio', () => {
    const html = renderToStaticMarkup(createElement(TeachLink))
    expect(html).toContain('href="/studio/"')
    expect(text(html)).toBe('Teaching? Make a course from these topics and share it as a link.')
  })
})

describe('editing a draft', () => {
  const start = addTopic(addNote(addTopic(newDraft(), 'dns')), 'caching')

  it('adds topics and notes in order, up to the limit', () => {
    expect(start.items.map((i) => (i.kind === 'topic' ? i.topicId : 'note'))).toEqual(['dns', 'note', 'caching'])
    let full: Course = newDraft()
    for (let i = 0; i < COURSE_LIMITS.items + 3; i++) full = addTopic(full, 'dns')
    expect(addNote(full).items).toHaveLength(COURSE_LIMITS.items)
  })

  it('moves an item by one place, and no further than the ends', () => {
    const order = (d: Course) => d.items.map((i) => (i.kind === 'topic' ? i.topicId : 'note'))
    expect(order(moveItem(start, 2, -1))).toEqual(['dns', 'caching', 'note'])
    expect(order(moveItem(start, 0, 1))).toEqual(['note', 'dns', 'caching'])
    expect(moveItem(start, 0, -1)).toBe(start)
    expect(moveItem(start, 2, 1)).toBe(start)
    expect(order(removeItem(start, 1))).toEqual(['dns', 'caching'])
    expect(start.items).toHaveLength(3)
  })

  it("keeps a topic's steps in the topic's order, and none picked as the whole topic", () => {
    let steps = toggleStep(undefined, 'quiz', COURSE_STEPS)
    steps = toggleStep(steps, 'learn', COURSE_STEPS)
    expect(steps).toEqual(['learn', 'quiz'])
    expect(toggleStep(toggleStep(steps, 'learn', COURSE_STEPS), 'quiz', COURSE_STEPS)).toBeUndefined()
  })

  it('starts a question with two empty options, which must be filled before sharing', () => {
    expect(newQuestion()).toEqual({ q: '', options: ['', ''], answer: 0 })
    const draft: Course = { v: 1, title: 'T', items: [{ kind: 'topic', topicId: 'dns', questions: [newQuestion()] }] }
    expect(validateCourse(draft).ok).toBe(false)
  })
})

describe("the studio's words for a problem", () => {
  const draft: Course = { v: 1, title: '', items: [{ kind: 'topic', topicId: 'dns', questions: [newQuestion()] }, { kind: 'note', title: 'Before the CDN', note: '' }] }
  const problems = () => {
    const check = validateCourse(draft)
    return check.ok ? [] : check.problems.map((p) => say(p.at, p.problem, draft))
  }

  it('names the item, the question and the field', () => {
    const dns = getLesson('dns')!.meta.title
    expect(problems()).toEqual([
      'The title is empty.',
      `In question 1 of 1. ${dns}: the question is empty.`,
      `In question 1 of 1. ${dns}: option 1 is empty.`,
      `In question 1 of 1. ${dns}: option 2 is empty.`,
      'In 2. Before the CDN: the note is empty.',
    ])
    expect(say('items', 'must hold at least one topic or note', newDraft())).toBe('The course needs at least one topic or note.')
  })
})

describe('drafts kept in this browser', () => {
  it('keeps, lists the last changed first, opens and deletes', () => {
    storage()
    putStudioCourse('a', { ...newDraft(), title: 'A' }, new Date('2026-12-17T10:00:00Z'))
    putStudioCourse('b', { ...newDraft(), title: 'B' }, new Date('2026-12-17T11:00:00Z'))
    putStudioCourse('a', { ...newDraft(), title: 'A2' }, new Date('2026-12-17T12:00:00Z'))
    expect(studioCourses().map((c) => c.draft.title)).toEqual(['A2', 'B'])
    expect(studioCourse('b')?.draft.title).toBe('B')
    removeStudioCourse('a')
    expect(studioCourses().map((c) => c.id)).toEqual(['b'])
  })

  it('reads nothing it did not write, and says when it could not keep a draft', () => {
    storage({ 'learn-runeazy:studio:v1': '[{"id":"x"},{"id":"y","updatedAt":"t","draft":{"title":"Y","items":[]}}]' })
    expect(studioCourses().map((c) => c.id)).toEqual(['y'])
    vi.stubGlobal('localStorage', undefined)
    expect(studioCourses()).toEqual([])
    expect(putStudioCourse('a', newDraft())).toBe(false)
  })
})

describe('the studio page', () => {
  it('lists the drafts with a way to start and to import', () => {
    storage()
    putStudioCourse('a', { ...newDraft(), title: 'Week 3', items: [{ kind: 'topic', topicId: 'dns' }] })
    vi.stubGlobal('location', { hash: '', pathname: '/studio/', origin: 'http://localhost' })
    const t = text(renderToStaticMarkup(createElement(StudioPage)))
    expect(t).toContain('Make a course from Learn')
    expect(t).toContain('New course')
    expect(t).toContain('Import course.json')
    expect(t).toContain('Week 3 1 item')
  })

  it('opens a draft in the editor, with its topics and what is left to fix', () => {
    storage()
    putStudioCourse('a', { v: 1, title: '', items: [{ kind: 'topic', topicId: 'dns' }] })
    vi.stubGlobal('location', { hash: '#a', pathname: '/studio/', origin: 'http://localhost' })
    const t = text(renderToStaticMarkup(createElement(StudioPage)))
    expect(t).toContain(`1. ${getLesson('dns')!.meta.title}`)
    expect(t).toContain('Steps to take')
    expect(t).toContain('Before you can share it The title is empty.')
  })
})
