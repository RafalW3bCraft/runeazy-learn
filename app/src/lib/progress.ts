import type { Lesson } from '@runeazy/learn-engine/types'
import { getLab, LABS_SHOWN, RECOVERY_LESSON } from '@runeazy/learn-content/lessons/labs'
import { ideasOf } from '@runeazy/learn-content/lessons/ideas'
import { tryList } from './markdown'
import { pathSteps, type PathStep } from './path'

/** The numbers that decide what counts, in one place so they can be tuned. */
export const PROGRESS = {
  /** Experiments that make a topic's practice done (all of them, where it has fewer). */
  practice: 3,
  /**
   * Share of a quiz's questions to get right at the first try, within one attempt, to pass it: all of them (DESIGN.md
   * 11, "the quiz counts when all four are right"). A question missed the first time still counts when it comes back
   * after the last one and is answered right at its first try then (lib/quizLoop.ts quizCounts).
   */
  pass: 1,
  /** Seconds the live system must stay in an experiment's state when experiments.json gives no `wait`. */
  wait: 4,
  /** How much each part of the core counts toward a topic's progress bar. */
  share: { ideas: 1, practice: 1, quiz: 1 },
}

/** The quiz of a topic, from its finished attempts. */
export interface QuizRecord {
  /** Attempts finished. */
  attempts: number
  /** The most questions right at the first try within one attempt. Null when no attempt has been scored yet. */
  best: number | null
  /** Passed: every question right at its first try within one attempt, the first time or when it came back (or passed before attempts were scored). */
  passed: boolean
  /** The last finished attempt, question by question: right at the first try. Its misses are the ones to look at again. */
  last: boolean[]
}

/** What a learner has done in one topic, item by item. */
export interface LessonProgress {
  /** Ideas played to their end, by id (lib/ideas.ts). */
  ideas: string[]
  /** Examples played to their end, by id. */
  examples: string[]
  /** Looks inside played to their last step, by id. */
  views: string[]
  /** The real system was walked to its end. */
  real: boolean
  /** Experiments done (things to try), by their place in the "## Try it" list. */
  experiments: number[]
  /** The prediction made before each experiment that was done: the option picked, right or wrong. None when it was skipped. */
  predictions: Record<number, number>
  /** Challenges done, by id. */
  missions: string[]
  /** Every test of the code lab passed, once. */
  lab: boolean
  recoveryVerified?: boolean
  /** The quiz's finished attempts. */
  quiz: QuizRecord | null
  /**
   * What was finished before progress was kept item by item (saved progress v2): a step ticked then counts every one
   * of its items as done, and a topic that was complete then (its quiz passed) stays complete.
   */
  earlier?: Partial<Record<'learn' | 'watch' | 'inside' | 'complete', true>>
}

export type Progress = Record<string, LessonProgress>

const KEY = 'learn-runeazy:progress:v3'
/** Until November 2026 progress was a few ticks per topic. It is read once and left where it is. */
const V2_KEY = 'learn-runeazy:progress:v2'
/** v1 stored a plain list of lesson ids whose quiz was passed. */
const V1_KEY = 'learn-runeazy:completed'

export const emptyProgress = (): LessonProgress => ({ ideas: [], examples: [], views: [], real: false, experiments: [], predictions: {}, missions: [], lab: false, quiz: null })

const PASSED_EARLIER: QuizRecord = { attempts: 0, best: null, passed: true, last: [] }

const strings = (v: unknown): string[] => (Array.isArray(v) ? [...new Set(v.filter((x): x is string => typeof x === 'string'))] : [])
const places = (v: unknown): number[] => (Array.isArray(v) ? [...new Set(v.filter((x): x is number => Number.isInteger(x) && x >= 0))] : [])
const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)

