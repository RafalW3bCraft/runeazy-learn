import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Lesson } from '@runeazy/learn-engine/types'
import { lessons } from '@runeazy/learn-content/lessons'
import { getLab, LABS_SHOWN } from '@runeazy/learn-content/lessons/labs'
import { NEW_GAME, badgesOf, streakOf, type GameFacts, type GameState } from '../src/lib/game'
import { player, pointsNow } from '../src/lib/gameFacts'
import { PARTS } from '../src/lib/course'
import { ideasOf } from '@runeazy/learn-content/lessons/ideas'
import { tryList } from '../src/lib/markdown'
import { setupMatches } from '@runeazy/learn-engine/lib/tries'
import { PROGRESS, emptyProgress, experimentWait, fromV2, lessonStatus, loadProgress, passMark, saveProgress, type LessonProgress } from '../src/lib/progress'
import { honestLine, quizResult, quizCounts } from '../src/lib/quizLoop'
import { reset, seeded, storage, store } from './support/app'

/**
 * Progress is kept item by item, and a topic is complete when its core is done: every idea seen, its practice done
 * and its quiz passed with three quarters right at the first try. What visitors saved the old way is read the new way
 * without taking anything away.
 */
const app = () => store.getState()
const topic = (id: string) => lessons.find((l) => l.meta.id === id)!
const caching = topic('caching')
const lb = topic('load-balancer')

beforeEach(reset)
afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('what makes a topic complete', () => {
  const ideas = ideasOf(caching).map((i) => i.id)
  const quiz = { attempts: 1, best: 4, passed: true, last: [true, true, true, true] }

  it('every idea seen, the practice done and the quiz passed, and nothing else', () => {
    const core: LessonProgress = { ...emptyProgress(), ideas, experiments: [0, 1, 2], quiz }
    expect(lessonStatus(caching, core)).toMatchObject({ complete: true, share: 1 })
    for (const missing of [{ ideas: ideas.slice(1) }, { experiments: [0, 1] }, { quiz: { ...quiz, passed: false, best: 2 } }]) {
      const status = lessonStatus(caching, { ...core, ...missing })
      expect(status.complete, JSON.stringify(missing)).toBe(false)
      expect(status.share).toBeLessThan(1)
    }
    // The depth is not needed: examples, the real system, the looks inside.
    expect(lessonStatus(caching, core).depth).toMatchObject({ examples: { done: 0, total: 5 }, real: { done: 0, total: 1 }, inside: { done: 0, total: 5 } })
  })

  it('the practice is three experiments (more do not count twice), or every challenge in a topic that has them', () => {
    expect(lessonStatus(caching, { ...emptyProgress(), experiments: [4, 2] }).core.practice).toEqual({ done: 2, total: PROGRESS.practice })
    expect(lessonStatus(caching, { ...emptyProgress(), experiments: [0, 1, 2, 3, 4] }).core.practice).toEqual({ done: 3, total: 3 })
    expect(lb.missions.length).toBeGreaterThan(0)
    const missions = lb.missions.map((m) => m.id)
    expect(lessonStatus(lb, { ...emptyProgress(), missions: missions.slice(1) }).core.practice).toEqual({ done: missions.length - 1, total: missions.length })
    // The code lab is depth: the topic is complete without it. While labs are not shown, it is not counted at all.
    const done: LessonProgress = { ...emptyProgress(), ideas: ideasOf(lb).map((i) => i.id), missions, quiz }
    const total = LABS_SHOWN ? 1 : 0
    expect(lessonStatus(lb, done)).toMatchObject({ complete: true, depth: { lab: { done: 0, total } } })
    expect(lessonStatus(lb, { ...done, lab: true }).depth.lab).toEqual({ done: total, total })
  })

  it('ticks a step when all its items are done, and counts only items the topic has', () => {
    const one = lessonStatus(caching, { ...emptyProgress(), examples: [caching.walkthroughs[0].id] })
    expect(one.ticks.watch).toBe(false)
    expect(one).toMatchObject({ started: true, done: 0, depth: { examples: { done: 1, total: 5 } } })
    const all = lessonStatus(caching, { ...emptyProgress(), examples: caching.walkthroughs.map((w) => w.id) })
    expect(all.ticks.watch).toBe(true)
    expect(all.done).toBe(1)
    expect(lessonStatus(caching, { ...emptyProgress(), ideas: ['an-idea-that-is-gone'], views: ['gone'] })).toMatchObject({ started: false, core: { ideas: { done: 0 } } })
  })

  // The design changed the rule on purpose (DESIGN.md 11): the quiz counts when every question is right.
  it('the quiz passes with every question right at the first try', () => {
    expect([1, 2, 3, 4, 5, 8].map(passMark)).toEqual([1, 2, 3, 4, 5, 8])
    expect(lessonStatus(caching, { ...emptyProgress(), quiz: { attempts: 3, best: 2, passed: false, last: [true, false, true, false] } }).quiz).toEqual({ best: 2, of: 4, passed: false })
    expect(lessonStatus(caching, undefined).quiz).toEqual({ best: null, of: 4, passed: false })
  })
})

