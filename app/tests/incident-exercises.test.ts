import { describe, expect, it } from 'vitest'
import { canary, kafka, queue } from '../src/ui/incidents/exercises'
import { safeDeploys } from '@runeazy/learn-engine/sim/scenarios/safeDeploys'
import { COLORS } from '@runeazy/learn-engine/sim/types'
import { SimEngine } from '@runeazy/learn-engine/sim/engine'
import { getLesson } from '@runeazy/learn-content/lessons'

describe('operational decisions in the three incidents', () => {
  it('drains only the headroom and never completes unavailable queue jobs', () => {
    const held = queue.advance(queue.initial, 'two')
    expect(held.waiting).toBe(60)
    expect(queue.advance(held, 'one').waiting).toBe(80)
    const first = queue.advance(held, 'three')
    expect(first).toMatchObject({ waiting: 40, completed: 60 })
    expect(queue.verify(first).recovered).toBe(false)
    const empty = queue.advance(queue.advance(first, 'three'), 'three')
    expect(queue.verify(empty).recovered).toBe(true)
    expect(queue.verify(queue.advance(empty, 'two')).recovered).toBe(true)
    expect(queue.advance(empty, 'three')).toMatchObject({ waiting: 0, completed: 40 })
  })

  it('keeps one owner per partition and caps commits at the log end', () => {
    const extra = kafka.advance(kafka.initial, 'member')
    expect(extra.idle).toBe(1)
    expect(kafka.rows(extra)).toEqual([['P0', 150, 240, 90], ['P1', 115, 115, 0], ['P2', 100, 100, 0]])
    expect(kafka.verify(extra).recovered).toBe(false)
    const faster = kafka.advance(extra, 'handler')
    expect(kafka.rows(faster)[0]).toEqual(['P0', 270, 320, 50])
    const caught = kafka.advance(kafka.advance(faster, 'handler'), 'handler')
    expect(kafka.rows(caught)[0]).toEqual(['P0', 480, 480, 0])
    expect(kafka.verify(caught).recovered).toBe(true)
  })

  it('distinguishes diluted site errors, late replies and a verified rollback', () => {
    expect(canary.rows(canary.initial).map((r) => r[3])).toEqual(['0%', '40%', '4%'])
    const expanded = canary.advance(canary.initial, 'expand')
    expect(expanded.errors).toBe(20)
    const late = canary.advance(expanded, 'abort')
    expect(late).toMatchObject({ weight: 0, canary: 2, errors: 1 })
    expect(canary.verify(late).recovered).toBe(false)
    const clean = canary.advance(late, 'abort')
    expect(canary.rows(clean)[1]).toEqual(['v42', 0, 0, 'No sample'])
    expect(canary.verify(clean).recovered).toBe(true)
  })

  it('the live Spike adds queue arrivals and displays the increased offered rate', () => {
    const scene = getLesson('message-queues')!.scene
    const steady = new SimEngine(scene, 7)
    const burst = new SimEngine(scene, 7)
    burst.spike()
    burst.step(1)
    steady.step(1)
    expect(burst.drain().stats.find((s) => s.label === 'Incoming vs capacity')?.value).toMatch(/^10 /)
    for (let i = 0; i < 12; i++) { steady.step(1); burst.step(1) }
    const depth = (engine: SimEngine) => engine.drain().stats.find((s) => s.label === 'Jobs waiting in queue')!.num!
    expect(depth(burst)).toBeGreaterThan(depth(steady))
  })
})

it('waits for comparable live samples, respects the exact gate boundary and supports full cutover', () => {
  const scene = getLesson('safe-deploys')!.scene
  const params = { canary: 10, bug: true, auto: true }
  const ctx = { scene, params, failed: new Set<string>(), time: 1, traffic: 1, flow: () => 0, rand: () => 0.5, emit() {}, log() {}, print() {} }
  const state = safeDeploys.init(scene, params)
  safeDeploys.tick(state, ctx, 0)
  function probe() {
    safeDeploys.onReturn!(state, { hops: ['controller', 'new'], color: COLORS.sync, meta: { kind: 'check', v: 'new', generation: state.generation } }, ctx)
  }
  const replies = (n: number, failures: number) => Array.from({ length: n }, (_, i) => ({ t: ctx.time, bad: i < failures }))
  state.seen.new = replies(10, 4)
  probe()
  expect(state.rolledBackAfter).toBeNull()
  state.seen.old = replies(10, 1)
  state.seen.new = replies(2, 2)
  probe()
  expect(state.rolledBackAfter).toBeNull()
  state.seen.new = replies(10, 2)
  probe()
  expect(state.verdict).toBe('within error gate')
  state.seen.new = replies(10, 3)
  probe()
  expect(state.rolledBackAfter).not.toBeNull()
  params.canary = 100
  safeDeploys.tick(state, ctx, 0)
  state.seen.new = replies(10, 3)
  probe()
  expect(state.rolledBackAfter).not.toBeNull()
})
