import type { Lesson, QuizQuestion } from '@runeazy/learn-engine/types'
import { lessonStatus, type Progress } from './progress'
import { tryList } from './markdown'

/**
 * The game around the course: points for everything a learner finishes, levels, a daily goal and streak, badges
 * and boss rounds. Points for the steps of a topic are worked out from the progress itself, so they can never
 * be earned twice or lost; only the extras (boss rounds, the days learned) are kept on their own.
 */
export interface GameState {
  /** Points from outside the topics: boss rounds. */
  bonus: number
  /** Points earned on each day, by date ("2026-11-15"). */
  days: Record<string, number>
  /** Best boss-round result: answers right out of ten (the course's round; older keys from per-level rounds are ignored). */
  boss: Partial<Record<string, number>>
  /** The longest run of right guesses in Try it. */
  bestGuessRun: number
  sound: boolean
}

export const NEW_GAME: GameState = { bonus: 0, days: {}, boss: {}, bestGuessRun: 0, sound: true }
const KEY = 'learn-runeazy:game:v1'

export function loadGame(): GameState {
  try {
    return { ...NEW_GAME, ...JSON.parse(localStorage.getItem(KEY) ?? '{}') }
  } catch {
    return NEW_GAME
  }
}

export function saveGame(game: GameState) {
  try {
    localStorage.setItem(KEY, JSON.stringify(game))
  } catch {
    /* no storage: the game lasts for this visit only */
  }
}

/**
 * What each thing is worth. A step's points come once every item of it is done (all the ideas, all the examples, all
 * the looks inside, the real system walked); each experiment or challenge done, the quiz passed and the code lab
 * count on their own.
 */
export const POINTS = { watch: 10, learn: 10, inside: 15, tried: 10, quiz: 30, real: 10, lab: 40, bossRight: 10, bossPass: 50 }
export const DAILY_GOAL = 50
export const BOSS_QUESTIONS = 10
export const BOSS_PASS = 7
export const BOSS_SECONDS = 25

/** Points earned in one topic so far. */
export function lessonPoints(lesson: Lesson, progress: Progress): number {
  const p = progress[lesson.meta.id]
  if (!p) return 0
  const s = lessonStatus(lesson, p)
  // Every challenge ever done counts, also one done under a name it no longer has (the old rules counted it too).
  const things = lesson.missions.length > 0 ? new Set(p.missions).size : Math.min(new Set(p.experiments).size, tryList(lesson.content).length)
  const step = (has: number, ticked: boolean, points: number) => (has > 0 && ticked ? points : 0)
  return (
    step(s.depth.examples.total, s.ticks.watch, POINTS.watch) +
    step(s.core.ideas.total, s.ticks.learn, POINTS.learn) +
    step(s.depth.inside.total, s.ticks.inside, POINTS.inside) +
    things * POINTS.tried +
    step(s.quiz.of, s.quiz.passed, POINTS.quiz) +
    step(s.depth.real.total, s.ticks.real, POINTS.real) +
    step(s.depth.lab.total, s.depth.lab.done > 0, POINTS.lab)
  )
}

export function totalPoints(lessons: Lesson[], progress: Progress, game: GameState): number {
  return lessons.reduce((n, l) => n + lessonPoints(l, progress), 0) + game.bonus
}

const TITLES = ['Newcomer', 'Explorer', 'Apprentice', 'Builder', 'Engineer', 'Senior engineer', 'Staff engineer', 'Architect', 'Principal', 'Distinguished']

/** Points needed to reach a level: 0, 40, 120, 240, 400… each level asks for 40 more than the one before. */
export const levelStart = (level: number) => 20 * (level - 1) * level

/** The level a number of points makes, its name, and how far along to the next one. */
export function levelOf(points: number) {
  let level = 1
  while (levelStart(level + 1) <= points) level++
  const from = levelStart(level)
  const to = levelStart(level + 1)
  return { level, title: TITLES[Math.min(TITLES.length - 1, Math.floor((level - 1) / 2))], into: points - from, need: to - from, share: (points - from) / (to - from) }
}

