import { describe, expect, it } from 'vitest'
import { controlDefaults } from '@runeazy/learn-engine/sceneData'
import { SimEngine } from '@runeazy/learn-engine/sim/engine'
import type { Params, SolveStep } from '@runeazy/learn-engine/types'
import { lessons, getLesson } from '@runeazy/learn-content/lessons'
import { statNumber } from '@runeazy/learn-engine/lib/metrics'
import { ideaOf, replaySetup, trafficOf } from '../src/lib/quizLoop'

/*
 * The data the quiz loop needs (DESIGN.md 12.4): every question names the idea it tests (See, and Look again), and
 * says how it is replayed on the stage (Do and Watch), or null when it has none yet: the idea plays instead (05 no
 * replay). Caching's four replays are a launch blocker, so Caching may not have a null.
 */

const questions = lessons.flatMap((l) => l.quiz.map((q, i) => ({ l, q, at: `${l.meta.id} ${i + 1}` })))

describe('every quiz question', () => {
  it('there are questions', () => {
    expect(questions.length).toBeGreaterThan(150)
  })

  it('names the idea it tests, and that idea is one of its topic', () => {
    const missing = questions.filter(({ l, q }) => !ideaOf(l, q)).map(({ at, q }) => `${at}: ${q.idea ?? '(no idea)'}`)
    expect(missing).toEqual([])
  })

  it('has a replay or none yet (null); Caching has all four', () => {
    for (const { l, q, at } of questions) {
      if (l.meta.id === 'caching') expect(q.replay, at).toBeTruthy()
      else expect(q.replay === undefined || q.replay === null || typeof q.replay === 'object', at).toBe(true)
    }
  })

  it('every replay names an experiment with a set-up, a traffic preset of its topic, parts of its scene and a number its experiments watch', () => {
    for (const { l, q, at } of questions) {
      const r = q.replay
      if (!r) continue
      expect(l.experiments?.[r.experiment], at).toBeTruthy()
      expect(l.tries?.[r.experiment], at).toBeTruthy()
      if (r.traffic) expect(trafficOf(l, r), at).toBeTruthy()
      for (const id of r.fail ?? []) expect(l.scene.nodes.map((n) => n.id), at).toContain(id)
      const watched = new Set((l.experiments ?? []).flatMap((e) => [...e.watch, ...(e.expect ?? []).map((x) => x.stat)]))
      expect([...watched], at).toContain(r.metric)
    }
  })
})

/** Run a topic's simulation: `warm` seconds at the defaults, then the replay's set-up for `after` seconds. */
function replayed(lessonId: string, question: number, warm = 12, after = 12) {
  const l = getLesson(lessonId)!
  const engine = new SimEngine(l.scene, 1)
  let params: Params = controlDefaults(l.scene.sim)
  let failed: string[] = []
  const read = () => new Map(engine.drain().stats.map((s) => [s.label, statNumber(s) ?? 0]))
  const run = (seconds: number) => {
    let last = read()
    for (let k = 0; k < Math.round(seconds * 60); k++) {
      engine.step(1 / 60, { params, failed, mission: null })
      if (k % 15 === 0) last = read()
    }
    return last
  }
  const before = run(warm)
  for (const step of replaySetup(l, l.quiz[question].replay!) as SolveStep[]) {
    if ('set' in step) params = { ...params, ...step.set }
    else if ('fail' in step) failed = [...new Set([...failed, ...step.fail])]
    else if ('recover' in step) failed = failed.filter((id) => !step.recover.includes(id))
  }
  return { before, after: run(after), params }
}

describe('Caching\'s replays show what their questions are about', () => {
  it('question 2: at Rush hour with the cache down, the database takes every request', () => {
    const { before, after, params } = replayed('caching', 1)
    expect(params.rps).toBe(10)
    expect(after.get('Database reads / s')!).toBeGreaterThan(before.get('Database reads / s')! + 4)
    expect(after.get('Database reads / s')!).toBeGreaterThan(8.5)
  })

  it('every replay\'s number is on the stage after its set-up', () => {
    for (let i = 0; i < 4; i++) {
      const { after } = replayed('caching', i, 4, 6)
      expect(after.has(getLesson('caching')!.quiz[i].replay!.metric), `question ${i + 1}`).toBe(true)
    }
  })

  it('question 4: the cache going down loses what only it held', () => {
    const { before, after } = replayed('caching', 3)
    expect(before.get('Items in cache')!).toBeGreaterThan(5)
    expect(after.get('Items in cache')!).toBe(0)
  })
})
