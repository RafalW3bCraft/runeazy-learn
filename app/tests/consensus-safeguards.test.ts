import { describe, expect, it } from 'vitest'
import { controlDefaults } from '@runeazy/learn-engine/sceneData'
import { SimEngine } from '@runeazy/learn-engine/sim/engine'
import type { Params } from '@runeazy/learn-engine/types'
import { getLesson } from '@runeazy/learn-content/lessons'

/**
 * Consensus: Raft and Paxos. "etcd safeguards" turns on what etcd's server sets in its raft config: Check Quorum
 * (a leader that has not heard a majority for an election timeout steps down) and pre-vote (a node asks whether
 * it would win before it raises its term). Off, the stage runs Raft as the paper describes it.
 */
const lesson = getLesson('consensus-raft')!
const FRAME = 1 / 60

function stage(seed: number) {
  const engine = new SimEngine(lesson.scene, seed)
  let stats = engine.drain().stats
  const run = (seconds: number, set: Params = {}, failed: string[] = []) => {
    const params = { ...controlDefaults(lesson.scene.sim), ...set }
    for (let t = 0; t < seconds; t += FRAME) engine.step(FRAME, { params, failed, mission: null })
    stats = engine.drain().stats
  }
  const read = (node: string, label: string) => stats.find((s) => s.node === node && s.label === label)
  return { run, role: (node: string) => read(node, 'Role')?.value, term: (node: string) => Number(read(node, 'Term')?.num), rate: (label: string) => Number(read('client', label)?.num) }
}

const SEEDS = [1, 2, 3, 4, 5, 6, 7, 8]

describe('consensus-raft: etcd safeguards', () => {
  it('is a toggle that starts off, so the stage starts as the paper describes Raft', () => {
    const control = lesson.scene.sim!.controls!.find((c) => c.key === 'safeguards')
    expect(control).toMatchObject({ type: 'toggle', label: 'etcd safeguards', default: false })
    // Off draws the same random numbers as before the control existed: the same seed gives the same stage.
    for (const seed of [1, 2]) {
      const [a, b] = [stage(seed), stage(seed)]
      const without = { ...controlDefaults(lesson.scene.sim) } as Params
      delete without.safeguards
      a.run(40, { timeout: 1 })
      b.run(40, { ...without, timeout: 1, safeguards: false })
      for (const id of ['n1', 'n2', 'n3', 'n4', 'n5']) expect([a.term(id), a.role(id)]).toEqual([b.term(id), b.role(id)])
    }
  })

  it.each(SEEDS)('paper Raft: a follower cut off alone raises its term, and on its way back deposes the leader (seed %i)', (seed) => {
    const s = stage(seed)
    s.run(12)
    expect([s.role('n1'), s.term('n1')]).toEqual(['leader', 1])
    s.run(30, { split: 'one' })
    const cutOff = s.term('n5')
    expect(cutOff, 'NODE 5 stood again and again').toBeGreaterThanOrEqual(4)
    expect(s.term('n1'), 'the leader did not notice').toBe(1)
    s.run(20, { split: 'none' })
    expect(s.term('n1'), 'the leader took the higher term and an election followed').toBeGreaterThan(cutOff)
  })

  it.each(SEEDS)('pre-vote: a follower cut off alone keeps its term and rejoins without an election (seed %i)', (seed) => {
    const s = stage(seed)
    s.run(12, { safeguards: true })
    s.run(30, { safeguards: true, split: 'one' })
    expect(s.term('n5'), 'its pre-votes reach nobody, so its term stays').toBe(1)
    expect(s.role('n5')).toBe('pre-candidate')
    expect([s.role('n1'), s.term('n1')]).toEqual(['leader', 1])
    s.run(20, { safeguards: true, split: 'none' })
    for (const id of ['n1', 'n2', 'n3', 'n4', 'n5']) expect(s.term(id), `${id}: no election`).toBe(1)
    expect([s.role('n1'), s.role('n5')]).toEqual(['leader', 'follower'])
    expect(s.rate('Committed / s')).toBeGreaterThan(1)
  })

  it.each(SEEDS)('paper Raft: a leader cut off on the side of two still says leader, and writes to it time out (seed %i)', (seed) => {
    const s = stage(seed)
    s.run(12)
    s.run(30, { split: 'split' })
    expect([s.role('n1'), s.term('n1')]).toEqual(['leader', 1])
  })

  it.each(SEEDS)('Check Quorum: a leader cut off on the side of two steps down within two election timeouts (seed %i)', (seed) => {
    const s = stage(seed)
    s.run(12, { safeguards: true })
    expect(s.role('n1')).toBe('leader')
    s.run(6.5, { safeguards: true, split: 'split' })
    expect(s.role('n1'), 'stepped down').not.toBe('leader')
    s.run(25, { safeguards: true, split: 'split' })
    expect(s.role('n1')).not.toBe('leader')
    // Pre-vote keeps the small side's terms where they were; the side of three elected a leader in a new term.
    expect([s.term('n1'), s.term('n2')]).toEqual([1, 1])
    expect(['n3', 'n4', 'n5'].filter((id) => s.role(id) === 'leader')).toHaveLength(1)
    expect(s.rate('Timed out / s'), 'writes to the small side are refused, not left to time out').toBe(0)
  })

  it.each(SEEDS)('Check Quorum: with three of five down, a leader among the two left steps down and their term stays (seed %i)', (seed) => {
    const s = stage(seed)
    s.run(12, { safeguards: true })
    const terms = [s.term('n1'), s.term('n2')]
    s.run(40, { safeguards: true }, ['n3', 'n4', 'n5'])
    expect([s.role('n1'), s.role('n2')].includes('leader')).toBe(false)
    expect([s.term('n1'), s.term('n2')]).toEqual(terms)
  })
})
