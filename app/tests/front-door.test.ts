import { describe, expect, it } from 'vitest'
import { getLesson } from '@runeazy/learn-content/lessons'
import { controlDefaults } from '@runeazy/learn-engine/sceneData'
import { SimEngine } from '@runeazy/learn-engine/sim/engine'
import { SUBJECTS } from '../src/lib/explore'
import { drainPlan, flagAssignments, FRONT_DOOR_TOPICS, proxyRequests, sessionReads, signedRequestDecision } from '@runeazy/learn-engine/sim/scenarios/frontDoor'

describe('front-door operations', () => {
  it('distinguishes path replacement, application 404s and upstream failures', () => {
    expect(proxyRequests(true, true).map((request) => request.status)).toEqual([200, 200, 200, 200])
    expect(proxyRequests(true, true)[0].forwarded).toBe('/orders')
    expect(proxyRequests(false, true)[0]).toMatchObject({ forwarded: '/api/orders', status: 404 })
    expect(proxyRequests(false, true).map((request) => request.status)).toEqual([404, 404, 200, 200])
    expect(proxyRequests(true, false).map((request) => request.status)).toEqual([502, 502, 200, 200])
    expect(proxyRequests(true, true, new Set(['assets']))[2].status).toBe(502)
    expect(proxyRequests(true, true)[2].forwarded).toBe('/shop-assets/app.js')
  })
  it('routes session reads independently from whether their state is available', () => {
    expect(sessionReads(false, false, false).map((read) => read.target)).toEqual(['web2', 'web3', 'web1', 'web2', 'web3', 'web1'])
    expect(sessionReads(false, false, false).filter((read) => !read.found)).toHaveLength(4)
    expect(sessionReads(true, false, false).every((read) => read.found)).toBe(true)
    expect(sessionReads(true, false, true).every((read) => !read.found)).toBe(true)
    expect(sessionReads(true, true, true).every((read) => read.found)).toBe(true)
    expect(sessionReads(true, true, false, new Set(['web1', 'web2', 'web3'])).every((read) => !read.found)).toBe(true)
    expect(sessionReads(true, true, true, new Set(['redis'])).every((read) => !read.found)).toBe(true)
  })
  it('checks signature outcomes, inclusive freshness boundaries, replay and permission separately', () => {
    expect(signedRequestDecision(true, true, 300, false, true).accepted).toBe(true)
    expect(signedRequestDecision(true, true, 0, false, true).accepted).toBe(true)
    expect(signedRequestDecision(false, true, 120, false, true).status).toContain('key revoked')
    expect(signedRequestDecision(true, false, 120, false, true).status).toContain('signature mismatch')
    expect(signedRequestDecision(true, true, 301, false, true).accepted).toBe(false)
    expect(signedRequestDecision(true, true, -1, false, true).accepted).toBe(false)
    expect(signedRequestDecision(true, true, 120, true, true).status).toContain('nonce')
    expect(signedRequestDecision(true, true, 120, false, false).status).toContain('403')
  })
  it('accounts for in-flight work, endpoint propagation, preStop and the grace period at shutdown', () => {
    expect(drainPlan(5, 0, 2)).toMatchObject({ refused: 2, killed: 1, failed: 3 })
    expect(drainPlan(5, 3, 2)).toMatchObject({ refused: 0, killed: 1, failed: 1 })
    expect(drainPlan(10, 3, 2).failed).toBe(0)
    expect(drainPlan(10, 0, 0).failed).toBe(0)
    expect(drainPlan(10, 1, 3).jobs.filter((job) => job.outcome === 'refused').map((job) => job.arrival)).toEqual([2, 3])
    expect(drainPlan(3, 6, 2)).toMatchObject({ sigterm: 3, killed: 3, completed: 3 })
    expect(drainPlan(1, 0, 0)).toMatchObject({ killed: 3, completed: 1 })
  })
  it('keeps deterministic cohorts stable as the threshold expands and honors the off override', () => {
    const small = flagAssignments(25, false, false)
    const large = flagAssignments(50, false, false)
    expect(small.enabled).toBe(24)
    expect(large.enabled).toBe(47)
    expect(small.switched).toBe(0)
    expect(flagAssignments(25, false, false)).toEqual(small)
    for (const [index, enabled] of small.first.entries()) if (enabled) expect(large.first[index]).toBe(true)
    expect(flagAssignments(100, false, false).enabled).toBe(100)
    expect(flagAssignments(0, false, false).enabled).toBe(0)
    expect(flagAssignments(100, true, false).enabled).toBe(0)
    expect(flagAssignments(25, false, true).switched).toBe(35)
    expect(flagAssignments(30, false, false).enabled).toBe(27)
  })
  it('opens every front-door topic and fulfills its experiments through the normal engine', () => {
    const door = SUBJECTS.find((subject) => subject.id === 'system-design')!.levels.find((level) => level.name === 'The front door')!
    expect(door.items.every((item) => typeof item === 'string' && Boolean(getLesson(item)))).toBe(true)
    for (const id of FRONT_DOOR_TOPICS) {
      const lesson = getLesson(id)!
      expect(door.items).toContain(id)
      for (const [i, experiment] of lesson.experiments!.entries()) {
        const setup = lesson.tries![i]![0]
        const params = { ...controlDefaults(lesson.scene.sim), ...('set' in setup ? setup.set : {}) }
        const engine = new SimEngine(lesson.scene, 7)
        for (let tick = 0; tick < 400; tick++) engine.step(.05, { params, failed: [], mission: null })
        const stats = engine.drain().stats
        for (const target of experiment.expect ?? []) {
          const value = stats.find((stat) => stat.label === target.stat)?.num
          expect(value, `${id} experiment ${i}`).toBeDefined()
          if (target.goes === 'zero') expect(value).toBe(0)
          if (target.goes === 'above') expect(value).toBeGreaterThan(target.value!)
          if (target.goes === 'below') expect(value).toBeLessThan(target.value!)
        }
      }
    }
  })
  it('restarts a drain workload when its controls change', () => {
    const lesson = getLesson('graceful-shutdown')!
    const engine = new SimEngine(lesson.scene, 7)
    const params = controlDefaults(lesson.scene.sim)
    for (let tick = 0; tick < 200; tick++) engine.step(.05, { params, failed: [], mission: null })
    let stats = engine.drain().stats
    expect(stats.find((stat) => stat.label === 'Failed requests')?.num).toBe(3)
    expect(stats.find((stat) => stat.label === 'Pod phase')?.value).toBe('killed')
    expect(stats.find((stat) => stat.label === 'Completed requests')?.num).toBe(3)
    engine.step(.05, { params: { ...params, grace: 10, preStop: 3 }, failed: [], mission: null })
    stats = engine.drain().stats
    expect(stats.find((stat) => stat.label === 'Pod phase')?.value).toBe('running')
    expect(stats.find((stat) => stat.label === 'Completed requests')?.num).toBe(0)
    expect(stats.find((stat) => stat.label === 'Failed requests')?.num).toBe(0)
  })
})
