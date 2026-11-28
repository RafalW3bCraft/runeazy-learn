import { describe, expect, it } from 'vitest'
import { lessons } from '@runeazy/learn-content/lessons'
import { splitTask, tryList } from '../src/lib/markdown'
import { PATH, pathOf, pathSteps } from '../src/lib/path'
import { MAP, MAP_EDGES, MAP_NODES } from '../src/lib/systemMap'
import { ideasOf } from '@runeazy/learn-content/lessons/ideas'
import { emptyProgress, lessonStatus } from '../src/lib/progress'

/** A topic is zoomed into, not stepped through: the idea first, then see it work, the real world, inside, play and check. */
describe('the steps of a topic', () => {
  it('are suggested idea first, and a topic with nothing to watch or to look inside has no such step', () => {
    expect(pathSteps({ walkthroughs: lessons[0].walkthroughs, inside: lessons[0].inside })).toEqual(['learn', 'watch', 'real', 'inside', 'try', 'quiz'])
    expect(pathSteps({ walkthroughs: [] })).toEqual(['learn', 'real', 'try', 'quiz'])
    for (const step of ['learn', 'watch', 'real', 'inside', 'try', 'quiz'] as const) expect(PATH[step].about.length).toBeGreaterThan(20)
  })

  it('are worked out from how the stage and the side panel are set', () => {
    expect(pathOf('walkthrough', 'learn', true)).toBe('watch')
    expect(pathOf('walkthrough', 'learn', false)).toBe('learn')
    expect(pathOf('playground', 'learn', true)).toBe('learn')
    expect(pathOf('playground', 'real', true)).toBe('real')
    expect(pathOf('playground', 'explore', true)).toBe('try')
    expect(pathOf('playground', 'build', true)).toBe('try')
    expect(pathOf('playground', 'quiz', true)).toBe('quiz')
  })

  it('are placed on one map of a whole system, where every part leads to a topic', () => {
    const ids = new Set(MAP_NODES.map((n) => n.id))
    expect(ids.size, 'duplicate map parts').toBe(MAP_NODES.length)
    for (const n of MAP_NODES) {
      expect(lessons.some((l) => l.meta.id === n.topic), `topic "${n.topic}" of map part ${n.id}`).toBe(true)
      expect(n.x >= 0 && n.x + n.w <= MAP.width && n.y >= 0 && n.y + MAP.nodeHeight <= MAP.height, `${n.id} is on the map`).toBe(true)
    }
    for (const e of MAP_EDGES) expect(ids.has(e.from) && ids.has(e.to), `connection ${e.from}-${e.to}`).toBe(true)
    // Every topic can be found on the map (CAP shares its parts with replication).
    for (const l of lessons) expect((l.real?.parts.length ?? 0) > 0, `${l.meta.id} is on the map`).toBe(true)
  })

  for (const lesson of lessons) {
    describe(lesson.meta.id, () => {
      it('has something to do in every step', () => {
        expect(lesson.content).toMatch(/^## Overview/m)
        expect(lesson.walkthroughs.length).toBeGreaterThan(0)
        // Try it is a checklist: challenges, or else the lesson's own list of things to try.
        if (lesson.missions.length === 0) {
          const things = tryList(lesson.content)
          expect(things.length).toBeGreaterThanOrEqual(3)
          // Each thing to try opens with one short sentence saying what to do; what then happens comes after it.
          for (const thing of things) {
            const [task, result] = splitTask(thing)
            expect(task.replace(/<[^>]+>/g, '').length, task).toBeLessThanOrEqual(120)
            expect(task + ' ' + result).toContain(thing.slice(0, 20))
          }
        }
        expect(lesson.quiz.length).toBeGreaterThan(0)
      })

      it('shows where it sits in a whole system, and one real company that does it', () => {
        const real = lesson.real
        expect(real, 'realworld.json').toBeDefined()
        if (!real) return
        // The full picture: the topic's own parts on the map, and one sentence saying where they sit.
        expect(real.parts.length).toBeGreaterThan(0)
        for (const part of real.parts) expect(MAP_NODES.some((n) => n.id === part), `map part "${part}"`).toBe(true)
        expect(real.where.length, 'where').toBeGreaterThan(40)
        expect(real.where.length, 'where is one sentence').toBeLessThanOrEqual(170)
        // The example: short, with real figures and a link to where they come from.
        expect(real.company.length).toBeGreaterThan(1)
        expect(real.system.length).toBeGreaterThan(1)
        expect(real.headline.length, 'headline').toBeGreaterThan(30)
        expect(real.headline.length, 'headline is one sentence').toBeLessThanOrEqual(150)
        expect(real.story.length, 'story').toBeGreaterThan(100)
        expect(real.story.length, 'story stays short').toBeLessThanOrEqual(460)
        expect(real.facts.length).toBeGreaterThanOrEqual(2)
        expect(real.facts.length).toBeLessThanOrEqual(4)
        for (const fact of real.facts) expect(fact.length, 'a fact is [name, value]').toBe(2)
        expect(real.takeaway.length, 'takeaway').toBeGreaterThan(30)
        expect(real.takeaway.length, 'takeaway is one sentence').toBeLessThanOrEqual(180)
        expect(real.sources.length).toBeGreaterThanOrEqual(1)
        expect(real.sources.length).toBeLessThanOrEqual(4)
        for (const source of real.sources) {
          expect(source.url, 'a source is a link').toMatch(/^https:\/\//)
          expect(source.label.length).toBeGreaterThan(3)
        }
        expect(real.asOf).toMatch(/^\d{4}$/)
      })

      // Changed on purpose (F4): a step is ticked once all of its items are done, and a topic is complete once its
      // core is done (every idea, the practice, the quiz passed). It used to be complete once the quiz was passed.
      it('ticks a step once all of its items are done, and is complete once its core is done', () => {
        const hasInside = (lesson.inside?.length ?? 0) > 0
        const total = 5 + Number(hasInside)
        const none = lessonStatus(lesson, undefined)
        expect(none.ticks).toEqual({ learn: false, watch: false, real: false, inside: !hasInside, try: false, quiz: false })
        expect(none).toMatchObject({ complete: false, started: false, done: 0, total, share: 0 })

        const all = {
          ...emptyProgress(),
          ideas: ideasOf(lesson).map((i) => i.id),
          examples: lesson.walkthroughs.map((w) => w.id),
          views: (lesson.inside ?? []).map((v) => v.id),
          real: true,
          experiments: tryList(lesson.content).map((_, i) => i),
          missions: lesson.missions.map((m) => m.id),
          quiz: { attempts: 1, best: lesson.quiz.length, passed: true, last: lesson.quiz.map(() => true) },
        }
        const everything = lessonStatus(lesson, all)
        expect(everything.ticks).toEqual({ learn: true, watch: true, real: true, inside: true, try: true, quiz: true })
        expect(everything).toMatchObject({ complete: true, started: true, done: total, share: 1 })

        // The core alone completes it: the examples, the real system, the looks inside and the code lab are depth.
        const core = { ...emptyProgress(), ideas: all.ideas, experiments: all.experiments.slice(0, 3), missions: all.missions, quiz: all.quiz }
        expect(lessonStatus(lesson, core).complete).toBe(true)
        // The quiz alone does not.
        expect(lessonStatus(lesson, { ...emptyProgress(), quiz: all.quiz })).toMatchObject({ complete: false, started: true })
      })
    })
  }
})