describe('the quiz, attempt by attempt', () => {
  const quiz = caching.quiz
  const wrong = (i: number) => (quiz[i].answer + 1) % quiz[i].options.length
  /** One attempt: `first[i]` says whether question i is answered right at the first pick. */
  function attempt(first: boolean[]) {
    app().quizAgain()
    quiz.forEach((q, i) => {
      if (!first[i]) app().quizPick(wrong(i))
      app().quizPick(q.answer)
      app().quizGo(i + 1)
    })
    expect(app().quizAttempt.at).toBe(quiz.length)
  }
  it('0 of 4 at the first try is not a pass, and the topic is not complete', () => {
    app().navigate({ lessonId: 'caching', path: 'quiz' })
    attempt([false, false, false, false])
    expect(app().progress.caching.quiz).toEqual({ attempts: 1, best: 0, passed: false, last: [false, false, false, false] })
    expect(lessonStatus(caching, app().progress.caching).complete).toBe(false)
  })

  it('a retry after a miss does not count; the best attempt and the last misses are kept', () => {
    app().navigate({ lessonId: 'caching', path: 'quiz' })
    app().quizPick(wrong(0))
    expect(app().quizAttempt.tries[0]).toEqual([wrong(0)])
    attempt([true, true, false, false])
    expect(app().progress.caching.quiz).toMatchObject({ attempts: 1, best: 2, passed: false })
    attempt([true, false, true, true])
    // Three of four is not a pass any more (DESIGN.md 11): every question has to be right.
    expect(app().progress.caching.quiz).toEqual({ attempts: 2, best: 3, passed: false, last: [true, false, true, true] })
    // The missed one comes back and is right at its first try then: now it counts, and the quiz is passed.
    app().quizGo(1)
    app().quizRetry(1, quiz[1].answer)
    expect(app().progress.caching.quiz).toMatchObject({ attempts: 2, best: 3, passed: true })
    expect(lessonStatus(caching, app().progress.caching).complete).toBe(false)
    // A worse attempt later keeps the pass and the best, and remembers what was missed this time.
    attempt([false, false, true, false])
    expect(app().progress.caching.quiz).toEqual({ attempts: 3, best: 3, passed: true, last: [false, false, true, false] })
  })

  it('the store and the honest line use one rule: they agree on every way through the quiz', () => {
    // Every pattern of first answers (right or wrong) and, for each miss, a come-back answer right or wrong.
    for (let mask = 0; mask < 1 << quiz.length; mask++)
      for (let back = 0; back < 1 << quiz.length; back++) {
        reset()
        app().navigate({ lessonId: 'caching', path: 'quiz' })
        quiz.forEach((q, i) => {
          if (!(mask & (1 << i))) app().quizPick(wrong(i))
          app().quizPick(q.answer)
          app().quizGo(i + 1)
        })
        quiz.forEach((q, i) => {
          if (mask & (1 << i)) return
          app().quizRetry(i, back & (1 << i) ? q.answer : wrong(i))
        })
        const { tries, retry = {} } = app().quizAttempt
        const said = honestLine(quiz, tries, retry)
        const passed = Boolean(app().progress.caching?.quiz?.passed)
        expect(passed).toBe(quizCounts(quiz, tries, retry))
        expect(said.rest.includes('The quiz counts.')).toBe(passed)
        expect(quizResult(quiz, tries, retry, false).passed).toBe(passed)
      }
  })

  it('the result says the score, the pass, an earlier pass and what the topic still needs', () => {
    const tries = { 0: [quiz[0].answer], 1: [wrong(1), quiz[1].answer], 2: [quiz[2].answer], 3: [quiz[3].answer] }
    expect(quizResult(quiz, tries, {}, false, { ideas: 2, practice: 1 })).toEqual({
      heading: 'Not passed yet.',
      lines: ['3 of 4 right first time.', 'To pass, all four need a right first answer: the first time, or when a missed one comes back. A new attempt starts clean.', 'For the topic to be complete: pass the quiz, see 2 more ideas and do 1 more experiment.'],
      passed: false,
    })
    expect(quizResult(quiz, tries, {}, true).lines).toContain('The quiz stays passed from an earlier attempt.')
    const back = quizResult(quiz, tries, { 1: [quiz[1].answer] }, false, { ideas: 0, practice: 0 })
    expect(back).toEqual({ heading: 'Quiz passed after review.', lines: ['3 of 4 right first time, 1 more right when it came back.', 'The topic is complete.'], passed: true })
  })

  it('a review from home counts nothing, even when every question comes back right', () => {
    app().reviewQuiz('caching', 0)
    quiz.forEach((q, i) => {
      app().quizPick(wrong(i))
      app().quizPick(q.answer)
      app().quizGo(i + 1)
    })
    quiz.forEach((q, i) => app().quizRetry(i, q.answer))
    expect(app().progress.caching?.quiz ?? null).toBe(null)
  })
})

