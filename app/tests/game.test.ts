import { describe, expect, it } from 'vitest'
import { LEVELS } from '@runeazy/learn-engine/types'
import { lessons } from '@runeazy/learn-content/lessons'
import { levelRoad } from '@runeazy/learn-content/lessons/roadmaps'
import { BOSS_PASS, BOSS_QUESTIONS, NEW_GAME, POINTS, bossPoints, dayKey, drawBoss, lessonPoints, levelOf, levelStart, seeded, streakOf, weekOf } from '../src/lib/game'
import { gameFacts, player, pointsNow } from '../src/lib/gameFacts'
import { ideasOf } from '@runeazy/learn-content/lessons/ideas'
import { tryList } from '../src/lib/markdown'
import { PROGRESS, emptyProgress, type LessonProgress, type Progress, type QuizRecord } from '../src/lib/progress'
import type { Lesson } from '@runeazy/learn-engine/types'

const passed = (of: number): QuizRecord => ({ attempts: 1, best: of, passed: true, last: Array.from({ length: of }, () => true) })
/** A topic's core done, and nothing more: every idea, the practice, the quiz passed. */
const coreOf = (l: Lesson): LessonProgress => ({
  ...emptyProgress(),
  ideas: ideasOf(l).map((i) => i.id),
  experiments: tryList(l.content)
    .map((_, i) => i)
    .slice(0, PROGRESS.practice),
  missions: l.missions.map((m) => m.id),
  quiz: passed(l.quiz.length),
})

