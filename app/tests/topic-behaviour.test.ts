import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { lessons } from '@runeazy/learn-content/lessons'
import { diveInside } from '../src/lib/dive'
import { dayKey } from '../src/lib/game'
import { ideasOf } from '@runeazy/learn-content/lessons/ideas'
import { tryList } from '../src/lib/markdown'
import { LOOK_EVERY, runTopic } from '../src/lib/topic'
import { experimentWait } from '../src/lib/progress'
import { setupMatches } from '@runeazy/learn-engine/lib/tries'
import { atEnd } from '@runeazy/learn-engine/lib/walkthrough'
import { experimentNow, insideNow, moveAfter, walkNow, walkthroughNow } from '../src/store/useAppStore'
import { address, reset, store, writes } from './support/app'

/**
 * These tests check lesson progress, manual navigation, and experiment readings through the store.
 */
const app = () => store.getState()
const caching = lessons.find((l) => l.meta.id === 'caching')!
const ideas = ideasOf(caching)

let stops: (() => void)[] = []
beforeEach(() => {
  reset()
  vi.useFakeTimers()
})
afterEach(() => {
  stops.forEach((stop) => stop())
  stops = []
  vi.useRealTimers()
  vi.unstubAllGlobals()
})
const running = () => stops.push(runTopic())

/** Everything of what the stage plays now, sent and done, by hand: one press of Step after another. */
function stepToEnd() {
  for (let i = 0; i < 400; i++) {
    const w = walkthroughNow(app())!
    if (atEnd(w, walkNow(app()))) return
    if (walkNow(app()).moving) app().walkArrived()
    else app().walkNext()
  }
  throw new Error('never reached the end')
}

describe('what has been seen is noted by the store, in the same write as the move', () => {
  it('an idea, an example and the real system played to their end, a look inside at its last step', () => {
    app().navigate({ lessonId: 'caching', path: 'learn' })
    app().ideaGoto(ideas.length - 1)
    // Opened is not seen: its scene has to play to its end.
    expect(app().progress.caching?.ideas ?? []).toEqual([])
    stepToEnd()
    expect(app().progress.caching.ideas).toEqual([ideas.at(-1)!.id])

    app().goPath('watch')
    app().walkNext()
    stepToEnd()
    expect(app().progress.caching.examples).toEqual([caching.walkthroughs[0].id])

    app().goPath('real')
    app().walkNext()
    expect(app().progress.caching.real).toBe(false)
    stepToEnd()
    expect(app().progress.caching.real).toBe(true)

    app().goPath('inside')
    const last = caching.inside![0].steps.length - 1
    expect(writes(() => app().insideGoto(last))).toBe(1)
    expect(app().progress.caching.views).toEqual([caching.inside![0].id])
  })

  it('counts the points and announces them in that same write', () => {
    app().navigate({ lessonId: 'caching', path: 'real' })
    app().walkNext()
    const changes: { progress: boolean; toasts: boolean }[] = []
    const stop = store.subscribe((s, before) => void changes.push({ progress: s.progress !== before.progress, toasts: s.toasts !== before.toasts }))
    stepToEnd()
    stop()
    // One write notes the real system walked, and announces its points and the badge for the first thing done.
    expect(changes.filter((c) => c.progress || c.toasts)).toEqual([{ progress: true, toasts: true }])
    expect(app().toasts.map((t) => t.title)).toEqual(['+10 points', 'First steps'])
    expect(app().game.days[dayKey(new Date())]).toBe(10)
    // Nothing new, nothing more.
    app().walkBack()
    stepToEnd()
    expect(app().toasts.length).toBe(2)
  })

  it('nothing is noted for a place that is not on screen', () => {
    app().navigate({ lessonId: 'caching', path: 'inside' })
    app().navigate({})
    app().insideGoto(caching.inside![0].steps.length - 1)
    expect(app().progress.caching?.views ?? []).toEqual([])
  })
})

describe('lesson steps advance only after a learner action', () => {
  it('keeps each activity at its current step while time passes', () => {
    for (const path of ['learn', 'watch', 'real', 'inside'] as const) {
      app().navigate({ lessonId: 'caching', path })
      running()
      const before = { walk: walkNow(app()), inside: insideNow(app()) }
      vi.advanceTimersByTime(120_000)
      expect(walkNow(app())).toEqual(before.walk)
      expect(insideNow(app())).toEqual(before.inside)
    }
  })

  it('sends one message at a time and stays on the idea after its final message arrives', () => {
    app().navigate({ lessonId: 'caching', path: 'learn' })
    running()
    const first = walkNow(app())
    app().walkNext()
    if (walkNow(app()).moving) {
      app().walkArrived()
      expect(walkNow(app()).sent).toBe(first.sent + 1)
    }
    const position = walkNow(app())
    vi.advanceTimersByTime(120_000)
    expect(walkNow(app())).toEqual(position)
    stepToEnd()
    vi.advanceTimersByTime(120_000)
    expect(walkNow(app()).example).toBe(first.example)
    expect(atEnd(walkthroughNow(app())!, walkNow(app()))).toBe(true)
  })
})

