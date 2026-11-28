import { describe, expect, it } from 'vitest'
import { getLesson } from '@runeazy/learn-content/lessons'
import { controlDefaults } from '@runeazy/learn-engine/sceneData'
import { SimEngine } from '@runeazy/learn-engine/sim/engine'
import { SUBJECTS } from '../src/lib/explore'
import { cartUpdates, concurrentBatch, peakQueries, poolRounds, poolSnapshot, reconcilePods, SERVER_FOUNDATION_TOPICS, serviceCriticalPath } from '@runeazy/learn-engine/sim/scenarios/serverFoundations'

describe('server foundations', () => {
  it('overlaps I/O waits while keeping CPU phases serialized', () => {
    expect(concurrentBatch(false, 1, 2, 8).duration).toBe(48)
    const loop = concurrentBatch(true, 1, 2, 8)
    expect(loop.duration).toBe(18)
    expect(loop.trace.filter((step) => step.phase === 'finish').map((step) => step.end)).toEqual([12, 14, 16, 18])
    expect(concurrentBatch(false, 4, 2, 8).duration).toBe(18)
    expect(concurrentBatch(true, 1, 10, 8).duration).toBe(80)
    expect(concurrentBatch(true, 1, 2, 0).duration).toBe(16)
    for (let index = 1; index < loop.trace.length; index++) expect(loop.trace[index].start).toBeGreaterThanOrEqual(loop.trace[index - 1].end)
    expect(concurrentBatch(false, 3, 2, 8).duration).toBe(26)
    expect(peakQueries(concurrentBatch(false, 1, 2, 8).trace, 8)).toBe(1)
    expect(peakQueries(loop.trace, 8)).toBe(4)
    expect(peakQueries(concurrentBatch(true, 1, 10, 8).trace, 8)).toBe(1)
    expect(peakQueries(loop.trace, 0)).toBe(0)
  })
  it('animates the concurrency batch on the real hops: requests, SQL queries and answers', () => {
    const lesson = getLesson('concurrency-models')!
    const engine = new SimEngine(lesson.scene, 7)
    const params = { ...controlDefaults(lesson.scene.sim), eventLoop: true }
    for (let tick = 0; tick < 200; tick++) engine.step(.05, { params, failed: [], mission: null })
    const stats = engine.drain().stats
    expect(stats.find((stat) => stat.label === 'Batch completion')?.num).toBe(18)
    expect(stats.find((stat) => stat.label === 'Queries at once')?.num).toBe(4)
    expect(stats.find((stat) => stat.label === 'Serving' && stat.node === 'gunicorn')?.value).toBe('idle')
    for (const stat of stats) if (stat.num === undefined) expect(stat.value.length, stat.label).toBeLessThanOrEqual(8)
  })
  it('shows a cart split by round robin and emptied by a restart, but not once it lives in Redis', () => {
    const lesson = getLesson('stateless-stateful')!
    const run = (set: Record<string, boolean>) => {
      const engine = new SimEngine(lesson.scene, 7)
      const params = { ...controlDefaults(lesson.scene.sim), ...set }
      for (let tick = 0; tick < 300; tick++) engine.step(.05, { params, failed: [], mission: null })
      return engine.drain().stats
    }
    const memory = run({})
    expect(memory.find((stat) => stat.label === 'Cart items shown')?.num).toBe(2)
    expect(memory.filter((stat) => stat.label === 'Items in memory').map((stat) => stat.num)).toEqual([2, 2])
    expect(run({ shared: true, replace: true }).find((stat) => stat.label === 'List length')?.num).toBe(4)
    for (const stat of memory) if (stat.num === undefined) expect(stat.value.length, stat.label).toBeLessThanOrEqual(8)
  })
  it('separates routing affinity from authoritative state and replacement', () => {
    expect(cartUpdates(false, false, false)).toMatchObject({ visible: 2, local: { a: 2, b: 2 } })
    expect(cartUpdates(false, true, false).visible).toBe(4)
    expect(cartUpdates(false, true, true).visible).toBe(2)
    expect(cartUpdates(true, false, true)).toMatchObject({ visible: 4, durable: 4 })
    expect(cartUpdates(true, false, false).trace.map((step) => step.current)).toEqual([1, 2, 3, 4])
  })
  it('bounds simultaneous leases by both pool and server capacity', () => {
    expect(poolSnapshot(20, 5, 10)).toMatchObject({ opened: 5, leased: 5, queued: 15, refused: 0 })
    expect(poolSnapshot(20, 20, 10)).toMatchObject({ opened: 10, leased: 10, queued: 10, refused: 10 })
    expect(poolSnapshot(3, 5, 10)).toMatchObject({ opened: 5, leased: 3, queued: 0 })
    const leases = poolSnapshot(20, 5, 10).assignments.filter((item) => item.connection !== null)
    expect(new Set(leases.map((item) => item.connection)).size).toBe(leases.length)
    expect(poolRounds(20, 5, 10)).toEqual({ rounds: 4, slowest: 80 })
    expect(poolRounds(20, 20, 10)).toEqual({ rounds: 2, slowest: 40 })
    expect(poolRounds(3, 5, 10)).toEqual({ rounds: 1, slowest: 20 })
  })
  it('charges remote boundaries on the appropriate request critical path', () => {
    expect(serviceCriticalPath(false, false, 20).duration).toBe(6)
    expect(serviceCriticalPath(false, true, 20).duration).toBe(6)
    expect(serviceCriticalPath(true, false, 20)).toMatchObject({ duration: 46, calls: 2 })
    expect(serviceCriticalPath(true, true, 20).duration).toBe(24)
    expect(serviceCriticalPath(true, true, 40).duration).toBe(44)
    expect(serviceCriticalPath(true, false, 0).duration).toBe(6)
  })
  it('spreads pods by free CPU and restores replicas only within surviving node capacity', () => {
    expect(reconcilePods(4, 0, 2, true)).toMatchObject({ initial: [2, 1, 1], placement: [2, 1, 1], ready: 4, pending: 0 })
    expect(reconcilePods(4, 1, 2, false)).toMatchObject({ placement: [0, 1, 1], ready: 2, pending: 0, lost: 2 })
    expect(reconcilePods(4, 1, 2, true)).toMatchObject({ placement: [0, 2, 2], ready: 4, pending: 0 })
    expect(reconcilePods(4, 2, 2, true)).toMatchObject({ placement: [0, 0, 2], ready: 2, pending: 2 })
    expect(reconcilePods(4, 3, 2, true)).toMatchObject({ ready: 0, pending: 4 })
    expect(reconcilePods(8, 0, 4, true)).toMatchObject({ ready: 3, pending: 5 })
    expect(reconcilePods(5, 1, 2, true)).toMatchObject({ initial: [2, 2, 1], placement: [0, 2, 2], ready: 4, pending: 1 })
  })
  it('reports a failed node as NotReady and keeps every reading short', () => {
    const lesson = getLesson('containers-kubernetes')!
    const engine = new SimEngine(lesson.scene, 7)
    const params = { ...controlDefaults(lesson.scene.sim), failedNodes: 2 }
    for (let tick = 0; tick < 300; tick++) engine.step(.05, { params, failed: [], mission: null })
    const stats = engine.drain().stats
    expect(stats.find((stat) => stat.label === 'Ready pods')?.num).toBe(2)
    expect(stats.find((stat) => stat.label === 'Pending pods')?.num).toBe(2)
    expect(stats.filter((stat) => stat.label === 'Pods').map((stat) => stat.value)).toEqual(['NotReady', 'NotReady', '2'])
    for (const stat of stats) if (stat.num === undefined) expect(stat.value.length, stat.label).toBeLessThanOrEqual(8)
  })
  it('opens all five topics and fulfills the experiment contracts through the engine', () => {
    const servers = SUBJECTS.find((subject) => subject.id === 'system-design')!.levels.find((level) => level.name === 'Servers')!
    for (const id of SERVER_FOUNDATION_TOPICS) {
      expect(servers.items).toContain(id)
      const lesson = getLesson(id)!
      for (const [index, experiment] of lesson.experiments!.entries()) {
        const setup = lesson.tries![index]![0]
        const params = { ...controlDefaults(lesson.scene.sim), ...('set' in setup ? setup.set : {}) }
        const engine = new SimEngine(lesson.scene, 7)
        for (let tick = 0; tick < 400; tick++) engine.step(.05, { params, failed: [], mission: null })
        const stats = engine.drain().stats
        for (const target of experiment.expect ?? []) {
          const value = stats.find((stat) => stat.label === target.stat)?.num
          expect(value, `${id} experiment ${index}`).toBeDefined()
          if (target.goes === 'zero') expect(value).toBe(0)
          if (target.goes === 'above') expect(value).toBeGreaterThan(target.value!)
          if (target.goes === 'below') expect(value).toBeLessThan(target.value!)
        }
      }
    }
  })
})