describe('an experiment is done after its own wait', () => {
  it('in every topic, each thing to try ticks after the wait experiments.json gives it (4 seconds where none), not before', () => {
    expect(PROGRESS.wait).toBe(4)
    let own = 0
    let fallback = 0
    for (const lesson of lessons.filter((l) => l.tries?.length && l.missions.length === 0)) {
      const id = lesson.meta.id
      lesson.tries!.forEach((setup, i) => {
        reset()
        app().navigate({ lessonId: id, path: 'try' })
        app().setUpExperiment(i)
        app().skipGuess(i)
        // (A thing with no set-up, or one that needs a spike of traffic, is not something the store alone can hold.)
        if (!setup || !setupMatches(setup, app().params, app().failedNodes)) return
        const wait = lesson.experiments?.[i]?.wait
        if (wait === undefined) fallback++
        else own++
        app().watchExperiment((wait ?? 4) - 0.01)
        expect(app().progress[id]?.experiments ?? [], `${id} ${i}`).toEqual([])
        app().watchExperiment(0.02)
        expect(app().progress[id]?.experiments, `${id} ${i}`).toEqual([i])
      })
    }
    expect(own).toBeGreaterThan(50)
    expect(fallback + own).toBeGreaterThan(100)
  })

  it('and not a moment before it', () => {
    app().navigate({ lessonId: 'caching', path: 'try' })
    app().skipGuess(0)
    // The task is a move ("Press Reset"): the cold start alone does not count as doing it.
    app().resetSim()
    const wait = experimentWait(caching, 0)
    expect(wait).toBeGreaterThan(PROGRESS.wait)
    for (let t = 0; t < wait - 0.25; t += 0.25) app().watchExperiment(0.25)
    expect(app().progress.caching?.experiments ?? []).toEqual([])
    app().watchExperiment(0.25)
    expect(app().progress.caching.experiments).toEqual([0])
  })
})

// ── what visitors saved before (v2), read the new way ──────────────────────────────────────────────────────

/** A topic as saved until November 2026. */
interface V2 {
  missions: string[]
  lab: boolean
  quiz: boolean
  learn?: boolean
  watch?: boolean
  real?: boolean
  inside?: boolean
  tried?: number[]
}

