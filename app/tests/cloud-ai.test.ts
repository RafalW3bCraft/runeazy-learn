import { describe, expect, it } from 'vitest'
import { getLesson } from '@runeazy/learn-content/lessons'
import { SUBJECTS, subjectCounts } from '../src/lib/explore'
import { CLOUD_AI_MODELS, CLOUD_AI_REBUILT, cellRun, cloudAIReading, hnswSearch, lambdaBurst, vectorPointsOf, vectorQueries, vectorRun, type CloudAITopic } from '@runeazy/learn-engine/sim/scenarios/cloudAI'
import { getScenario } from '@runeazy/learn-engine/sim/registry'
import { controlDefaults } from '@runeazy/learn-engine/sceneData'
import { SimEngine } from '@runeazy/learn-engine/sim/engine'

describe('Cloud and AI lessons', () => {
  it('opens every topic in all four requested subjects', () => {
    for (const id of ['cloud-computing', 'cloud-infra', 'ai', 'ai-infra']) {
      const subject = SUBJECTS.find((s) => s.id === id)!
      expect(subjectCounts(subject).coming, id).toBe(0)
    }
    expect(Object.keys(CLOUD_AI_MODELS)).toHaveLength(42)
  })
  it('matches every experiment target to its live calculation', () => {
    for (const topic of Object.keys(CLOUD_AI_MODELS) as CloudAITopic[]) {
      if (CLOUD_AI_REBUILT[topic]) continue
      const lesson = getLesson(topic)!
      expect(getScenario(topic)).toBeTruthy()
      expect(lesson.quiz.length).toBeGreaterThanOrEqual(3)
      for (const [i, experiment] of lesson.experiments!.entries()) {
        const first = lesson.tries![i]![0]
        const setup = 'set' in first ? first.set : {}
        const reading = cloudAIReading(topic, setup)
        expect(Number.isFinite(reading.value), topic).toBe(true)
        for (const target of experiment.expect ?? []) {
          if (target.goes === 'zero') expect(reading.value, topic).toBe(0)
          if (target.goes === 'above') expect(reading.value, topic).toBeGreaterThan(target.value!)
          if (target.goes === 'below') expect(reading.value, topic).toBeLessThan(target.value!)
        }
      }
    }
  })
  it('fulfils each experiment of the rebuilt topics through the engine', () => {
    for (const topic of Object.keys(CLOUD_AI_REBUILT) as CloudAITopic[]) {
      const lesson = getLesson(topic)!
      for (const [index, experiment] of lesson.experiments!.entries()) {
        const setup = lesson.tries![index]![0]
        const params = { ...controlDefaults(lesson.scene.sim), ...('set' in setup ? setup.set : {}) }
        const engine = new SimEngine(lesson.scene, 7)
        for (let tick = 0; tick < 400; tick++) engine.step(.05, { params, failed: [], mission: null })
        const stats = engine.drain().stats
        for (const target of experiment.expect ?? []) {
          const value = stats.find((stat) => stat.label === target.stat)?.num
          expect(value, `${topic} experiment ${index} ${target.stat}`).toBeDefined()
          if (target.goes === 'zero') expect(value).toBe(0)
          if (target.goes === 'above') expect(value).toBeGreaterThan(target.value!)
          if (target.goes === 'below') expect(value).toBeLessThan(target.value!)
        }
      }
    }
  })
  it('confines a fault to the cells it reaches', () => {
    expect(cellRun('none', 1, 10)).toMatchObject({ affected: 0, failed: 0, tenants: 30 })
    expect(cellRun('deploy', 1, 10)).toMatchObject({ affected: 10, share: 33, failed: 100, broken: [1] })
    expect(cellRun('deploy', 3, 10)).toMatchObject({ affected: 30, share: 100 })
    expect(cellRun('poison', 3, 50)).toMatchObject({ affected: 50, share: 33, broken: [2] })
  })
  it('searches the HNSW graph with the numbers the lesson tables were computed from (tools/rollout/hnsw.py)', () => {
    const table: [number, number, 'none' | 'post' | 'iterative', number, number, number][] = [
      [16, 40, 'none', 100, 150, 10], [4, 10, 'none', 90, 50, 10], [4, 40, 'none', 100, 87, 10], [2, 40, 'none', 35, 55, 9.6],
      [16, 40, 'post', 38, 150, 3.8], [16, 40, 'iterative', 100, 239, 10], [16, 10, 'none', 100, 103, 10], [16, 100, 'post', 90, 228, 9]]
    for (const [m, ef, filter, recall, distances, rows] of table) expect(vectorRun(m, ef, filter), `${m} ${ef} ${filter}`).toMatchObject({ recall, distances, rows })
    // An exact scan of the same points agrees with the graph search at a generous ef.
    const points = vectorPointsOf(), query = vectorQueries()[0]
    const exact = points.map((p, i) => [(p[0] - query[0]) ** 2 + (p[1] - query[1]) ** 2, i]).sort((a, b) => a[0] - b[0] || a[1] - b[1]).slice(0, 10).map(([, i]) => i)
    expect(hnswSearch(16, query, 200).ids.slice(0, 10)).toEqual(exact)
  })
  it('runs a Lambda burst from zero: cold starts, reuse and throttling at reserved concurrency', () => {
    expect(lambdaBurst(20, 400, 20, 0)).toMatchObject({ cold: 20, throttled: 0, envs: 20, peak: 20, expected: 8 })
    expect(lambdaBurst(20, 400, 10, 0)).toMatchObject({ cold: 10, throttled: 10, envs: 10 })
    expect(lambdaBurst(20, 400, 20, 10)).toMatchObject({ cold: 0, throttled: 0, envs: 10, peak: 8 })
    for (const [rate, duration, reserved, provisioned] of [[5, 100, 5, 0], [60, 1000, 40, 20], [20, 400, 5, 20]]) {
      const run = lambdaBurst(rate, duration, reserved, provisioned)
      expect(run.envs).toBeLessThanOrEqual(reserved)
      expect(run.cold + run.warm + run.throttled).toBe(rate * 10)
      expect(run.requests.every((request) => request.busy <= reserved)).toBe(true)
    }
  })
})
