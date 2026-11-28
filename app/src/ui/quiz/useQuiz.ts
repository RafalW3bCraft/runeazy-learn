import { useEffect } from 'react'
import { create } from 'zustand'
import type { Lesson, Params, QuizQuestion } from '@runeazy/learn-engine/types'
import type { Stat } from '@runeazy/learn-engine/sim/types'
import { getLesson } from '@runeazy/learn-content/lessons'
import { statKey, statNumber } from '@runeazy/learn-engine/lib/metrics'
import { canPick, missedOf, questionLoop, quizOrder, replaySetup, restoreSetup, type Item, type QuestionLoop, type Reading } from '../../lib/quizLoop'
import { play } from '../../lib/sound'
import { useAppStore } from '../../store/useAppStore'

/**
 * The quiz's own view state (FRAME.md 4: view-only state in a store the package owns). The store keeps the attempt
 * (quizAttempt: the question on screen, the tries of the first time round and of the questions that came back, which
 * count); this keeps what the attempt does not: the question that came back (`round`), the learner's own settings while a replay is on the stage,
 * and the moment of the replay with the numbers as they were.
 */
interface QuizView {
  lessonId: string | null
  /** The missed question asked again after the last one, or null in the first time round. */
  round: number | null
  /** The learner's own settings, kept while a replay is on the stage and put back after it. */
  saved: { lessonId: string; params: Params; failed: string[] } | null
  /** When the replay was set up (the live system's clock) and its numbers just before. */
  moved: { lessonId: string; question: number; t: number; was: Reading[] } | null
  /** A replay that fails a part is warming the system up first: the failure lands at `until` (the live clock). */
  warming?: { lessonId: string; question: number; until: number } | null
}

const FRESH = { round: null, saved: null, moved: null, warming: null }
export const useQuizView = create<QuizView>(() => ({ lessonId: null, ...FRESH }))

const store = useAppStore.getState
const view = useQuizView.getState

/** The live numbers now, as readings. */
export const readingsOf = (stats: readonly Stat[]): Reading[] =>
  stats.flatMap((s) => {
    const n = statNumber(s)
    return n === undefined ? [] : [{ key: statKey(s), label: s.label, n, shown: String(s.value) }]
  })

/** The quiz as it stands: the question on screen, its loop, and its place in the order. Undefined item: the quiz is done. */
export interface QuizNow {
  lesson: Lesson
  quiz: QuizQuestion[]
  at: number
  tries: Record<number, number[]>
  retry: Record<number, number[]>
  item?: Item
  q?: QuizQuestion
  loop?: QuestionLoop
  order: Item[]
  pos: number
}

function quizNow(lesson: Lesson, attempt: { at: number; tries: Record<number, number[]> }, round: number | null, retry: Record<number, number[]>): QuizNow {
  const quiz = lesson.quiz
  const order = quizOrder(quiz, attempt.tries)
  const item: Item | undefined = round !== null ? { question: round, again: true } : attempt.at < quiz.length ? { question: attempt.at, again: false } : undefined
  const pos = item ? order.findIndex((o) => o.question === item.question && o.again === item.again) : order.length
  const q = item ? quiz[item.question] : undefined
  const loop = q && item ? questionLoop(q, item.again ? retry[item.question] : attempt.tries[item.question]) : undefined
  return { lesson, quiz, at: attempt.at, tries: attempt.tries, retry, item, q, loop, order, pos }
}

/** The quiz of the open topic now, for the views. */
export function useQuizNow(): QuizNow | undefined {
  const lessonId = useAppStore((s) => s.lessonId)
  const attempt = useAppStore((s) => s.quizAttempt)
  const mine = useQuizView((v) => v.lessonId === lessonId)
  const round = useQuizView((v) => (mine ? v.round : null))
  const lesson = getLesson(lessonId)
  if (!lesson || !lesson.quiz.length) return undefined
  return quizNow(lesson, attempt, round, attempt.retry ?? {})
}

/** The same, read once (for a click). */
function readNow(): QuizNow | undefined {
  const s = store()
  const lesson = getLesson(s.lessonId)
  if (!lesson || !lesson.quiz.length) return undefined
  const v = view()
  const mine = v.lessonId === s.lessonId
  return quizNow(lesson, s.quizAttempt, mine ? v.round : null, s.quizAttempt.retry ?? {})
}

/** Pick option `j` of the question on screen: a first answer, or the answer after Think again. */
export function pick(j: number) {
  const now = readNow()
  if (!now?.item || !now.q || !now.loop || !canPick(now.loop, j)) return
  play(j === now.q.answer ? 'right' : 'wrong')
  const { question, again } = now.item
  if (again) store().quizRetry(question, j)
  else store().quizPick(j)
}

/** Move the store's question to `target`: back in one step, forward one settled question at a time. */
function walkTo(target: number) {
  let at = store().quizAttempt.at
  if (target < at) return store().quizGo(target)
  while (at < target) {
    store().quizGo(at + 1)
    const now = store().quizAttempt.at
    if (now === at) return
    at = now
  }
}

