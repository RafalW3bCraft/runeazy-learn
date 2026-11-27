import { describe, expect, it } from 'vitest'
import { controlDefaults, crowdSize } from '@runeazy/learn-engine/sceneData'
import type { SceneNode } from '@runeazy/learn-engine/types'
import { lessons } from '@runeazy/learn-content/lessons'

/** One laptop cannot send a rush of requests: when the learner raises the traffic, customers are drawn as people. */
describe('customers drawn as a crowd', () => {
  const lesson = lessons.find((l) => l.meta.id === 'client-server')!
  const sim = lesson.scene.sim
  const part = (id: string) => lesson.scene.nodes.find((n) => n.id === id)!
  const at = (rps: number, node: SceneNode) => crowdSize(sim, { ...controlDefaults(sim), rps }, node)

  it('is one laptop at the starting traffic, a few people above it, a crowd near the top', () => {
    expect(at(1, part('client'))).toBe(0)
    expect(at(3, part('client'))).toBe(0) // where the slider starts
    expect(at(4, part('client'))).toBe(3)
    expect(at(7, part('client'))).toBe(3)
    expect(at(8, part('client'))).toBe(5) // halfway from 3 to 12 is 7.5
    expect(at(12, part('client'))).toBe(5)
  })

  it('leaves programs and other parts as they are', () => {
    expect(at(12, part('client3')), 'a script is not a person').toBe(0)
    expect(at(12, part('web'))).toBe(0)
    expect(crowdSize(undefined, {}, part('client'))).toBe(0)
  })

  it('starts as a laptop in every topic, and can become a crowd wherever there is a traffic slider', () => {
    for (const l of lessons) {
      const controls = l.scene.sim?.controls ?? []
      const traffic = controls.find((c) => c.key === 'rps')
      const clients = l.scene.nodes.filter((n) => n.type === 'client' && !n.walkOnly)
      for (const client of clients) {
        expect(crowdSize(l.scene.sim, controlDefaults(l.scene.sim), client), `${l.meta.id}: ${client.id} at the default`).toBe(0)
      }
      if (traffic?.type !== 'slider') continue
      expect(traffic.max, `${l.meta.id}: the traffic slider has room above its start`).toBeGreaterThan(traffic.default)
      const people = clients.filter((c) => c.tech !== 'curl' && c.tech !== 'pythonbot')
      for (const client of people) {
        expect(crowdSize(l.scene.sim, { ...controlDefaults(l.scene.sim), rps: traffic.max }, client), `${l.meta.id}: ${client.id} at full traffic`).toBe(5)
      }
    }
  })
})