/** What the old rules made of it (lib/progress.ts and lib/game.ts before F4, kept here as they were). */
const before = {
  rename(v2: Record<string, V2>) {
    const p = { ...v2 }
    if (p['client-server-dns'] && !p.dns) p.dns = p['client-server-dns']
    delete p['client-server-dns']
    return p
  },
  status(lesson: Lesson, p: V2 | undefined) {
    const hasLab = Boolean(getLab(lesson.meta.id))
    const hasWatch = lesson.walkthroughs.length > 0
    const hasInside = (lesson.inside?.length ?? 0) > 0
    const things = tryList(lesson.content).length
    const tried = lesson.missions.length > 0 ? lesson.missions.every((m) => p?.missions.includes(m.id)) : things > 0 && (p?.tried?.length ?? 0) >= things
    const steps = { learn: Boolean(p?.learn), watch: !hasWatch || Boolean(p?.watch), inside: !hasInside || Boolean(p?.inside), real: Boolean(p?.real), try: tried, quiz: Boolean(p?.quiz) }
    const counted = [steps.learn, hasWatch && steps.watch, hasInside && steps.inside, steps.real, steps.try, steps.quiz]
    return { ...steps, lab: hasLab && Boolean(p?.lab), complete: steps.quiz, done: counted.filter(Boolean).length }
  },
  points(lesson: Lesson, p: V2 | undefined) {
    if (!p) return 0
    const s = before.status(lesson, p)
    const things = lesson.missions.length > 0 ? p.missions.length : Math.min(p.tried?.length ?? 0, tryList(lesson.content).length)
    return (p.watch ? 10 : 0) + (p.learn ? 10 : 0) + (p.inside ? 15 : 0) + things * 10 + (p.quiz ? 30 : 0) + (p.real ? 10 : 0) + (s.lab ? 40 : 0)
  },
  facts(v2: Record<string, V2>, game: GameState, today: Date): GameFacts {
    const status = new Map(lessons.map((l) => [l.meta.id, before.status(l, v2[l.meta.id])]))
    const count = (test: (id: string) => boolean) => lessons.filter((l) => test(l.meta.id)).length
    return {
      started: count((id) => (status.get(id)?.done ?? 0) > 0),
      complete: count((id) => Boolean(status.get(id)?.complete)),
      inside: count((id) => Boolean(v2[id]?.inside)),
      quizzes: count((id) => Boolean(v2[id]?.quiz)),
      triedAll: lessons.filter((l) => (l.missions.length > 0 || tryList(l.content).length > 0) && status.get(l.meta.id)?.try).length,
      real: count((id) => Boolean(v2[id]?.real)),
      parts: PARTS.map((p) => ({ id: p.id, name: p.name, complete: p.items.filter((t) => status.get(t.id)?.complete).length, total: p.items.length })),
      total: lessons.length,
      streak: streakOf(game.days, today),
      points: lessons.reduce((n, l) => n + before.points(l, v2[l.meta.id]), 0) + game.bonus,
    }
  },
}

/** Everything the visitor had under the old rules is still theirs under the new ones. */
function keepsEverything(v2: Record<string, V2>, game: GameState = NEW_GAME) {
  const today = new Date(2026, 10, 16)
  const old = before.rename(v2)
  const now = fromV2(v2)
  for (const lesson of lessons) {
    const id = lesson.meta.id
    const was = before.status(lesson, old[id])
    const is = lessonStatus(lesson, now[id])
    for (const step of ['learn', 'watch', 'real', 'inside', 'try', 'quiz'] as const) if (was[step] && old[id]) expect(is.ticks[step], `${id}: the ${step} step was ticked`).toBe(true)
    if (was.quiz) expect(is.quiz.passed, `${id}: the quiz was passed`).toBe(true)
    if (was.complete) expect(is.complete, `${id}: the topic was complete`).toBe(true)
    if (was.lab) expect(is.depth.lab.done, `${id}: the lab was done`).toBe(1)
    expect(is.done, `${id}: steps ticked`).toBeGreaterThanOrEqual(old[id] ? was.done : 0)
  }
  const points = before.facts(old, game, today).points
  expect(pointsNow(now, game), 'points').toBe(points)
  const had = badgesOf(before.facts(old, game, today), game).filter((b) => b.earned).map((b) => b.id)
  const has = player(now, game, today).badges.filter((b) => b.earned).map((b) => b.id)
  for (const badge of had) expect(has, `the badge ${badge}`).toContain(badge)
}

