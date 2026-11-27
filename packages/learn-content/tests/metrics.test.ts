import { describe, expect, it } from 'vitest'
import { controlDefaults, isPresent } from '@runeazy/learn-engine/sceneData'
import { SimEngine } from '@runeazy/learn-engine/sim/engine'
import type { Stat } from '@runeazy/learn-engine/sim/types'
import type { Lesson, Params } from '@runeazy/learn-engine/types'
import { lessons } from '@runeazy/learn-content/lessons'
import { showsNumbers } from '@runeazy/learn-engine/lib/metrics'

/**
 * In the live system every number is shown on the part it belongs to, on the stage. A part a lesson gives no
 * number gets one from the engine: what a client sends each second, or what reaches any other part.
 */
const STEP = 1 / 30
function run(lesson: Lesson, seconds: number, failed: string[] = [], params: Params = {}) {
  const engine = new SimEngine(lesson.scene, 3)
  const input = { params: { ...controlDefaults(lesson.scene.sim), ...params }, failed, mission: null }
  for (let t = 0; t < seconds; t += STEP) engine.step(STEP, input)
  return { stats: engine.drain().stats, input }
}
const lesson = (id: string) => lessons.find((l) => l.meta.id === id)!
const of = (stats: Stat[], node: string, label: string) => stats.find((s) => s.node === node && s.label === label)

describe.each(lessons.map((l) => [l.meta.id, l] as const))('numbers on each part: %s', (_id, l) => {
  const { stats, input } = run(l, 20)
  const present = l.scene.nodes.filter((n) => isPresent(n, input.params))

  it('gives every part on the stage one to five numbers of its own', () => {
    for (const node of present) {
      const own = stats.filter((s) => s.node === node.id)
      expect(own.length, `${node.id}: numbers`).toBeGreaterThanOrEqual(1)
      expect(own.length, `${node.id}: too many rows for a label`).toBeLessThanOrEqual(5)
      for (const s of own) {
        expect(s.label.length, `${node.id}: "${s.label}" fits a label`).toBeLessThanOrEqual(26)
        expect(String(s.value).length, `${node.id}: "${s.value}" fits a label`).toBeLessThanOrEqual(30)
      }
    }
  })

  it('only names parts that are on the stage, and no number twice', () => {
    const ids = new Set(present.map((n) => n.id))
    const seen = new Set<string>()
    for (const s of stats) {
      if (s.node) expect(ids.has(s.node), `"${s.label}" is on "${s.node}"`).toBe(true)
      const key = `${s.node ?? ''}|${s.label}`
      expect(seen.has(key), `"${key}" appears twice`).toBe(false)
      seen.add(key)
    }
  })

  it('puts every number on a part: nothing is left for the top of the stage', () => {
    expect(stats.filter((s) => !s.node).map((s) => s.label)).toEqual([])
  })

  it('shows the system at work: at least one part reports a number above zero', () => {
    expect(stats.some((s) => parseFloat(String(s.value)) > 0), 'every number is zero or empty').toBe(true)
  })
})

describe('the numbers the engine counts by itself', () => {
  /** What the engine counted at a part, read the way a scenario reads it through ctx.flow. */
  const flowAt = (id: string, node: string, failed: string[] = []) => {
    const l = lesson(id)
    const engine = new SimEngine(l.scene, 3)
    const input = { params: controlDefaults(l.scene.sim), failed, mission: null }
    for (let t = 0; t < 20; t += STEP) engine.step(STEP, input)
    const flow = (engine as unknown as { flow: Map<string, { rate(now: number): number }> }).flow
    return flow.get(node)?.rate(engine.time) ?? 0
  }

  it('counts requests at a part, and not the answers that travel back through it', () => {
    // Five API calls a second reach the API server. Their answers come back through it from the database.
    expect(flowAt('apis-rest', 'api')).toBeGreaterThan(4)
    expect(flowAt('apis-rest', 'api')).toBeLessThan(6)
  })

  it('shows what each client sends', () => {
    const { stats } = run(lesson('rate-limiting'), 20)
    expect(of(stats, 'user', 'Sent / s')!.num!).toBeGreaterThan(0)
    // The bot sends far more than the person.
    expect(of(stats, 'bot', 'Sent / s')!.num!).toBeGreaterThan(of(stats, 'user', 'Sent / s')!.num! * 2)
  })

  it('counts nothing at a part that is down', () => {
    expect(flowAt('dns', 'web')).toBeGreaterThan(0)
    expect(flowAt('dns', 'web', ['web'])).toBe(0)
  })

  it('gives a part its traffic only when the lesson gives it no number of its own', () => {
    const { stats } = run(lesson('client-server'), 20)
    expect(stats.filter((s) => s.node === 'web').map((s) => s.label)).toEqual(['Answered / s', 'Turned away / s', 'Answer time', 'Busy now', 'Waiting in line'])
    expect(stats.filter((s) => s.node === 'client').map((s) => s.label)).toEqual(['Sent / s'])
  })
})

describe('where the numbers are shown', () => {
  it('puts them on the parts in Try it, where the controls are', () => {
    expect(showsNumbers({ home: false, mode: 'playground', step: 'explore' })).toBe(true)
    expect(showsNumbers({ home: false, mode: 'playground', step: 'build' })).toBe(true)
  })

  it('shows names only in the steps for reading, in a walkthrough and on the roadmap', () => {
    for (const step of ['learn', 'inside', 'real']) expect(showsNumbers({ home: false, mode: 'playground', step }), step).toBe(false)
    // The quiz is live in the new design (DESIGN.md 4, Practise): its replay runs on the stage, with the numbers.
    expect(showsNumbers({ home: false, mode: 'playground', step: 'quiz' })).toBe(true)
    expect(showsNumbers({ home: false, mode: 'walkthrough', step: 'explore' })).toBe(false)
    expect(showsNumbers({ home: true, mode: 'playground', step: 'explore' })).toBe(false)
  })
})
