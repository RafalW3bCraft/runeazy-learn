import { describe, expect, it } from 'vitest'
import type { SceneConfig } from '@runeazy/learn-engine/types'
import { SimEngine, type EngineInput } from '@runeazy/learn-engine/sim/engine'
import { lessons } from '@runeazy/learn-content/lessons'

const lesson = (id: string) => lessons.find((l) => l.meta.id === id)!.scene

/** Run an engine for `seconds` of simulated time at 60 steps per second. */
function run(engine: SimEngine, seconds: number, input?: EngineInput) {
  for (let i = 0; i < seconds * 60; i++) engine.step(1 / 60, input)
}

describe('SimEngine', () => {
  it('moves packets through the scene and reports live numbers', () => {
    const engine = new SimEngine(lesson('load-balancer'), 7)
    run(engine, 5)
    const frame = engine.frame()
    expect(frame.count).toBeGreaterThan(0)
    expect(frame.positions.length).toBe(frame.count * 3)
    expect(frame.colors.length).toBe(frame.count * 3)
    const ui = engine.drain()
    expect(ui.stats.length).toBeGreaterThan(0)
    expect(ui.time).toBeCloseTo(5, 1)
  })

  it('draws packets at the part they are heading for, without motion, when asked for reduced motion', () => {
    const scene = lesson('load-balancer')
    const parts = scene.nodes.map((n) => `${n.pos[0]},${n.pos[2]}`)
    const engine = new SimEngine(scene, 7)
    const input: EngineInput = { params: defaults(scene), failed: [], still: true }
    run(engine, 5, input)
    const frame = engine.frame()
    let moving = 0
    for (let i = 0; i < frame.count; i++) {
      if (frame.scales[i] === 0) continue
      const at = `${frame.positions[i * 3]},${frame.positions[i * 3 + 2]}`
      if (!parts.includes(at)) moving++
    }
    expect(frame.count).toBeGreaterThan(0)
    expect(moving).toBe(0)
    // The same run without the flag has packets between parts.
    const free = new SimEngine(scene, 7)
    run(free, 5, { ...input, still: false })
    const f2 = free.frame()
    let between = 0
    for (let i = 0; i < f2.count; i++) if (!parts.includes(`${f2.positions[i * 3]},${f2.positions[i * 3 + 2]}`)) between++
    expect(between).toBeGreaterThan(0)
  })

  it('is deterministic for a given seed once a scenario uses ctx.rand()', () => {
    const snapshot = (seed: number) => {
      const engine = new SimEngine(lesson('load-balancer'), seed)
      run(engine, 8)
      return JSON.stringify(engine.drain().stats)
    }
    expect(snapshot(3)).toBe(snapshot(3))
  })

  it('keeps the number of packets bounded under heavy traffic', () => {
    const scene = lesson('load-balancer')
    const engine = new SimEngine(scene, 1)
    run(engine, 30, { params: { ...defaults(scene), rps: 12 }, failed: [] })
    expect(engine.packetCount).toBeLessThanOrEqual(400)
  })

  it('splits long steps so a slow frame behaves like several short ones', () => {
    const a = new SimEngine(lesson('load-balancer'), 5)
    const b = new SimEngine(lesson('load-balancer'), 5)
    for (let i = 0; i < 40; i++) a.step(0.25)
    for (let i = 0; i < 200; i++) b.step(0.05)
    expect(a.time).toBeCloseTo(b.time, 5)
    expect(a.packetCount).toBe(b.packetCount)
  })

  it('reset() starts over from time zero', () => {
    const engine = new SimEngine(lesson('caching'), 1)
    run(engine, 6)
    engine.reset()
    expect(engine.time).toBe(0)
    expect(engine.packetCount).toBe(0)
  })

  it('reports an unknown terminal command instead of throwing', () => {
    const engine = new SimEngine(lesson('caching'), 1)
    engine.command('no-such-command')
    expect(engine.drain().terminal.at(-1)).toEqual({ text: 'command not found: no-such-command', tone: 'err' })
  })

  it('hands log and terminal lines over exactly once', () => {
    const engine = new SimEngine(lesson('caching'), 1)
    engine.print('hello')
    expect(engine.drain().terminal).toEqual([{ text: 'hello', tone: 'info' }])
    expect(engine.drain().terminal).toEqual([])
  })

  it('sends the config only when it changes', () => {
    const engine = new SimEngine(lesson('caching'), 1)
    expect(engine.drain().config).not.toBeNull()
    expect(engine.drain().config).toBeNull()
  })
})

describe('missions', () => {
  it('ignores a mission the scenario has no check for', () => {
    const scene = lesson('caching')
    const engine = new SimEngine(scene, 1)
    run(engine, 5, { params: defaults(scene), failed: [], mission: { id: 'nope', hold: 1 } })
    expect(engine.drain().mission).toMatchObject({ id: 'nope', progress: 0, done: false })
  })
})

describe('learner code (policy)', () => {
  it('reports a factory that throws and keeps running on the built-in behaviour', () => {
    const engine = new SimEngine(lesson('load-balancer'), 1)
    const error = engine.setPolicy(() => {
      throw new Error('bad code')
    })
    expect(error).toBe('bad code')
    run(engine, 2)
    expect(engine.drain().policyActive).toBe(false)
  })

  it('rebuilds the policy on reset so learner state starts fresh', () => {
    const engine = new SimEngine(lesson('load-balancer'), 1)
    let built = 0
    engine.setPolicy(() => ({ n: ++built }))
    engine.reset()
    expect(built).toBe(2)
    expect(engine.drain().policyActive).toBe(true)
  })
})

function defaults(scene: SceneConfig) {
  return Object.fromEntries((scene.sim?.controls ?? []).map((c) => [c.key, c.default]))
}