describe('saved progress from before is read the new way, without taking anything away', () => {
  const realistic: Record<string, V2> = {
    // Went through everything in the first topic.
    'client-server': { missions: [], lab: false, quiz: true, learn: true, watch: true, real: true, inside: true, tried: [0, 1, 2, 3, 4] },
    // Watched and read, tried two things, did not take the quiz.
    caching: { missions: [], lab: false, quiz: false, learn: true, watch: true, tried: [0, 2] },
    // Two challenges and the code lab, the quiz passed, nothing else.
    'load-balancer': { missions: ['black-friday', 'server-crash'], lab: true, quiz: true },
    // From before the topic was split in two.
    'client-server-dns': { missions: [], lab: false, quiz: true, learn: true },
    // Only looked inside.
    cdn: { missions: [], lab: false, quiz: false, inside: true },
    // Took only the quiz.
    'cap-theorem': { missions: [], lab: false, quiz: true },
    // Ticked things to try by hand, all of them.
    sharding: { missions: [], lab: false, quiz: false, tried: [4, 3, 2, 1, 0] },
  }

  it('a visitor who did a little of everything', () => {
    keepsEverything(realistic, { ...NEW_GAME, bonus: 70, days: { '2026-11-15': 40, '2026-11-16': 10 } })
    const now = fromV2(realistic)
    expect(now.dns).toMatchObject({ quiz: { passed: true }, earlier: { learn: true, complete: true } })
    expect(now['client-server-dns']).toBeUndefined()
    expect(now.caching).toMatchObject({ experiments: [0, 2], earlier: { learn: true, watch: true } })
    expect(now['load-balancer']).toMatchObject({ missions: ['black-friday', 'server-crash'], lab: true })
    // What the old rules called complete stays complete; and from now on complete means the core.
    expect(lessonStatus(topic('cap-theorem'), now['cap-theorem']).complete).toBe(true)
    expect(lessonStatus(caching, now.caching).complete).toBe(false)
  })

  it('a challenge done under a name it no longer has is still counted', () => {
    keepsEverything({ 'load-balancer': { missions: ['black-friday', 'an-old-name'], lab: false, quiz: false } })
    expect(lessonStatus(lb, fromV2({ 'load-balancer': { missions: ['black-friday', 'an-old-name'], lab: false, quiz: false } })['load-balancer']).core.practice.done).toBe(2)
    // Every challenge of today, and one more under an old name: the old rules gave points for each, and so do these.
    keepsEverything({ 'load-balancer': { missions: [...lb.missions.map((m) => m.id), 'an-old-name'], lab: false, quiz: false } })
  })

  it('a thousand visitors with whatever they happened to do', () => {
    const r = seeded(2026)
    const ids = [...lessons.map((l) => l.meta.id), 'client-server-dns', 'a-topic-that-was-removed']
    for (let v = 0; v < 1000; v++) {
      const v2: Record<string, V2> = {}
      for (let t = 0; t < 1 + r.below(12); t++) {
        const id = r.pick(ids)
        const lesson = lessons.find((l) => l.meta.id === id)
        const things = lesson ? tryList(lesson.content).length : 5
        const flag = () => r.next() < 0.35
        const tried = Array.from({ length: things }, (_, i) => i).filter(() => r.next() < 0.4)
        v2[id] = {
          missions: lesson && lesson.missions.length ? lesson.missions.map((m) => m.id).filter(() => r.next() < 0.5) : [],
          lab: flag(),
          quiz: flag(),
          ...(flag() ? { learn: true } : {}),
          ...(flag() ? { watch: true } : {}),
          ...(flag() ? { real: true } : {}),
          ...(flag() ? { inside: true } : {}),
          ...(tried.length ? { tried } : {}),
        }
      }
      keepsEverything(v2, { ...NEW_GAME, bonus: r.below(4) * 10 })
    }
  })

  it('is read from the old key when there is no new one, saved under the new key, and the old one is left as it was', () => {
    const kept = storage({ 'learn-runeazy:progress:v2': JSON.stringify(realistic) })
    const read = loadProgress()
    expect(read).toEqual(fromV2(realistic))
    saveProgress({ ...read, caching: { ...read.caching, ideas: ['overview'] } })
    expect(JSON.parse(kept.values['learn-runeazy:progress:v2'])).toEqual(realistic)
    expect(loadProgress().caching).toMatchObject({ ideas: ['overview'], experiments: [0, 2], earlier: { learn: true, watch: true } })
  })

  it('survives what storage may hold: the oldest list of quizzes, broken data, odd values', () => {
    storage({ 'learn-runeazy:completed': JSON.stringify(['dns', 'caching']) })
    const v1 = loadProgress()
    expect(lessonStatus(topic('dns'), v1.dns)).toMatchObject({ complete: true, quiz: { passed: true } })
    // New data that cannot be read: the old data is read instead of nothing.
    storage({ 'learn-runeazy:progress:v3': '{not json', 'learn-runeazy:progress:v2': JSON.stringify(realistic) })
    expect(loadProgress()).toEqual(fromV2(realistic))
    storage({ 'learn-runeazy:progress:v3': JSON.stringify({ caching: { ideas: 'overview', experiments: [1, -1, 'x', 1.5, 2], quiz: { passed: 'yes', best: 2 }, real: 1, earlier: { learn: true, hacked: true } } }) })
    expect(loadProgress().caching).toEqual({ ...emptyProgress(), experiments: [1, 2], quiz: { attempts: 0, best: 2, passed: false, last: [] }, earlier: { learn: true } })
    vi.stubGlobal('localStorage', undefined)
    expect(loadProgress()).toEqual({})
  })
})