describe('an explicitly started experiment collects readings while it runs', () => {
  const guess = caching.guesses![0]!

  it('once the guess is made or skipped, after the live system has been in the state it asks for for its own wait', () => {
    app().navigate({ lessonId: 'caching', path: 'try' })
    expect(experimentNow(app())).toBe(0)
    // experiments.json gives the first one 12 seconds for its effect to show; one with no wait gets 4.
    const wait = experimentWait(caching, 0)
    expect(wait).toBe(caching.experiments![0].wait)
    expect(experimentWait(caching, 3)).toBe(4)
    // The defaults are the first thing's state, but the guess comes first.
    for (let i = 0; i < 80; i++) app().watchExperiment(LOOK_EVERY)
    expect(app().progress.caching?.experiments ?? []).toEqual([])
    app().skipGuess(0)
    // Skipped, but not yet done: the task is a move ("Press Reset"), and the cold start does not count as doing it.
    for (let i = 0; i < 80; i++) app().watchExperiment(LOOK_EVERY)
    expect(app().experiment.held).toBe(0)
    app().resetSim()
    for (let i = 1; i < wait / LOOK_EVERY; i++) app().watchExperiment(LOOK_EVERY)
    expect(app().experiment.held).toBe(wait - LOOK_EVERY)
    expect(app().progress.caching?.experiments ?? []).toEqual([])
    app().watchExperiment(LOOK_EVERY)
    expect(app().progress.caching.experiments).toEqual([0])
    // Skipped: no prediction to keep.
    expect(app().progress.caching.predictions).toEqual({})
    expect(app().cheer?.text).toBe(`1 of ${tryList(caching.content).length} done`)
    expect(experimentNow(app())).toBe(1)
    expect(app().experiment).toMatchObject({ picked: null, held: 0 })
  })

  /** Wall time passing while Play is on screen, the live system's clock running `rate` seconds per second. */
  function runFor(seconds: number, rate: number) {
    for (let t = 0; t < seconds; t += LOOK_EVERY) {
      store.setState({ simTime: app().simTime + LOOK_EVERY * rate })
      vi.advanceTimersByTime(LOOK_EVERY * 1000)
    }
  }

  it("counts the live system's own clock: at half speed the wait takes twice as long, at double speed half", () => {
    const wait = experimentWait(caching, 0)
    for (const rate of [0.5, 2]) {
      reset()
      running()
      app().navigate({ lessonId: 'caching', path: 'try' })
      app().skipGuess(0)
      app().resetSim()
      runFor(wait / rate - LOOK_EVERY, rate)
      expect(app().progress.caching?.experiments ?? [], `rate ${rate}`).toEqual([])
      runFor(LOOK_EVERY, rate)
      expect(app().progress.caching.experiments, `rate ${rate}`).toEqual([0])
      stops.forEach((stop) => stop())
      stops = []
    }
  })

  it('not while the live system does not run: a hidden tab, stopped frames or a stuck worker', () => {
    running()
    app().navigate({ lessonId: 'caching', path: 'try' })
    app().skipGuess(0)
    app().resetSim()
    // A minute on the wall, and the clock never moved.
    runFor(60, 0)
    expect(app().experiment.held).toBe(0)
    expect(app().progress.caching?.experiments ?? []).toEqual([])
    // A restart sets the clock back to 0: nothing is credited for it.
    runFor(2, 1)
    store.setState({ simTime: 0 })
    vi.advanceTimersByTime(LOOK_EVERY * 1000)
    expect(app().experiment.held).toBe(2)
  })

  it('only while it runs, and only in Play', () => {
    app().navigate({ lessonId: 'caching', path: 'try' })
    app().skipGuess(0)
    app().setPlaying(false)
    for (let i = 0; i < 80; i++) app().watchExperiment(LOOK_EVERY)
    expect(app().experiment.held).toBe(0)
    app().setPlaying(true)
    app().goPath('quiz')
    for (let i = 0; i < 80; i++) app().watchExperiment(LOOK_EVERY)
    expect(app().progress.caching?.experiments ?? []).toEqual([])
  })

  it('not in the code lab, where the list is not on screen', () => {
    app().navigate({ lessonId: 'caching', path: 'try' })
    app().skipGuess(0)
    // (No topic with things to try has a code lab yet, so the step is set as Play's switch would set it.)
    store.setState({ step: 'build', tryStep: 'build' })
    for (let i = 0; i < 400; i++) app().watchExperiment(LOOK_EVERY)
    expect(app().progress.caching?.experiments ?? []).toEqual([])
  })

  it('is done only by doing it: clicking one makes it the goal, and ticks nothing', () => {
    app().navigate({ lessonId: 'caching', path: 'try' })
    app().pickExperiment(2)
    expect(experimentNow(app())).toBe(2)
    expect(app().progress.caching?.experiments ?? []).toEqual([])
    app().pickExperiment(99)
    expect(experimentNow(app())).toBe(2)
  })

  it('"Set it up for me" makes one the goal and puts the live system in its state, in one write', () => {
    app().navigate({ lessonId: 'caching', path: 'try' })
    expect(writes(() => app().setUpExperiment(3))).toBe(1)
    expect(experimentNow(app())).toBe(3)
    expect(setupMatches(caching.tries![3]!, app().params, app().failedNodes)).toBe(true)
  })

  it('starts a reset experiment from fresh readings in a single explicit action', () => {
    app().navigate({ lessonId: 'caching', path: 'try' })
    app().setGuess('caching', 0, guess.answer)
    store.setState({ simTime: 20 })
    const epoch = app().simEpoch
    expect(writes(() => app().setUpExperiment(0))).toBe(1)
    expect(app()).toMatchObject({ simTime: 0, simEpoch: epoch + 1, playing: true })
    expect(app().events.at(-1)).toMatchObject({ t: 0, kind: 'reset' })
  })

  it('in the running app: after its wait, with the prediction kept and scored, and afresh after leaving Play', () => {
    app().navigate({ lessonId: 'caching', path: 'try' })
    running()
    const wait = experimentWait(caching, 0)
    app().setGuess('caching', 0, guess.answer)
    app().resetSim()
    runFor(wait / 2, 1)
    // Away and back: the watching starts again.
    app().goPath('quiz')
    runFor(wait * 2, 1)
    app().goPath('try')
    app().setPlaying(true)
    runFor(wait - 0.5, 1)
    expect(app().progress.caching?.experiments ?? []).toEqual([])
    runFor(1, 1)
    expect(app().progress.caching.experiments).toEqual([0])
    expect(app().progress.caching.predictions).toEqual({ 0: guess.answer })
    expect(app().streak).toBe(1)
  })

  it('what was picked and skipped is kept in the topic, whichever screen is drawn, and dropped with the topic', () => {
    app().navigate({ lessonId: 'caching', path: 'try' })
    app().skipGuess(1)
    app().setUpExperiment(2)
    app().goPath('learn')
    app().goPath('try')
    expect(app().experiment).toMatchObject({ picked: 2, skipped: [1] })
    app().navigate({ lessonId: 'dns', path: 'try' })
    expect(app().experiment).toMatchObject({ picked: null, skipped: [] })
  })
})

