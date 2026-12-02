import { describe, expect, it } from 'vitest'
import { getLesson, lessons } from '@runeazy/learn-content/lessons'
import { COURSE } from '../src/lib/course'
import { landingCounts, levelRoads, startLine } from '../src/lib/landing'

/** The landing page (DESIGN.md 9): its numbers come from the lessons, and its one Start goes where it says. */
describe('the landing page', () => {
  it('counts what is inside from the lessons', () => {
    const c = landingCounts()
    expect(c.topics).toBe(COURSE.length)
    expect(c.topics).toBe(371)
    expect(c.real).toBe(lessons.filter((l) => l.real).length)
    expect(c.quiz).toBe(lessons.reduce((n, l) => n + l.quiz.length, 0))
    expect(c.parts).toBe(10)
    expect(c.levels).toBe(4)
    for (const v of Object.values(c)) expect(Number.isInteger(v) && v > 0).toBe(true)
    // Counted again for a smaller set, so the numbers are not written down anywhere.
    const one = landingCounts([getLesson('caching')!])
    expect(one.topics).toBe(1)
    expect(one.quiz).toBe(getLesson('caching')!.quiz.length)
  })

  it('lists the four levels with their roads, each starting on a topic that opens', () => {
    const roads = levelRoads()
    expect(roads.map((r) => r.name)).toEqual(['Beginner', 'Associate', 'Professional', 'Expert'])
    expect(roads[0].goal).toBe('Understand the building blocks')
    for (const r of roads) {
      expect(r.topics).toBeGreaterThan(0)
      expect(getLesson(r.first!.id), r.level).toBeDefined()
      expect(`${r.goal}`).not.toMatch(/[—–]/)
    }
  })

  it('says Start with the first topic on a first visit, Continue to the place saved after that', () => {
    const first = startLine('')
    expect(first).toMatchObject({ kind: 'start', topic: 'networking-basics', small: 'Topic 1 of 371', large: 'Start with Networking basics: IP, TCP and UDP' })
    const back = startLine('/learn/topic/caching/try')
    expect(back).toMatchObject({ kind: 'continue', route: { lessonId: 'caching', path: 'try' }, small: 'Continue where you were', large: 'Caching, Try it' })
    // A saved address that is no topic is a first visit.
    expect(startLine('/learn').kind).toBe('start')
  })
})
