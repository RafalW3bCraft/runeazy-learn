import { loadPrefs } from '../src/lib/prefs'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { UiUpdate } from '@runeazy/learn-engine/sim/engine'
import { getLesson, lessons } from '@runeazy/learn-content/lessons'
import { followAddress, paramsFromQuery, stateQuery } from '../src/lib/address'
import { COURSE, nextTopic, previousTopic } from '../src/lib/course'
import { narrationNow, setNarration, subscribeNarration } from '@runeazy/learn-engine/lib/narration'
import { goOn, goTopic } from '../src/lib/next'
import { examplesInOrder, outline } from '../src/lib/outline'
import { LANE, PATH, pathSteps, stepOrder } from '../src/lib/path'
import { addressOf } from '../src/lib/route'
import { quizWatch } from '@runeazy/learn-engine/lib/watch'
import { watchKeysNow } from '../src/lib/watchNow'
import { lastMoveNow, pathNow, sandboxNow, screenNow } from '../src/store/useAppStore'
import { browserAt, reset, storage, store, writes } from './support/app'

/** The store and lib changes of the redesign's foundation (the build plan's B items). */
const app = () => store.getState()
const caching = getLesson('caching')!

beforeEach(reset)
afterEach(() => vi.unstubAllGlobals())

describe('the step vocabulary and order (DESIGN.md 3)', () => {
  it('names the steps as the design does, under three brackets', () => {
    expect(Object.fromEntries(Object.entries(PATH).map(([k, v]) => [k, v.label]))).toEqual({
      learn: 'Idea',
      watch: 'Examples',
      real: 'Real system',
      inside: 'Inside',
      try: 'Try it',
      quiz: 'Quiz',
    })
    expect(LANE.map((g) => g.group)).toEqual(['Understand', 'Practise', 'Go deeper'])
    expect(LANE.flatMap((g) => g.steps).sort()).toEqual(Object.keys(PATH).sort())
  })

  it('uses one activity order beginning with Idea', () => {
    expect(stepOrder(caching)).toEqual(['learn', 'watch', 'try', 'quiz', 'real', 'inside'])
    expect(stepOrder({ walkthroughs: [] })).toEqual(['learn', 'try', 'quiz', 'real'])
    for (const lesson of lessons) for (const step of stepOrder(lesson)) expect(pathSteps(lesson)).toContain(step)
  })
})

describe('saved lesson preferences', () => {
  it('ignores legacy mode preferences while preserving the saved topic, level, and voice', () => {
    const last = '/learn/topic/caching/ideas/overview'
    storage({ layout: JSON.stringify({ workbench: true, level: 'professional', last, teacherVoice: 'device' }) })
    expect(loadPrefs()).toEqual({ level: 'professional', last, teacherVoice: 'device' })
  })
})

describe('the activity lists', () => {
  it('redirects the old topic URL to the Idea list', () => {
    storage()
    const browser = browserAt('/learn/topic/caching')
    const stop = followAddress(browser.bar, '')
    expect(app().outline).toBe(true)
    expect(screenNow(app())).toBe('outline')
    expect(browser.hash).toBe('/learn/topic/caching/ideas/list')
    // Nothing plays on the outline.
    expect(app().mode === 'walkthrough' ? walkPlaying() : false).toBe(false)
    // A step from the outline is one write and leaves it.
    expect(writes(() => app().goPath('learn'))).toBe(1)
    expect(app().outline).toBe(false)
    expect(screenNow(app())).toBe('idea')
    expect(browser.hash).toMatch(/^\/learn\/topic\/caching\/ideas/)
    stop()
  })

  it('names every screen', () => {
    expect(screenNow(app())).toBe('home')
    app().navigate({ realm: 'canvas' })
    expect(screenNow(app())).toBe('canvas')
    app().navigate({ realm: 'real' })
    expect(screenNow(app())).toBe('home')
    const names = { learn: 'idea', watch: 'examples', try: 'try', quiz: 'quiz', real: 'real', inside: 'inside' } as const
    for (const path of pathSteps(caching)) {
      app().navigate({ lessonId: 'caching', path })
      expect(screenNow(app())).toBe(names[path])
    }
    app().setLanding(true)
    expect(screenNow(app())).toBe('landing')
    app().navigate({ lessonId: 'caching', path: 'learn', list: true })
    expect(addressOf(app())).toBe('/learn/topic/caching/ideas/list')
  })
})

const walkPlaying = () => app().walks.learn.playing