/** Next from a settled question: the next question, then the missed ones again, then the end of the quiz. */
export function goNext() {
  const now = readNow()
  if (!now?.item || !now.q || !now.loop?.settled) return
  const n = now.quiz.length
  const { question, again } = now.item
  // Shown after two wrong answers: the store needs the right answer among the tries to go on. It does not count.
  if (!again && now.loop.reveal) store().quizPick(now.q.answer)
  if (!again && question + 1 < n) return walkTo(question + 1)
  const tries = store().quizAttempt.tries
  const retry = store().quizAttempt.retry ?? {}
  const waiting = missedOf(now.quiz, tries).filter((i) => !(again && i === question) && !questionLoop(now.quiz[i], retry[i]).settled)
  const next = again ? waiting.find((i) => i > question) ?? waiting[0] : waiting[0]
  if (!again) walkTo(n)
  if (next !== undefined) {
    useQuizView.setState({ round: next })
    walkTo(next)
  } else {
    useQuizView.setState({ round: null })
    walkTo(n)
  }
}

/** Whether Back stays in the quiz (the question before, in the first time round) or leaves it. */
export function backInQuiz(now: QuizNow): boolean {
  return !now.item ? now.quiz.length > 0 : !now.item.again && now.item.question > 0
}

/** Back inside the quiz: the question before, or from the end the last question. */
export function goBack() {
  const now = readNow()
  if (!now) return
  if (!now.item) return walkTo(now.quiz.length - 1)
  if (!now.item.again && now.item.question > 0) walkTo(now.item.question - 1)
}

/** A new attempt: the store's, and nothing kept here. */
export function takeAgain() {
  restore()
  useQuizView.setState({ ...FRESH })
  store().quizAgain()
}

// ───────────────────────────────────────────────────────────── the replay ──

/** Set the question's replay up on the stage, in one write, keeping the learner's own settings to put back. */
export function applyReplay(lesson: Lesson, question: number) {
  const replay = lesson.quiz[question]?.replay
  // A replay still warming up for another question must never land on this one.
  stopWarm()
  if (view().warming) useQuizView.setState({ warming: null })
  if (!replay) return
  const s = store()
  const v = view()
  if (!v.saved || v.saved.lessonId !== lesson.meta.id) useQuizView.setState({ saved: { lessonId: lesson.meta.id, params: s.params, failed: s.failedNodes } })
  if (replay.cold) {
    // From empty: every number starts at 0 after the Reset, and the evidence reads from there.
    const zero = readingsOf(s.stats).map((r) => ({ ...r, n: 0, shown: r.shown.replace(/-?[\d.,]+/, '0') }))
    s.resetSim()
    const fresh = store()
    useQuizView.setState({ moved: { lessonId: lesson.meta.id, question, t: fresh.simTime, was: zero } })
    fresh.applySetup(replaySetup(lesson, replay))
    return
  }
  const steps = replaySetup(lesson, replay)
  const fail = steps.filter((x) => 'fail' in x)
  if (fail.length && s.simTime < WARM) {
    // A cold system: run the replay's set-up without the failure until it is steady, then fail the part, so the
    // evidence compares the failure with a settled baseline ("rose from 2.1 to 10.0"), not the warm-up from 0.
    s.applySetup(steps.filter((x) => !('fail' in x)))
    const id = lesson.meta.id
    useQuizView.setState({ warming: { lessonId: id, question, until: WARM } })
    const off = useAppStore.subscribe((now) => {
      // Only for the question it was set up for, on the topic it was set up on, while the replay is still on.
      if (now.lessonId !== id || !view().saved || readNow()?.item?.question !== question) return stopWarm()
      if (now.simTime < WARM) return
      stopWarm()
      useQuizView.setState({ moved: { lessonId: id, question, t: now.simTime, was: readingsOf(now.stats) } })
      now.applySetup(fail)
    })
    stopWarm = () => {
      off()
      stopWarm = () => {}
      if (view().warming) useQuizView.setState({ warming: null })
    }
    return
  }
  useQuizView.setState({ moved: { lessonId: lesson.meta.id, question, t: s.simTime, was: readingsOf(s.stats) } })
  s.applySetup(steps)
}

/** Seconds of the live system's own time a replay that fails a part runs first, so its numbers are steady. */
export const WARM = 12
let stopWarm: () => void = () => {}

/** Put the learner's own settings back, in one write, if a replay changed them. */
export function restore() {
  stopWarm()
  if (view().warming) useQuizView.setState({ warming: null })
  const v = view()
  if (!v.saved) return
  const lesson = getLesson(v.saved.lessonId)
  if (lesson && store().lessonId === v.saved.lessonId) {
    store().applySetup(restoreSetup(lesson, v.saved), false)
  }
  useQuizView.setState({ saved: null, moved: null })
}

/**
 * Reset the quiz view for a new attempt and put the learner's settings back when they change questions.
 * Starting a replay always takes an explicit action.
 */
export function useQuizStage(now: QuizNow | undefined) {
  const lessonId = now?.lesson.meta.id ?? null
  const fresh = now ? now.at === 0 && Object.keys(now.tries).length === 0 : false
  useEffect(() => {
    const v = view()
    if (v.lessonId !== lessonId) useQuizView.setState({ lessonId, ...FRESH })
    else if (fresh && v.round !== null) useQuizView.setState({ round: null })
  }, [lessonId, fresh])
  const question = now?.item?.question
  const retry = now?.item?.again
  useEffect(() => () => restore(), [lessonId, question, retry])
}
