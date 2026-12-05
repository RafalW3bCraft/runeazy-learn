import { describe, expect, it } from 'vitest'
import { getLesson, lessons } from '@runeazy/learn-content/lessons'
import { lessonBrief } from '../src/lib/lessonBrief'
import { stepOrder, type PathStep } from '../src/lib/path'

const activities: PathStep[] = ['learn', 'watch', 'try', 'quiz', 'real', 'inside']

describe('Guided activity context and outcomes', () => {
  it('covers each of the six activities with its own context and outcome for every published topic', () => {
    const repeats: string[] = []
    for (const lesson of lessons) {
      const id = lesson.meta.id
      expect(stepOrder(lesson), id).toEqual(activities)
      const contexts = new Set<string>()
      const outcomes = new Set<string>()
      for (const step of activities) {
        const { title, context, outcome } = lessonBrief(lesson, step)
        const where = `${id}/${step}`
        expect(title.trim(), where).not.toBe('')
        expect(context.trim(), where).not.toBe('')
        expect(outcome.trim(), where).not.toBe('')
        expect([title, context, outcome].join(' '), where).not.toMatch(/\{\{|\bPress Play\b/i)
        if (contexts.has(context)) repeats.push(`${where} repeats context ${context}`)
        if (outcomes.has(outcome)) repeats.push(`${where} repeats outcome ${outcome}`)
        contexts.add(context)
        outcomes.add(outcome)
      }
    }
    expect(repeats).toEqual([])
  })

  it('uses the actual case, mechanism and state in a system design topic', () => {
    const lesson = getLesson('caching')!
    expect(lessonBrief(lesson, 'learn').outcome).toContain('Cache-aside')
    expect(lessonBrief(lesson, 'watch').context).toContain('database')
    expect(lessonBrief(lesson, 'try').outcome).toContain('Cache hit rate')
    expect(lessonBrief(lesson, 'quiz').outcome).toContain('Cache-aside')
    expect(lessonBrief(lesson, 'real').title).toContain('Memcache')
    expect(lessonBrief(lesson, 'inside').outcome).toContain('getProduct')
  })

  it('takes a rebuilt provider lesson\'s worked example from its own walkthroughs', () => {
    // Every provider lesson now has its own model; none falls back to the two-number template text.
    const lesson = getLesson('azure-container-apps')!
    const example = lessonBrief(lesson, 'watch')
    expect(example.title).toBe('A burst with the defaults')
    expect(example.context).toContain('5 messages per replica')
    expect(example.context).not.toContain('Concurrent request slots')
    expect(lessonBrief(lesson, 'inside').title).toBe('Inside a scale decision')
  })

  it('labels an illustrative model based on a reference without implying a production deployment', () => {
    const lesson = getLesson('pg-cloud-multi-tenancy')!
    const policy = lessonBrief(lesson, 'real')
    expect(policy.title).toBe('The documented idea behind Multi-tenancy')
    expect(policy.outcome).toContain('assumption')
  })
})