describe('the Sandbox', () => {
  it('opens from any step in one write, has its own address, and closes when an experiment is picked', () => {
    app().navigate({ lessonId: 'caching', path: 'learn' })
    expect(writes(() => app().openSandbox())).toBe(1)
    expect(pathNow(app())).toBe('try')
    expect(sandboxNow(app())).toBe(true)
    expect(addressOf(app())).toBe('/learn/topic/caching/try/sandbox')
    app().pickExperiment(2)
    expect(sandboxNow(app())).toBe(false)
    app().openSandbox()
    app().navigate({ lessonId: 'caching', path: 'quiz' })
    expect(sandboxNow(app())).toBe(false)
  })
})

describe('the state address', () => {
  const sim = caching.scene.sim
  it('reads only the topic\'s controls, clamped to their range and snapped to their step', () => {
    expect(paramsFromQuery('?cacheSize=40&rps=10', sim)).toEqual({ cacheSize: 40, rps: 10 })
    expect(paramsFromQuery('?cacheSize=400&rps=-3&evil=1', sim)).toEqual({ cacheSize: 40, rps: 1 })
    expect(paramsFromQuery('?cacheSize=22', sim)).toEqual({ cacheSize: 20 })
    expect(paramsFromQuery('?cacheOn=off&cacheSize=abc', sim)).toEqual({ cacheOn: false })
    expect(paramsFromQuery('', sim)).toEqual({})
  })
  it('writes the controls that differ from where they start', () => {
    expect(stateQuery({ cacheOn: true, cacheSize: 40, rps: 10 }, sim)).toBe('?cacheSize=40&rps=10')
    expect(stateQuery({ cacheOn: true, cacheSize: 15, rps: 4 }, sim)).toBe('')
    expect(stateQuery({ cacheOn: false, cacheSize: 15, rps: 4 }, sim)).toBe('?cacheOn=off')
  })
  it('is applied once when the visit starts', () => {
    storage()
    const stop = followAddress(browserAt('/learn/topic/caching/try').bar, '?cacheSize=40&rps=10')
    expect(app().params).toMatchObject({ cacheSize: 40, rps: 10 })
    stop()
  })
})

/** One update from the live system, at its clock `time`, with one number. */
const update = (time: number, value: number, label = 'Cache hit rate', node = 'cache'): UiUpdate => ({
  time,
  stats: [{ node, label, value: `${value}%`, num: value }],
  loads: {},
  cut: [],
  logs: [],
  terminal: [],
  config: null,
  mission: null,
  policyActive: false,
  policyError: null,
})

describe('metric history and the run log', () => {
  it('keeps 120 samples a number, two a second: the last minute', () => {
    app().navigate({ lessonId: 'caching', path: 'try' })
    for (let i = 0; i <= 400; i++) app().applyUi(update(i * 0.25, i))
    const line = app().history['cache|Cache hit rate']
    expect(line).toHaveLength(120)
    expect(line.at(-1)).toBe(400)
    expect(line.at(-1)! - line[0]).toBe(119 * 2)
    expect(app().historyAt).toBe(100)
  })

  it('logs controls, presets, failures, putting back and reset, with the clock; the last move is found', () => {
    app().navigate({ lessonId: 'caching', path: 'try' })
    app().applyUi(update(14, 10))
    app().setParam('cacheSize', 40)
    expect(app().events.at(-1)).toMatchObject({ t: 14, kind: 'set', key: 'cacheSize', from: 15, to: 40, text: 'Cache size 15 to 40' })
    app().setPreset('rps', 10, 'Rush hour')
    expect(app().events.at(-1)).toMatchObject({ kind: 'preset', key: 'rps', to: 10, text: 'Traffic: Rush hour' })
    app().toggleFailed('cache')
    expect(app().events.at(-1)).toMatchObject({ kind: 'fail', key: 'cache' })
    expect(lastMoveNow(app())?.kind).toBe('fail')
    expect(lastMoveNow(app(), 'cacheSize')?.to).toBe(40)
    app().restoreAll()
    expect(app().events.at(-1)).toMatchObject({ kind: 'restore' })
    expect(app().failedNodes).toEqual([])
    app().resetSim()
    expect(app().events.at(-1)).toMatchObject({ kind: 'reset', t: 0 })
    for (let i = 0; i < 100; i++) app().setParam('cacheSize', i % 2 ? 40 : 15)
    expect(app().events).toHaveLength(60)
    // Another topic starts with an empty log.
    app().navigate({ lessonId: 'dns', path: 'try' })
    expect(app().events).toEqual([])
  })

  it('logs a watched number crossing the value the experiment expects', () => {
    app().navigate({ lessonId: 'caching', path: 'try' })
    app().applyUi(update(1, 20))
    app().applyUi(update(1.5, 25))
    expect(app().events.filter((e) => e.kind === 'cross')).toEqual([])
    app().applyUi(update(2, 35))
    expect(app().events.at(-1)).toMatchObject({ kind: 'cross', t: 2, text: 'Cache hit rate went above 30' })
  })
})