/** The game around the course: points come from progress, levels from points, streaks from days, badges from all of it. */
describe('game', () => {
  const caching = lessons.find((l) => l.meta.id === 'caching')!
  const ids = { ideas: ideasOf(caching).map((i) => i.id), examples: caching.walkthroughs.map((w) => w.id), views: caching.inside!.map((v) => v.id) }

  // Changed on purpose (F4): a step's points come once every item of it is done. They used to come with one example
  // watched, the last idea opened or one look inside, and the quiz's with any finished attempt.
  it('gives no points for nothing, and a step its points once every item of it is done', () => {
    expect(pointsNow({}, NEW_GAME)).toBe(0)
    const some: Progress = { caching: { ...emptyProgress(), ideas: ids.ideas.slice(0, -1), examples: ids.examples.slice(0, 1), views: ids.views.slice(0, 1), quiz: { attempts: 2, best: 2, passed: false, last: [true, true, false, false] } } }
    expect(lessonPoints(caching, some)).toBe(0)
    const steps: Progress = { caching: { ...emptyProgress(), ...ids } }
    expect(lessonPoints(caching, steps)).toBe(POINTS.watch + POINTS.learn + POINTS.inside)
    const things = tryList(caching.content).length
    const all: Progress = { caching: { ...emptyProgress(), ...ids, real: true, quiz: passed(caching.quiz.length), experiments: Array.from({ length: things }, (_, i) => i) } }
    expect(lessonPoints(caching, all)).toBe(POINTS.watch + POINTS.learn + POINTS.inside + POINTS.real + POINTS.quiz + things * POINTS.tried)
    expect(pointsNow(all, { ...NEW_GAME, bonus: 120 })).toBe(lessonPoints(caching, all) + 120)
  })

  it('turns points into levels that each ask for more than the last', () => {
    expect(levelOf(0)).toMatchObject({ level: 1, into: 0 })
    expect(levelOf(levelStart(2) - 1).level).toBe(1)
    expect(levelOf(levelStart(2)).level).toBe(2)
    for (let l = 1; l < 20; l++) expect(levelStart(l + 2) - levelStart(l + 1)).toBeGreaterThan(levelStart(l + 1) - levelStart(l))
    const mid = levelOf(levelStart(5) + 10)
    expect(mid.share).toBeGreaterThan(0)
    expect(mid.share).toBeLessThan(1)
    expect(mid.title.length).toBeGreaterThan(3)
  })

  it('counts a streak of days in a row, alive until a whole day is missed', () => {
    const today = new Date(2026, 10, 15)
    const day = (back: number) => {
      const d = new Date(today)
      d.setDate(d.getDate() - back)
      return dayKey(d)
    }
    expect(streakOf({}, today)).toBe(0)
    expect(streakOf({ [day(0)]: 10 }, today)).toBe(1)
    expect(streakOf({ [day(0)]: 10, [day(1)]: 30, [day(2)]: 5 }, today)).toBe(3)
    // Nothing yet today: yesterday's streak still stands.
    expect(streakOf({ [day(1)]: 30, [day(2)]: 5 }, today)).toBe(2)
    // A missed day ends it.
    expect(streakOf({ [day(2)]: 5, [day(3)]: 5 }, today)).toBe(0)
    const week = weekOf({ [day(0)]: 10, [day(6)]: 4 }, today)
    expect(week.length).toBe(7)
    expect(week[6]).toMatchObject({ today: true, points: 10 })
    expect(week[0].points).toBe(4)
  })

  // Changed on purpose (F4): "Topic done" and the badges counting topics follow the new meaning of complete (the
  // core done); one example and the quiz no longer make a topic complete. "First steps" is anything done.
  it('awards badges as they are earned, with how far along the others are', () => {
    const none = player({}, NEW_GAME).badges
    expect(none.every((b) => !b.earned)).toBe(true)
    expect(new Set(none.map((b) => b.id)).size).toBe(none.length)
    for (const b of none) expect(b.how.length).toBeGreaterThan(10)
    const begun: Progress = { caching: { ...emptyProgress(), examples: ids.examples.slice(0, 1), quiz: passed(caching.quiz.length) } }
    expect(player(begun, NEW_GAME).badges.find((b) => b.id === 'first-step')?.earned).toBe(true)
    expect(player(begun, NEW_GAME).badges.find((b) => b.id === 'first-topic')?.earned).toBe(false)
    const p: Progress = { caching: coreOf(caching) }
    const some = player(p, NEW_GAME).badges
    expect(some.find((b) => b.id === 'first-step')?.earned).toBe(true)
    expect(some.find((b) => b.id === 'first-topic')?.earned).toBe(true)
    expect(some.find((b) => b.id === 'ten-topics')).toMatchObject({ earned: false, have: 1, need: 10 })
    expect(player({}, { ...NEW_GAME, boss: { course: BOSS_PASS } }).badges.find((b) => b.id === 'boss')?.earned).toBe(true)
    const everything: Progress = Object.fromEntries(lessons.map((l) => [l.meta.id, coreOf(l)]))
    const facts = gameFacts(everything, NEW_GAME)
    expect(facts.complete).toBe(lessons.length)
    for (const r of facts.parts) expect(r.complete).toBe(r.total)
    expect(facts.parts.reduce((n, r) => n + r.total, 0)).toBe(facts.total)
    expect(player(everything, NEW_GAME).badges.find((b) => b.id === 'all-topics')?.earned).toBe(true)
  })

  it('draws a boss round for every road: ten questions, two a topic at most, the right answer still right', () => {
    for (const level of LEVELS) {
      const topics = levelRoad(level)
        .topics.filter((t) => t.lesson)
        .map((t) => ({ title: t.title, quiz: t.lesson!.quiz }))
      const round = drawBoss(topics, seeded(42))
      expect(round.length, level).toBe(BOSS_QUESTIONS)
      const perTopic = new Map<string, number>()
      for (const q of round) {
        perTopic.set(q.topic, (perTopic.get(q.topic) ?? 0) + 1)
        const options = [...q.options].sort()
        const source = topics.filter((t) => t.title === q.topic).flatMap((t) => t.quiz)
          .find((s) => s.q === q.q && JSON.stringify([...s.options].sort()) === JSON.stringify(options))!
        expect(q.options[q.answer]).toBe(source.options[source.answer])
        expect([...q.options].sort()).toEqual([...source.options].sort())
      }
      expect(Math.max(...perTopic.values())).toBeLessThanOrEqual(2)
      // The same seed draws the same round; another seed, another.
      expect(drawBoss(topics, seeded(42)).map((q) => q.q)).toEqual(round.map((q) => q.q))
      expect(drawBoss(topics, seeded(7)).map((q) => q.q)).not.toEqual(round.map((q) => q.q))
    }
    expect(bossPoints(BOSS_PASS)).toBe(BOSS_PASS * POINTS.bossRight + POINTS.bossPass)
    expect(bossPoints(BOSS_PASS - 1)).toBe((BOSS_PASS - 1) * POINTS.bossRight)
  })
})
