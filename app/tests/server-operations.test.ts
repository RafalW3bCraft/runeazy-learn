import { describe, expect, it } from 'vitest'
import { getLesson } from '@runeazy/learn-content/lessons'
import { controlDefaults } from '@runeazy/learn-engine/sceneData'
import { SimEngine } from '@runeazy/learn-engine/sim/engine'
import { SUBJECTS } from '../src/lib/explore'
import { cronRuns, loadRun, profileBatch, SERVER_OPERATION_TOPICS, workflowRecovery } from '@runeazy/learn-engine/sim/scenarios/serverOperations'

describe('server operations', () => {
  it('applies the CronJob concurrency policies to runs that outlast the interval', () => {
    expect(cronRuns(3, 'Allow')).toMatchObject({ created: 6, skipped: 0, killed: 0, completed: 6, peak: 1 })
    expect(cronRuns(7, 'Allow')).toMatchObject({ created: 6, completed: 6, peak: 2 })
    expect(cronRuns(12, 'Allow').peak).toBe(3)
    expect(cronRuns(7, 'Forbid')).toMatchObject({ created: 3, skipped: 3, completed: 3, peak: 1 })
    expect(cronRuns(7, 'Forbid').runs.filter((run) => run.outcome === 'skipped').map((run) => run.at)).toEqual([5, 15, 25])
    expect(cronRuns(12, 'Forbid').skipped).toBe(4)
    expect(cronRuns(7, 'Replace')).toMatchObject({ created: 6, killed: 5, completed: 1, peak: 1 })
    expect(cronRuns(5, 'Forbid')).toMatchObject({ skipped: 0, peak: 1 })
    for (const policy of ['Allow', 'Forbid', 'Replace']) for (let d = 1; d <= 14; d++) {
      const plan = cronRuns(d, policy)
      expect(plan.created + plan.skipped).toBe(6)
      expect(plan.completed + plan.killed).toBe(plan.created)
    }
  })
  it('animates the CronJob on its real hops and keeps every reading short', () => {
    const lesson = getLesson('job-scheduling')!
    const engine = new SimEngine(lesson.scene, 7)
    const params = { ...controlDefaults(lesson.scene.sim), duration: 7, policy: 'Replace' }
    for (let tick = 0; tick < 300; tick++) engine.step(.05, { params, failed: [], mission: null })
    const out = engine.drain()
    expect(out.stats.find((stat) => stat.label === 'Killed')?.num).toBe(5)
    expect(out.stats.find((stat) => stat.label === 'Exports done')?.num).toBe(1)
    expect(out.stats.find((stat) => stat.label === 'Policy')?.value).toBe('Replace')
    for (const stat of out.stats) if (stat.num === undefined) expect(stat.value.length, stat.label).toBeLessThanOrEqual(8)
  })
  it('lets a closed k6 test slow down with the server while an open one queues and drops', () => {
    expect(loadRun('constant-vus', 4, 50, 100)).toMatchObject({ sent: 400, dropped: 0, p95: 100, queued: 0, throughput: 40, pass: true })
    expect(loadRun('constant-vus', 4, 50, 200)).toMatchObject({ sent: 200, p95: 200, pass: true })
    expect(loadRun('constant-vus', 4, 50, 250).sent).toBe(160)
    expect(loadRun('constant-vus', 16, 50, 100)).toMatchObject({ p95: 400, queued: 12, busy: 4 })
    expect(loadRun('constant-arrival-rate', 4, 50, 200)).toMatchObject({ sent: 296, dropped: 204, p95: 5000, queued: 96, pass: false })
    expect(loadRun('constant-arrival-rate', 4, 20, 200)).toMatchObject({ sent: 200, dropped: 0, p95: 200, queued: 0 })
    for (const executor of ['constant-vus', 'constant-arrival-rate']) {
      const run = loadRun(executor, 16, 100, 200)
      for (const request of run.trace) {
        expect(request.arrival).toBeLessThan(10000)
        expect(request.start).toBeGreaterThanOrEqual(request.arrival)
        expect(request.finish - request.start).toBe(200)
      }
      const finishes = run.trace.map((request) => request.finish)
      expect([...finishes].sort((a, b) => a - b)).toEqual(finishes)
      if (executor === 'constant-arrival-rate') expect(run.sent + run.dropped).toBe(1000)
    }
  })
  it('animates the k6 run with requests, waits and answers and keeps readings short', () => {
    const lesson = getLesson('load-testing')!
    const engine = new SimEngine(lesson.scene, 7)
    const params = { ...controlDefaults(lesson.scene.sim), executor: 'constant-arrival-rate', service: 200 }
    for (let tick = 0; tick < 300; tick++) engine.step(.05, { params, failed: [], mission: null })
    const stats = engine.drain().stats
    expect(stats.find((stat) => stat.label === 'Dropped')?.num).toBe(204)
    expect(stats.find((stat) => stat.label === 'Threshold')?.value).toBe('fail')
    for (const stat of stats) expect(stat.value.length, stat.label).toBeLessThanOrEqual(8)
  })
  it('separates replayed history from receiver-side payment idempotency', () => {
    expect(workflowRecovery(true, false, true)).toMatchObject({ effects: { reserve: 1, charge: 2, ship: 1 }, stripeCalls: 2, replayed: 1 })
    expect(workflowRecovery(true, false, false)).toMatchObject({ effects: { reserve: 1, charge: 1, ship: 1 }, stripeCalls: 1, replayed: 2 })
    expect(workflowRecovery(false, false, false).effects).toEqual({ reserve: 2, charge: 2, ship: 1 })
    expect(workflowRecovery(false, true, true)).toMatchObject({ effects: { reserve: 2, charge: 1, ship: 1 }, stripeCalls: 2 })
    for (const history of [false, true]) for (const lostAck of [false, true]) expect(workflowRecovery(history, true, lostAck).effects.charge).toBe(1)
    expect(workflowRecovery(true, false, true).trace.some((event) => event.action === 'reserve' && event.outcome === 'replayed')).toBe(true)
  })
  it('animates order 42 through Temporal and reports a double charge in short readings', () => {
    const lesson = getLesson('workflow-engines')!
    const engine = new SimEngine(lesson.scene, 7)
    const params = controlDefaults(lesson.scene.sim)
    for (let tick = 0; tick < 300; tick++) engine.step(.05, { params, failed: [], mission: null })
    const stats = engine.drain().stats
    expect(stats.find((stat) => stat.label === 'Charges')?.num).toBe(2)
    expect(stats.find((stat) => stat.label === 'Order')?.value).toBe('paid x2')
    for (const stat of stats) expect(stat.value.length, stat.label).toBeLessThanOrEqual(8)
  })
  it('pauses for a young collection whenever the next request does not fit the heap', () => {
    const baseline = profileBatch(80, 10, 10)
    expect(baseline).toMatchObject({ elapsed: 1120, collections: 24, gcMs: 120, cpuMs: 1000, share: 11, perCollection: 4 })
    expect(baseline.trace.filter((step) => step.phase === 'collect').slice(0, 3).map((step) => step.request)).toEqual([5, 9, 13])
    expect(profileBatch(200, 10, 10)).toMatchObject({ collections: 6, share: 3 })
    expect(profileBatch(80, 5, 10).collections).toBe(12)
    expect(profileBatch(80, 10, 2)).toMatchObject({ collections: 24, elapsed: 320, share: 38 })
    expect(profileBatch(120, 10, 10).collections).toBe(12)
    for (const heap of [60, 80, 200, 400]) for (const allocation of [1, 10, 20]) {
      const batch = profileBatch(heap, allocation, 10)
      expect(batch.elapsed).toBe(batch.cpuMs + batch.gcMs)
      expect(batch.trace.every((step) => step.used >= 40 && step.used <= heap)).toBe(true)
      expect(batch.trace.at(-1)?.finish).toBe(batch.elapsed)
    }
  })
  it('animates requests, allocations and young pauses and keeps readings short', () => {
    const lesson = getLesson('profiling-gc')!
    const engine = new SimEngine(lesson.scene, 7)
    const params = controlDefaults(lesson.scene.sim)
    for (let tick = 0; tick < 300; tick++) engine.step(.05, { params, failed: [], mission: null })
    const stats = engine.drain().stats
    expect(stats.find((stat) => stat.label === 'Young GCs')?.num).toBe(24)
    expect(stats.find((stat) => stat.label === 'GC share')?.value).toBe('11%')
    for (const stat of stats) expect(stat.value.length, stat.label).toBeLessThanOrEqual(8)
  })
  it('completes every Servers map entry, reusing canonical lessons for the two existing topics', () => {
    const servers = SUBJECTS.find((subject) => subject.id === 'system-design')!.levels.find((level) => level.name === 'Servers')!
    expect(servers.items.every((item) => typeof item === 'string' && Boolean(getLesson(item)))).toBe(true)
    expect(servers.items).toContain('serverless-functions')
    expect(servers.items).toContain('cell-based-architecture')
  })
  it('fulfills every new experiment through the normal simulation engine', () => {
    for (const id of SERVER_OPERATION_TOPICS) {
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