describe('Watch A and B', () => {
  it('are the open experiment\'s watch, the Sandbox\'s pick, or the quiz replay', () => {
    expect(watchKeysNow(app())).toEqual({})
    app().navigate({ lessonId: 'caching', path: 'try' })
    app().applyUi(update(1, 20))
    // Predict: nothing is lit before the guess (DESIGN.md 1, 03 predict).
    expect(watchKeysNow(app())).toEqual({})
    app().setGuess('caching', 0, 0)
    expect(watchKeysNow(app())).toEqual({ A: 'cache|Cache hit rate', B: '|Items in cache' })
    expect(watchKeysNow(app())).toBe(watchKeysNow(app()))
    app().openSandbox()
    expect(watchKeysNow(app())).toEqual({})
    app().setWatchPick(['a|x', 'b|y', 'c|z'])
    expect(app().watchPick).toEqual(['a|x', 'b|y'])
    expect(watchKeysNow(app())).toEqual({ A: 'a|x', B: 'b|y' })
    app().navigate({ lessonId: 'caching', path: 'learn' })
    expect(watchKeysNow(app())).toEqual({})
    expect(quizWatch({ q: '', options: [], answer: 0, replay: { experiment: 3, metric: 'Database reads / s' } })).toEqual({ A: '|Database reads / s' })
    expect(quizWatch({ q: '', options: [], answer: 0, replay: null })).toEqual({})
  })
})

describe('outline counts and minutes (DESIGN.md 12.4)', () => {
  it('counts the core as ideas, experiments and questions, with minutes left', () => {
    const o = outline(caching)
    expect(o.ideas.count).toBeGreaterThan(0)
    expect(o.experiments.count).toBe(5)
    expect(o.quiz.count).toBe(caching.quiz.length)
    expect(o.core.count).toBe(o.ideas.count + o.experiments.count + o.quiz.count)
    expect(o.core.done).toBe(0)
    expect(o.core.left).toBe(o.core.minutes)
    // Experiments: wait + 45 s each; questions: 30 s each.
    const waits = (caching.experiments ?? []).slice(0, 5).reduce((n, e) => n + (e.wait ?? 4) + 45, 0)
    expect(o.experiments.seconds).toBe(waits)
    expect(o.quiz.seconds).toBe(30 * caching.quiz.length)
    const done = outline(caching, { ideas: [], examples: [], views: [], real: true, experiments: [0], predictions: {}, missions: [], lab: false, quiz: null, earlier: { learn: true } })
    expect(done.ideas.done).toBe(done.ideas.count)
    expect(done.experiments.done).toBe(1)
    expect(done.core.done).toBe(done.ideas.count + 1)
    expect(done.core.left).toBeLessThan(done.core.minutes)
    expect(done.real.left).toBe(0)
  })

  it('keeps every example and presents normal flows before failures', () => {
    for (const lesson of lessons) {
      const examples = examplesInOrder(lesson)
      const kinds = examples.map(({ example }) => example.kind ?? 'normal')
      expect(kinds.indexOf('failure') === -1 || kinds.lastIndexOf('normal') < kinds.indexOf('failure')).toBe(true)
      expect(examples.map(({ index }) => index).sort((a, b) => a - b)).toEqual(lesson.walkthroughs.map((_, i) => i))
    }
  })
})

describe('Next and the topic arrows (lib/next.ts)', () => {
  it('are one write each; a topic opens on its Idea list', () => {
    app().navigate({ lessonId: 'caching', path: 'quiz' })
    expect(writes(() => goOn(caching, 'quiz'))).toBe(1)
    expect(pathNow(app())).toBe('real')
    expect(writes(() => goTopic('caching', 1))).toBe(1)
    expect(app().lessonId).toBe(nextTopic('caching')!.id)
    expect(writes(() => goTopic(app().lessonId!, -1))).toBe(1)
    expect(app().lessonId).toBe('caching')
    expect(screenNow(app())).toBe('outline')
    expect(writes(() => goOn(caching, 'outline'))).toBe(1)
    expect(pathNow(app())).toBe('learn')
    expect(previousTopic(COURSE[0].id)).toBeUndefined()
  })
})

describe('the narration store', () => {
  it('tells its readers only of a change', () => {
    let told = 0
    const stop = subscribeNarration(() => told++)
    setNarration({ message: 3, sentence: 'A miss goes to the database.' })
    const now = narrationNow()
    setNarration({ message: 3 })
    expect(narrationNow()).toBe(now)
    setNarration({ folded: true })
    expect(narrationNow()).toMatchObject({ folded: true, message: 3 })
    setNarration(null)
    expect(narrationNow()).toEqual({ folded: false, message: null, sentence: '' })
    expect(told).toBe(3)
    stop()
  })
})
