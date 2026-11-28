import { lessons } from '@runeazy/learn-content/lessons'
import { PARTS } from './course'
import { badgesOf, levelOf, streakOf, totalPoints, type GameFacts, type GameState } from './game'
import { lessonStatus, type LessonStatus, type Progress } from './progress'

/** The learner's points right now. */
export const pointsNow = (progress: Progress, game: GameState) => totalPoints(lessons, progress, game)

/** Everything the profile card and the badges need to know, from the progress and the game state. */
export function gameFacts(progress: Progress, game: GameState, today = new Date()): GameFacts {
  const status = new Map(lessons.map((l) => [l.meta.id, lessonStatus(l, progress[l.meta.id])]))
  const count = (test: (s: LessonStatus) => boolean) => lessons.filter((l) => test(status.get(l.meta.id)!)).length
  return {
    started: count((s) => s.started),
    complete: count((s) => s.complete),
    inside: count((s) => s.depth.inside.total > 0 && s.ticks.inside),
    quizzes: count((s) => s.quiz.of > 0 && s.quiz.passed),
    triedAll: count((s) => s.core.practice.total > 0 && s.ticks.try),
    real: count((s) => s.depth.real.done > 0),
    parts: PARTS.map((p) => ({ id: p.id, name: p.name, complete: p.items.filter((t) => status.get(t.id)?.complete).length, total: p.items.length })),
    total: lessons.length,
    streak: streakOf(game.days, today),
    points: pointsNow(progress, game),
  }
}

/** The whole picture for the player card: points, level, streak and badges. */
export function player(progress: Progress, game: GameState, today = new Date()) {
  const facts = gameFacts(progress, game, today)
  return { facts, level: levelOf(facts.points), badges: badgesOf(facts, game) }
}