/** One topic as saved, whatever state it is in: anything that cannot be read is left out, nothing else. */
function readTopic(raw: unknown): LessonProgress {
  const p = isRecord(raw) ? raw : {}
  const predictions: Record<number, number> = {}
  if (isRecord(p.predictions)) for (const [k, v] of Object.entries(p.predictions)) if (Number.isInteger(Number(k)) && Number.isInteger(v)) predictions[Number(k)] = v as number
  const q = isRecord(p.quiz) ? p.quiz : null
  const quiz: QuizRecord | null = q
    ? {
        attempts: Number.isInteger(q.attempts) ? (q.attempts as number) : 0,
        best: Number.isInteger(q.best) ? (q.best as number) : null,
        passed: q.passed === true,
        last: Array.isArray(q.last) ? q.last.map((x) => x === true) : [],
      }
    : null
  const earlier = (isRecord(p.earlier) ? Object.fromEntries(Object.entries(p.earlier).filter(([k, v]) => ['learn', 'watch', 'inside', 'complete'].includes(k) && v === true)) : {}) as NonNullable<LessonProgress['earlier']>
  return {
    ideas: strings(p.ideas),
    examples: strings(p.examples),
    views: strings(p.views),
    real: p.real === true,
    experiments: places(p.experiments),
    predictions,
    missions: strings(p.missions),
    lab: p.lab === true,
    ...(p.recoveryVerified === true ? { recoveryVerified: true } : {}),
    quiz,
    ...(Object.keys(earlier).length ? { earlier } : {}),
  }
}

/**
 * Progress saved as it was until November 2026 (v2): per topic `{ missions, lab, quiz, learn?, watch?, real?,
 * inside?, tried? }`. Nothing is taken away: a step that was ticked counts all its items as done, a passed quiz stays
 * passed, a topic complete then stays complete, and every thing to try that was ticked is an experiment done.
 */
export function fromV2(raw: unknown): Progress {
  const v2 = isRecord(raw) ? { ...raw } : {}
  // "Client–Server & DNS" was split in two; what was done there was all about DNS.
  if (v2['client-server-dns'] && !v2.dns) v2.dns = v2['client-server-dns']
  delete v2['client-server-dns']
  const progress: Progress = {}
  for (const [id, value] of Object.entries(v2)) {
    const p = isRecord(value) ? value : {}
    const earlier: NonNullable<LessonProgress['earlier']> = {}
    if (p.learn === true) earlier.learn = true
    if (p.watch === true) earlier.watch = true
    if (p.inside === true) earlier.inside = true
    if (p.quiz === true) earlier.complete = true
    progress[id] = {
      ...emptyProgress(),
      real: p.real === true,
      experiments: places(p.tried),
      missions: strings(p.missions),
      lab: p.lab === true,
      quiz: p.quiz === true ? PASSED_EARLIER : null,
      ...(Object.keys(earlier).length ? { earlier } : {}),
    }
  }
  return progress
}

const fromV1 = (raw: unknown): Progress =>
  Object.fromEntries(strings(raw).map((id) => [id, { ...emptyProgress(), quiz: PASSED_EARLIER, earlier: { complete: true } } satisfies LessonProgress]))

/** Saved progress, item by item. A visitor whose progress was saved the old way gets it read the new way (`fromV2`). */
export function loadProgress(): Progress {
  const read = (key: string) => {
    try {
      const raw = localStorage.getItem(key)
      return raw === null ? undefined : (JSON.parse(raw) as unknown)
    } catch {
      return undefined
    }
  }
  const v3 = read(KEY)
  if (isRecord(v3)) return Object.fromEntries(Object.entries(v3).map(([id, p]) => [id, readTopic(p)]))
  const v2 = read(V2_KEY)
  if (v2 !== undefined) return fromV2(v2)
  return fromV1(read(V1_KEY))
}

/** Progress in this browser's storage (slots/extensions.ts browserProgress). */
export function saveProgress(progress: Progress): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(progress))
  } catch {
    /* private mode / storage blocked: progress just won't persist */
  }
}

/** How many there are of something, and how many of them are done. */
export interface Count {
  done: number
  total: number
}

