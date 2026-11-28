import { describe, expect, it } from 'vitest'
import { getLesson, lessons } from '@runeazy/learn-content/lessons'
import { learnWalks } from '@runeazy/learn-content/lessons/ideas'
import { emptyProgress } from '../src/lib/progress'
import { topicHome } from '../src/lib/topicHome'

describe('a topic’s home page', () => {
  const lesson = getLesson('load-balancer')!

  it('counts the ideas and their scenes before the learner starts', () => {
    const h = topicHome(lesson, undefined)
    const ideas = h.groups.flatMap((g) => g.sections).find((s) => s.step === 'learn')!
    const scenes = learnWalks(lesson).reduce((n, w) => n + w.steps.length, 0)
    expect(h.counts.find((c) => c.word === 'ideas')?.n).toBe(ideas.items.length)
    expect(h.counts.find((c) => c.word === 'scenes')?.n).toBe(scenes)
    expect(ideas.items.reduce((n, i) => n + i.pips, 0)).toBe(scenes)
    expect(ideas.holds).toBe(`${ideas.items.length} ideas, ${scenes} scenes`)
  })

  it('starts at the first idea, then continues at the first thing not done', () => {
    const fresh = topicHome(lesson, undefined)
    expect(fresh.next).toMatchObject({ started: false, section: 'Idea 1 of 7', open: { to: 'idea', id: 'overview' } })
    const p = { ...emptyProgress(), ideas: ['overview'] }
    const later = topicHome(lesson, p)
    expect(later.next?.started).toBe(true)
    expect(later.next?.open).not.toEqual({ to: 'idea', id: 'overview' })
    expect(later.done).toBeGreaterThan(0)
  })

  it('lists every idea, example and look inside of every topic', () => {
    for (const l of lessons) {
      const h = topicHome(l, undefined)
      const items = (step: string) => h.groups.flatMap((g) => g.sections).find((s) => s.step === step)?.items.length ?? 0
      expect(items('learn'), l.meta.id).toBe(learnWalks(l).length)
      expect(items('watch'), l.meta.id).toBe(l.walkthroughs.length)
      expect(items('inside'), l.meta.id).toBe(l.inside?.length ?? 0)
      expect(h.next, l.meta.id).not.toBeNull()
    }
  })
})