describe('the quiz keeps its attempt in the store', () => {
  const quiz = caching.quiz
  const wrong = (i: number) => (quiz[i].answer + 1) % quiz[i].options.length

  it('goes on only once a question is answered right, and is found where it was left', () => {
    app().navigate({ lessonId: 'caching', path: 'quiz' })
    app().quizPick(wrong(0))
    app().quizGo(1)
    expect(app().quizAttempt.at).toBe(0)
    app().quizPick(quiz[0].answer)
    app().quizGo(1)
    expect(app().quizAttempt).toEqual({ at: 1, tries: { 0: [wrong(0), quiz[0].answer] } })
    // A settled question stays as it was answered.
    app().quizGo(0)
    app().quizPick(wrong(0))
    expect(app().quizAttempt.tries[0]).toEqual([wrong(0), quiz[0].answer])
    app().quizGo(1)
    for (const step of ['try', 'learn', 'inside'] as const) {
      app().goPath(step)
      app().goPath('quiz')
      expect(app().quizAttempt.at, `back from ${step}`).toBe(1)
    }
  })

  it('finishing the last question notes the quiz, in that write; again starts clean; another topic starts its own', () => {
    app().navigate({ lessonId: 'caching', path: 'quiz' })
    quiz.forEach((q, i) => {
      app().quizPick(q.answer)
      if (i < quiz.length - 1) app().quizGo(i + 1)
    })
    expect(app().progress.caching?.quiz ?? null).toBeNull()
    expect(writes(() => app().quizGo(quiz.length))).toBe(1)
    expect(app().progress.caching.quiz).toEqual({ attempts: 1, best: quiz.length, passed: true, last: quiz.map(() => true) })
    expect(app().quizAttempt.at).toBe(quiz.length)
    app().quizAgain()
    expect(app().quizAttempt).toEqual({ at: 0, tries: {} })
    app().quizPick(quiz[0].answer)
    app().navigate({ lessonId: 'dns', path: 'quiz' })
    expect(app().quizAttempt).toEqual({ at: 0, tries: {} })
  })

  it('an attempt is scored once: back from the result to review, and forward again, counts nothing more', () => {
    app().navigate({ lessonId: 'caching', path: 'quiz' })
    quiz.forEach((q, i) => {
      app().quizPick(i === 0 ? wrong(0) : q.answer)
      app().quizPick(q.answer)
      app().quizGo(i + 1)
    })
    const scored = app().progress.caching.quiz
    expect(scored).toMatchObject({ attempts: 1, best: quiz.length - 1 })
    app().quizGo(quiz.length - 1)
    app().quizGo(quiz.length - 2)
    app().quizGo(quiz.length - 1)
    app().quizGo(quiz.length)
    expect(app().quizAttempt.at).toBe(quiz.length)
    expect(app().progress.caching.quiz).toBe(scored)
    // A new attempt is scored again.
    app().quizAgain()
    quiz.forEach((q, i) => {
      app().quizPick(q.answer)
      app().quizGo(i + 1)
    })
    expect(app().progress.caching.quiz).toMatchObject({ attempts: 2, best: quiz.length })
  })
})