export interface LessonStatus {
  /** What makes a topic complete, with the quiz: every idea seen, and the practice done (PROGRESS.practice experiments, or every challenge). */
  core: { ideas: Count; practice: Count }
  /** The quiz: the best first-try score of one attempt (null before any), out of how many questions, and whether it is passed. */
  quiz: { best: number | null; of: number; passed: boolean }
  /** Further in, not needed for the topic to be complete: the examples, the real system, the looks inside, the code lab. */
  depth: { examples: Count; real: Count; inside: Count; lab: Count }
  /** The core is done: every idea seen, the practice done and the quiz passed. */
  complete: boolean
  /** Anything of the topic is done. */
  started: boolean
  /** How far along the core is, from 0 to 1, for a progress bar: 1 exactly when the topic is complete. */
  share: number
  /** A tick for each of the topic's steps: every item of it is done. A step the topic does not have counts as done. */
  ticks: Record<PathStep, boolean>
  /** Steps ticked, out of the steps the topic has. */
  done: number
  total: number
}

const count = (done: number, total: number): Count => ({ done: Math.min(done, total), total })
const full = (c: Count) => c.done >= c.total

/** The questions a quiz of `of` questions needs right at the first try within one attempt. */
export const passMark = (of: number) => Math.ceil(PROGRESS.pass * of)

/** Seconds the live system must stay in the state of experiment `index` of a topic for it to count as done. */
export const experimentWait = (lesson: Lesson, index: number) => lesson.experiments?.[index]?.wait ?? PROGRESS.wait

/** Everything a screen needs to know about how far a learner is in a topic. */
export function lessonStatus(lesson: Lesson, p: LessonProgress | undefined): LessonStatus {
  const earlier = p?.earlier ?? {}
  const has = (all: string[], ids: string[] | undefined) => all.filter((id) => ids?.includes(id)).length
  const ideaIds = ideasOf(lesson).map((i) => i.id)
  const exampleIds = lesson.walkthroughs.map((w) => w.id)
  const viewIds = (lesson.inside ?? []).map((v) => v.id)
  const ideas = count(earlier.learn ? ideaIds.length : has(ideaIds, p?.ideas), ideaIds.length)
  const examples = count(earlier.watch ? exampleIds.length : has(exampleIds, p?.examples), exampleIds.length)
  const inside = count(earlier.inside ? viewIds.length : has(viewIds, p?.views), viewIds.length)
  const real = count(p?.real ? 1 : 0, lesson.real ? 1 : 0)
  const lab = LABS_SHOWN && lesson.meta.id === RECOVERY_LESSON
    ? count(p?.recoveryVerified ? 1 : 0, 1)
    : count(p?.lab ? 1 : 0, getLab(lesson.meta.id) ? 1 : 0)
  // The practice: every challenge, in a topic that has them; else enough of its experiments. They are counted as they
  // were saved, so a challenge or a thing to try that was renamed or moved since is not taken away.
  const challenges = lesson.missions.length > 0
  const things = challenges ? lesson.missions.length : tryList(lesson.content).length
  const tried = Math.min(new Set<string | number>(challenges ? p?.missions : p?.experiments).size, things)
  const practice = count(tried, challenges ? things : Math.min(PROGRESS.practice, things))
  const of = lesson.quiz.length
  const quiz = { best: p?.quiz?.best ?? null, of, passed: of === 0 || Boolean(p?.quiz?.passed) }
  const complete = Boolean(earlier.complete) || (full(ideas) && full(practice) && quiz.passed)
  const ticks: Record<PathStep, boolean> = { learn: full(ideas), watch: full(examples), real: full(real), inside: full(inside), try: tried >= things, quiz: quiz.passed }
  const steps = pathSteps(lesson)
  const done = steps.filter((step) => ticks[step]).length
  const part = (c: Count) => (c.total ? c.done / c.total : 1)
  const w = PROGRESS.share
  const share = complete ? 1 : Math.min(0.999, (w.ideas * part(ideas) + w.practice * part(practice) + w.quiz * Number(quiz.passed)) / (w.ideas + w.practice + w.quiz))
  const started = complete || ideas.done + examples.done + inside.done + real.done + lab.done + tried > 0 || (p?.quiz?.attempts ?? 0) > 0 || (quiz.passed && of > 0)
  return { core: { ideas, practice }, quiz, depth: { examples, real, inside, lab }, complete, started, share, ticks, done, total: steps.length }
}