/** A date as the key of `days`, in the learner's own time zone. */
export const dayKey = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`

/** Days in a row with any points, ending today (or yesterday, when today has none yet: the streak is still alive). */
export function streakOf(days: Record<string, number>, today: Date): number {
  const d = new Date(today)
  if (!days[dayKey(d)]) d.setDate(d.getDate() - 1)
  let run = 0
  while (days[dayKey(d)] > 0) {
    run++
    d.setDate(d.getDate() - 1)
  }
  return run
}

/** The last seven days, oldest first, for the week strip. */
export function weekOf(days: Record<string, number>, today: Date): { key: string; letter: string; points: number; today: boolean }[] {
  return Array.from({ length: 7 }, (_, i) => {
    const d = new Date(today)
    d.setDate(d.getDate() - (6 - i))
    return { key: dayKey(d), letter: 'SMTWTFS'[d.getDay()], points: days[dayKey(d)] ?? 0, today: i === 6 }
  })
}

export interface Badge {
  id: string
  name: string
  /** How it is earned, in a few words. */
  how: string
  earned: boolean
  /** For badges counted up to: how far along. */
  have?: number
  need?: number
}

/** What the badges look at. */
export interface GameFacts {
  /** Topics with anything done, and topics complete (their core done: lib/progress.ts). */
  started: number
  complete: number
  /** Topics with every look inside seen, with the quiz passed, with every experiment or challenge done, with the real system walked. */
  inside: number
  quizzes: number
  triedAll: number
  real: number
  /** Per road: topics complete, and topics on it. */
  /** Topics complete in each of the ten parts of a system. */
  parts: { id: string; name: string; complete: number; total: number }[]
  /** How many topics there are. */
  total: number
  streak: number
  points: number
}

export function badgesOf(facts: GameFacts, game: GameState): Badge[] {
  const count = (id: string, name: string, how: string, have: number, need: number): Badge => ({ id, name, how, earned: have >= need, have: Math.min(have, need), need })
  return [
    count('first-step', 'First steps', 'Finish anything in any topic', facts.started, 1),
    count('first-topic', 'Topic done', 'Complete a topic: its ideas, its practice and its quiz', facts.complete, 1),
    count('ten-topics', 'Getting serious', 'Complete 10 topics', facts.complete, 10),
    count('all-topics', 'The whole course', 'Complete every topic', facts.complete, facts.total),
    count('x-ray', 'X-ray vision', 'Look inside every part of 10 topics', facts.inside, 10),
    count('breaker', 'Chaos monkey', 'Do everything in Try it for 10 topics', facts.triedAll, 10),
    count('quiz-5', 'Sharp', 'Pass 5 quizzes', facts.quizzes, 5),
    count('quiz-25', 'Quiz master', 'Pass 25 quizzes', facts.quizzes, 25),
    count('real-10', 'Field trip', 'See 10 real companies\' systems', facts.real, 10),
    count('guess-5', 'Good instincts', 'Guess right 5 times in a row in Try it', game.bestGuessRun, 5),
    count('streak-3', 'Three in a row', 'Learn 3 days running', facts.streak, 3),
    count('streak-7', 'A full week', 'Learn 7 days running', facts.streak, 7),
    count('streak-30', 'Habit', 'Learn 30 days running', facts.streak, 30),
    count('points-1000', 'Four figures', 'Earn 1,000 points', facts.points, 1000),
    ...facts.parts.map((p) => count(`part-${p.id}`, p.name, `Complete every topic of ${p.name}`, p.complete, p.total)),
    count('boss', 'Boss beaten', `Get ${BOSS_PASS} of ${BOSS_QUESTIONS} in the boss round`, game.boss.course ?? 0, BOSS_PASS),
  ]
}

/** A question of a boss round: where it comes from, and its options shuffled. */
export interface BossQuestion {
  topic: string
  q: string
  options: string[]
  answer: number
  explain?: string
}

/** A small seeded random number generator (mulberry32), so a round can be drawn the same way twice in tests. */
export function seeded(seed: number) {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/** Ten questions for a boss round, drawn from the quizzes of a road's topics, at most two from one topic, answers shuffled. */
export function drawBoss(topics: { title: string; quiz: QuizQuestion[] }[], random: () => number, count = BOSS_QUESTIONS): BossQuestion[] {
  const pick = <T,>(list: T[]) => list.splice(Math.floor(random() * list.length), 1)[0]
  const pool: BossQuestion[] = []
  for (const t of topics) {
    const mine = [...t.quiz]
    for (let i = 0; i < 2 && mine.length; i++) {
      const q = pick(mine)
      pool.push({ topic: t.title, q: q.q, options: q.options, answer: q.answer, explain: q.explain })
    }
  }
  const round: BossQuestion[] = []
  while (round.length < count && pool.length) {
    const q = pick(pool)
    const order = q.options.map((_, i) => i)
    for (let i = order.length - 1; i > 0; i--) {
      const j = Math.floor(random() * (i + 1))
      ;[order[i], order[j]] = [order[j], order[i]]
    }
    round.push({ ...q, options: order.map((i) => q.options[i]), answer: order.indexOf(q.answer) })
  }
  return round
}

/** Points for a finished boss round: ten a right answer, and fifty more for passing. */
export const bossPoints = (right: number) => right * POINTS.bossRight + (right >= BOSS_PASS ? POINTS.bossPass : 0)