describe('a move that waits for the camera is dropped by the next move', () => {
  it('a waiting move does not happen once the learner has gone somewhere else, and what it began is undone', () => {
    const move = vi.fn()
    const undo = vi.fn()
    moveAfter(460, move, undo)
    app().navigate({ lessonId: 'caching', path: 'quiz' })
    vi.advanceTimersByTime(1000)
    expect(move).not.toHaveBeenCalled()
    expect(undo).toHaveBeenCalledTimes(1)
    moveAfter(460, move, undo)
    vi.advanceTimersByTime(460)
    expect(move).toHaveBeenCalledTimes(1)
    expect(undo).toHaveBeenCalledTimes(1)
  })

  it('"look inside" on a part, then another step before the camera has closed in: the other step stays', () => {
    const classes = new Set<string>()
    const scene = { classList: { add: (c: string) => classes.add(c), remove: (c: string) => classes.delete(c) } }
    vi.stubGlobal('document', { querySelector: () => scene })
    app().navigate({ lessonId: 'caching', path: 'try' })
    diveInside(caching.inside![1].part)
    expect(classes.has('is-diving')).toBe(true)
    app().goPath('quiz')
    vi.advanceTimersByTime(2000)
    expect(address()).toBe('/learn/topic/caching/quiz')
    expect(classes.has('is-diving')).toBe(false)
    // Left alone, the dive goes on into the part.
    app().goPath('try')
    diveInside(caching.inside![1].part)
    vi.advanceTimersByTime(460)
    expect(address()).toMatch(/^\/learn\/topic\/caching\/inside\//)
  })
})

describe('the screens only show what is there and call actions', () => {
  const sources = import.meta.glob<string>('../src/ui/**/*.tsx', { query: '?raw', import: 'default', eager: true })
  // The redesign's views in place of the old panels (LearnPanel, WalkPanel, InsidePanel, Quiz, WalkControls, Caption).
  const VIEWS = ['understand/IdeaPanel', 'understand/ExampleStep', 'frame/ActivityIndex', 'deeper/RealSystemPanel', 'quiz/QuizLoop', 'Challenges', 'frame/Caption']
  it.each(VIEWS)('%s has no timer, no key listener and does not mark progress', (name) => {
    const source = sources[`../src/ui/${name}.tsx`]
    expect(source, name).toBeDefined()
    for (const pattern of ['setTimeout(', 'setInterval(', "'keydown'", 'markSeen(', 'markQuiz(', 'completeTry(', 'setupMatches(']) {
      expect(source.includes(pattern), `${name} uses ${pattern}`).toBe(false)
    }
  })
})
