import { type Lesson, type Walkthrough } from '@runeazy/learn-engine/types'
import { ideasOf, learnWalks } from '@runeazy/learn-content/lessons/ideas'
import { tryList } from './markdown'
import { PROGRESS, lessonStatus, type LessonProgress } from './progress'

/**
 * A topic's counts and its "about" minutes (DESIGN.md 12.4, "Minutes"), for the lane's core meter, the outline and
 * the home page. Every figure is derived from the lesson's own data:
 *   ideas        messages x 4 s + 6 s per scene
 *   experiments  the experiment's wait + 45 s
 *   quiz         30 s a question
 *   examples     the words at 200 a minute + 10 s a step
 *   Inside       12 s a step
 *   real system  25 s a step
 * Pure: no store, no DOM.
 */
export const MINUTES = { message: 4, scene: 6, experiment: 45, question: 30, wordsPerMinute: 200, exampleStep: 10, insideStep: 12, realStep: 25 }

/** One group of a topic's items: how many there are, how many are done, and the seconds they take. */
export interface Group {
  count: number
  done: number
  /** Seconds for all of them. */
  seconds: number
  /** Seconds for the ones not done yet. */
  left: number
}

export interface Outline {
  ideas: Group
  examples: Group
  experiments: Group
  quiz: Group
  /** The Inside views. */
  views: Group
  real: Group
  /** The core: ideas, experiments and the quiz's questions (DESIGN.md 3, the core meter: "7 of 15 done, about 7 min left"). */
  core: { count: number; done: number; minutes: number; left: number }
  /** Everything else: examples, the real system and Inside. */
  depth: { minutes: number; left: number }
}

const words = (text: string | undefined) => (text ? text.split(/\s+/).filter(Boolean).length : 0)

/** Seconds an idea's scene takes to play: 4 s a message and 6 s a scene. */
const ideaSeconds = (walk: Walkthrough) => walk.steps.reduce((sum, step) => sum + MINUTES.scene + MINUTES.message * (step.packets?.length ?? 0), 0)

/** Seconds to read and play an example: its words at 200 a minute and 10 s a step. */
export const exampleSeconds = (walk: Walkthrough) =>
  Math.round(
    (words(walk.title) + words(walk.summary) + walk.steps.reduce((n, s) => n + words(s.title) + words(s.subtitle) + words(s.text), 0)) * (60 / MINUTES.wordsPerMinute),
  ) + MINUTES.exampleStep * walk.steps.length

/** Whole minutes, rounded up, never 0 for something that takes time: "about 7 min". */
export const minutes = (seconds: number) => (seconds <= 0 ? 0 : Math.max(1, Math.round(seconds / 60)))

function group(items: { seconds: number; done: boolean }[]): Group {
  return {
    count: items.length,
    done: items.filter((i) => i.done).length,
    seconds: items.reduce((n, i) => n + i.seconds, 0),
    left: items.reduce((n, i) => n + (i.done ? 0 : i.seconds), 0),
  }
}

/** A topic's counts and minutes, with what the visitor has done (`p`, their progress in it). */
export function outline(lesson: Lesson, p?: LessonProgress): Outline {
  const status = lessonStatus(lesson, p)
  const earlier = p?.earlier ?? {}
  const walks = learnWalks(lesson)
  const ideas = group(ideasOf(lesson).map((idea, i) => ({ seconds: ideaSeconds(walks[i]), done: Boolean(earlier.learn) || Boolean(p?.ideas.includes(idea.id)) })))
  const examples = group(lesson.walkthroughs.map((w) => ({ seconds: exampleSeconds(w), done: Boolean(earlier.watch) || Boolean(p?.examples.includes(w.id)) })))
  const challenges = lesson.missions.length > 0
  const things = challenges ? lesson.missions.map((m) => m.id) : tryList(lesson.content).map((_, i) => i)
  const experiments = group(
    things.map((thing, i) => ({
      seconds: (lesson.experiments?.[i]?.wait ?? PROGRESS.wait) + MINUTES.experiment,
      done: challenges ? Boolean(p?.missions.includes(thing as string)) : Boolean(p?.experiments.includes(thing as number)),
    })),
  )
  // A question counts as done once the quiz is passed; before that, the best first-try score of one attempt.
  const right = status.quiz.passed ? status.quiz.of : (status.quiz.best ?? 0)
  const quiz = group(lesson.quiz.map((_, i) => ({ seconds: MINUTES.question, done: i < right })))
  const views = group((lesson.inside ?? []).map((v) => ({ seconds: MINUTES.insideStep * v.steps.length, done: Boolean(earlier.inside) || Boolean(p?.views.includes(v.id)) })))
  const real = group(lesson.real ? [{ seconds: MINUTES.realStep * (lesson.real.walk?.steps.length ?? 1), done: Boolean(p?.real) }] : [])
  const coreGroups = [ideas, experiments, quiz]
  const depthGroups = [examples, real, views]
  const sum = (gs: Group[], f: (g: Group) => number) => gs.reduce((n, g) => n + f(g), 0)
  return {
    ideas,
    examples,
    experiments,
    quiz,
    views,
    real,
    core: { count: sum(coreGroups, (g) => g.count), done: sum(coreGroups, (g) => g.done), minutes: minutes(sum(coreGroups, (g) => g.seconds)), left: minutes(sum(coreGroups, (g) => g.left)) },
    depth: { minutes: minutes(sum(depthGroups, (g) => g.seconds)), left: minutes(sum(depthGroups, (g) => g.left)) },
  }
}

const KIND_ORDER = ['normal', 'failure', 'tradeoff'] as const

/** Show normal examples first, then failures and tradeoffs in their authored order. */
export function examplesInOrder(lesson: Pick<Lesson, 'walkthroughs'>): { example: Walkthrough; index: number }[] {
  const rank = (w: Walkthrough) => KIND_ORDER.indexOf(w.kind ?? 'normal')
  return lesson.walkthroughs
    .map((example, index) => ({ example, index }))
    .sort((a, b) => rank(a.example) - rank(b.example) || a.index - b.index)
}
