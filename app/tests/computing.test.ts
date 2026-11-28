import { describe, expect, it } from 'vitest'
import { getLesson } from '@runeazy/learn-content/lessons'
import { controlDefaults } from '@runeazy/learn-engine/sceneData'
import { SimEngine } from '@runeazy/learn-engine/sim/engine'
import { amdahlSpeedup, computingReadings, COMPUTING_REBUILT, COMPUTING_TOPICS, dstFailingSeeds, dstRun, gossipLimit, gossipRun, incrementSchedule, kubeSchedule, packJobs, twoPhase, type ComputingTopic } from '@runeazy/learn-engine/sim/scenarios/computing'
import { SUBJECTS } from '../src/lib/explore'

describe('completed computing subjects', () => {
  it('has no coming placeholders and all topic links resolve', () => {
    for (const id of ['distributed', 'parallel']) {
      const items = SUBJECTS.find((s) => s.id === id)!.levels.flatMap((l) => l.items)
      expect(items.every((item) => typeof item === 'string' && Boolean(getLesson(item)))).toBe(true)
    }
    for (const id of COMPUTING_TOPICS) expect(getLesson(id)?.walkthroughs.length).toBeGreaterThanOrEqual(3)
  })
  it('computes fixed-workload ceilings and endpoint cases', () => {
    expect(amdahlSpeedup(8, 0)).toBe(8)
    expect(amdahlSpeedup(8, 1)).toBe(1)
    expect(amdahlSpeedup(4, .2)).toBeCloseTo(2.5)
    expect(amdahlSpeedup(1000000, .2)).toBeLessThan(5)
  })
  it('executes unsafe and protected schedules with reproducible traces', () => {
    const unsafe = incrementSchedule(false, true, 1)
    expect(unsafe.counter).toBe(1)
    expect(incrementSchedule(false, true, 1)).toEqual(unsafe)
    expect(incrementSchedule(true, true, 1).counter).toBe(2)
    expect(incrementSchedule(false, true, 2).counter).toBe(2)
  })
  it('honors memory constraints despite free CPU and reduced node capacity', () => {
    expect(packJobs(12, 2, 8)).toEqual({ placed: 6, pending: 6, freeCPU: 12 })
    expect(packJobs(12, 2, 4).pending).toBe(0)
    expect(packJobs(12, 2, 4, 2).pending).toBe(4)
  })
  it('distinguishes quorum overlap from availability and 2PC uncertainty', () => {
    expect(computingReadings('quorums', { reads: 2, writes: 2 }, 1)).toMatchObject({ value: 1, blocked: true })
    expect(computingReadings('quorums', { reads: 1, writes: 1 })).toMatchObject({ value: 0, blocked: false })
    expect(computingReadings('two-phase-commit', { crash: true })).toMatchObject({ value: 3, aux: 'IN DOUBT' })
    expect(computingReadings('two-phase-commit', { crash: true, voteNo: true })).toMatchObject({ value: 0, aux: 'ABORT' })
  })
  it('schedules pods like NodeResourcesFit, with the numbers the lesson was generated from (tools/rollout/kube_sched.py)', () => {
    expect(kubeSchedule(6, 1000, 2, 'LeastAllocated')).toMatchObject({ pending: 0, largest: 1000, freeCpu: 3000 })
    expect(kubeSchedule(6, 1000, 2, 'LeastAllocated').pods.map((pod) => pod.node)).toEqual([1, 0, 1, 0, 1, 2])
    expect(kubeSchedule(6, 1000, 2, 'MostAllocated')).toMatchObject({ pending: 0, largest: 3000 })
    expect(kubeSchedule(6, 2500, 2, 'LeastAllocated')).toMatchObject({ pending: 4, freeCpu: 4000, largest: 2000 })
    expect(kubeSchedule(6, 1000, 4, 'LeastAllocated').pods[4].reason).toBe('0/3 nodes are available: 3 Insufficient memory.')
    expect(kubeSchedule(12, 1000, 2, 'LeastAllocated').pending).toBe(3)
  })
  it('runs two-phase commit: one no aborts all, a lost coordinator leaves participants in doubt', () => {
    expect(twoPhase(false, 'none', 30)).toMatchObject({ commit: true, inDoubt: 0, decision: 'commit' })
    expect(twoPhase(true, 'none', 30)).toMatchObject({ commit: false, inDoubt: 0 })
    expect(twoPhase(false, 'before', 30)).toMatchObject({ commit: false, inDoubt: 3, decision: 'none', locks: [30, 30, 30] })
    expect(twoPhase(false, 'after', 30)).toMatchObject({ commit: true, inDoubt: 2 })
    expect(twoPhase(true, 'before', 60).inDoubt).toBe(2)
  })
  it('replays a seeded simulation and catches the early-ack bug only with faults (tools/rollout/dst_sim.py)', () => {
    expect(dstRun(true, 'crash', 8)).toEqual(dstRun(true, 'crash', 8))
    expect(dstRun(true, 'crash', 8)).toMatchObject({ faultAt: 5, reached: false, violations: 1 })
    expect(dstRun(true, 'crash', 7).violations).toBe(0)
    expect(dstFailingSeeds(true, 'crash')).toEqual([1, 4, 6, 8, 10, 12, 14, 16, 18, 20])
    expect(dstFailingSeeds(false, 'crash')).toEqual([])
    expect(dstFailingSeeds(true, 'none')).toEqual([])
  })
  it('fulfils each experiment of the rebuilt topics through the engine', () => {
    for (const topic of Object.keys(COMPUTING_REBUILT) as ComputingTopic[]) {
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
          if (target.goes === 'above') expect(value).toBeGreaterThan(target.value!)
          if (target.goes === 'below') expect(value).toBeLessThan(target.value!)
        }
      }
    }
  })
  it('gossips like memberlist: log n rounds, a retransmit limit, and dies out only under heavy loss (tools/rollout/gossip_sim.py)', () => {
    expect(gossipLimit(5)).toBe(4)
    expect(gossipLimit(50)).toBe(8)
    expect(gossipLimit(500)).toBe(12)
    expect(gossipRun(50, 3, 0)).toMatchObject({ rounds: 5, messages: 288, informed: 50 })
    expect(gossipRun(500, 3, 0).rounds).toBe(7)
    expect(gossipRun(50, 1, 0)).toMatchObject({ rounds: 8, messages: 137 })
    expect(gossipRun(50, 3, 30).rounds).toBe(7)
    expect(gossipRun(50, 1, 60)).toMatchObject({ rounds: -1, informed: 49 })
    expect(gossipRun(5, 3, 0).learned).toEqual([0, 1, 1, 2, 1])
  })
})
