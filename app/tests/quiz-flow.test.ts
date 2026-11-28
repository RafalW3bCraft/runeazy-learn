import { beforeEach, describe, expect, it } from 'vitest'
import { getLesson } from '@runeazy/learn-content/lessons'
import { questionLoop, quizCounts } from '../src/lib/quizLoop'
import { applyReplay, goNext, pick, restore, takeAgain, useQuizView, WARM } from '../src/ui/quiz/useQuiz'
import { reset, store, writes } from './support/app'

/*
 * The quiz as a learner goes through it, on the real store: one Think again and then the reveal, the missed
 * question back after the last, only first answers counting, and the replay set up in one write and taken away.
 */
const app = () => store.getState()
const caching = getLesson('caching')!
const view = () => useQuizView.getState()

beforeEach(() => {
  reset()
  useQuizView.setState({ lessonId: 'caching', round: null, saved: null, moved: null })
  app().navigate({ lessonId: 'caching', path: 'quiz' })
})

describe('going through the Caching quiz', () => {
  it('allows one Think again only, then shows the right answer and goes on', () => {
    pick(1) // question 1, right
    goNext()
    expect(app().quizAttempt.at).toBe(1)
    pick(2) // first answer, wrong
    pick(2) // the same again: nothing
    expect(app().quizAttempt.tries[1]).toEqual([2])
    pick(1) // after Think again, wrong
    pick(0) // a third answer: nothing
    expect(app().quizAttempt.tries[1]).toEqual([2, 1])
    expect(questionLoop(caching.quiz[1], app().quizAttempt.tries[1]).phase).toBe('revealed')
    goNext()
    expect(app().quizAttempt.at).toBe(2)
  })

  it('brings a missed question back after the last; only first answers count', () => {
    pick(1)
    goNext()
    pick(2)
    pick(3) // right after Think again: settled, but missed
    goNext()
    pick(0)
    goNext()
    pick(2)
    goNext() // past the last: the attempt is scored, and question 2 comes back
    expect(app().quizAttempt.scored).toBe(true)
    expect(app().progress.caching?.quiz?.last).toEqual([true, false, true, true])
    expect(view().round).toBe(1)
    expect(app().quizAttempt.at).toBe(1)
    expect(quizCounts(caching.quiz, app().quizAttempt.tries, app().quizAttempt.retry ?? {})).toBe(false)
    pick(3) // right first time when it came back
    expect(app().quizAttempt.retry?.[1]).toEqual([3])
    // The come-back answer is in the store, so the pass is too: one rule, quizCounts.
    expect(app().progress.caching?.quiz?.passed).toBe(true)
    expect(quizCounts(caching.quiz, app().quizAttempt.tries, app().quizAttempt.retry ?? {})).toBe(true)
    goNext()
    expect(view().round).toBe(null)
    expect(app().quizAttempt.at).toBe(4)
  })

  it('a new attempt starts clean', () => {
    pick(2)
    pick(1)
    takeAgain()
    expect(app().quizAttempt).toEqual({ at: 0, tries: {} })
    expect(view()).toMatchObject({ round: null })
  })
})

describe('the replay on the stage', () => {
  it('is set up in one write and puts the learner\'s own settings back when it ends', () => {
    // A system that has run long enough to be steady: the failure is part of the same write.
    store.setState({ simTime: 30 })
    app().setParam('rps', 3)
    app().setParam('cacheSize', 25)
    const own = { ...app().params }
    expect(writes(() => applyReplay(caching, 1))).toBe(1)
    expect(app().params.rps).toBe(10)
    expect(app().failedNodes).toEqual(['cache'])
    // Another question's replay keeps the settings saved before the first.
    applyReplay(caching, 2)
    expect(writes(() => restore())).toBe(1)
    expect(app().params).toEqual(own)
    expect(app().failedNodes).toEqual([])
    expect(view().saved).toBe(null)
  })

  it('on a cold system, runs the set-up until it is steady, then fails the part and keeps the numbers of that moment', () => {
    pick(1)
    goNext() // question 2 on screen
    store.setState({ simTime: 0 })
    applyReplay(caching, 1)
    expect(view().warming).toMatchObject({ question: 1, until: WARM })
    // Rush hour first, nothing failed yet, no "was" taken from the warm-up.
    expect(app().params.rps).toBe(10)
    expect(app().failedNodes).toEqual([])
    expect(view().moved).toBe(null)
    store.setState({ simTime: WARM - 1 })
    expect(app().failedNodes).toEqual([])
    store.setState({ simTime: WARM + 0.5 })
    expect(app().failedNodes).toEqual(['cache'])
    expect(view().moved).toMatchObject({ question: 1, t: WARM + 0.5 })
    restore()
  })

  it('drops a warm-up when the learner moves to another question before it lands', () => {
    pick(1)
    goNext() // question 2 on screen
    store.setState({ simTime: 0 })
    applyReplay(caching, 1)
    expect(view().warming).toMatchObject({ question: 1 })
    // Back to question 1, whose replay starts from empty: the warm-up of question 2 must not fail the cache later.
    app().quizGo(0)
    applyReplay(caching, 0)
    expect(view().warming).toBe(null)
    store.setState({ simTime: WARM + 5 })
    expect(app().failedNodes).toEqual([])
    expect(view().moved?.question).toBe(0)
    restore()
  })

  it('a question with no replay leaves the stage alone', () => {
    const before = { params: app().params, failed: app().failedNodes }
    applyReplay(getLesson('dns')!, 0)
    expect({ params: app().params, failed: app().failedNodes }).toEqual(before)
  })
})
