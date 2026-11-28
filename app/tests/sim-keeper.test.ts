import { afterEach, describe, expect, it, vi } from 'vitest'
import { lessons } from '@runeazy/learn-content/lessons'
import { dropSimUnless, parkSim, parkedSim, takeSim } from '@runeazy/learn-engine/sim/keeper'
import { reset, store } from './support/app'

/**
 * F10: the live system keeps what you did. Within one topic the controls, the failed parts and the simulation
 * itself (its counters and caches) survive leaving Play for another step; another topic starts afresh.
 * The simulation runs in a worker, which Node does not have: these tests drive the keeper with a stand-in.
 */
const app = () => store.getState()
const caching = lessons.find((l) => l.meta.id === 'caching')!
const dns = lessons.find((l) => l.meta.id === 'dns')!

function fake() {
  const made: { dispose: ReturnType<typeof vi.fn>; live: () => boolean }[] = []
  const make = (live: () => boolean) => {
    const c = { dispose: vi.fn(), live }
    made.push(c)
    return c
  }
  return { made, make }
}

afterEach(() => {
  dropSimUnless('nothing kept')
  reset()
})

describe('the simulation is parked, not thrown away, while another step of the topic is on screen', () => {
  it('comes back as it was for the same topic and scene, paused while away', () => {
    const { made, make } = fake()
    const first = takeSim('caching', caching.scene, 1, make)
    expect(first.stale).toBe(false)
    expect(made).toHaveLength(1)
    expect(first.kept.live).toBe(true)
    // Leaving Play: parked, not disposed, and what it reports is not shown.
    parkSim(first.kept, 1)
    expect(made[0].dispose).not.toHaveBeenCalled()
    expect(made[0].live()).toBe(false)
    expect(parkedSim()).toBe(first.kept)
    // Back to Play: the same simulation, live again, nothing new made.
    const again = takeSim('caching', caching.scene, 1, make)
    expect(again.kept.client).toBe(made[0])
    expect(again.stale).toBe(false)
    expect(made).toHaveLength(1)
    expect(made[0].live()).toBe(true)
    expect(parkedSim()).toBeNull()
  })

  it('is reset when the store was reset while it was parked (Reset, a mission)', () => {
    const { made, make } = fake()
    const first = takeSim('caching', caching.scene, 1, make)
    parkSim(first.kept, 1)
    const again = takeSim('caching', caching.scene, 2, make)
    expect(again.kept.client).toBe(made[0])
    expect(again.stale).toBe(true)
  })

  it('is let go for another topic or another scene', () => {
    const { made, make } = fake()
    parkSim(takeSim('caching', caching.scene, 1, make).kept, 1)
    takeSim('dns', dns.scene, 2, make)
    expect(made[0].dispose).toHaveBeenCalledOnce()
    expect(made).toHaveLength(2)
    // The same topic with a different scene (its real system) is another simulation.
    parkSim(takeSim('caching', caching.scene, 3, make).kept, 3)
    takeSim('caching', { other: true }, 3, make)
    expect(made[2].dispose).toHaveBeenCalledOnce()
  })

  it('is let go as soon as another topic opens, and kept on the way home and back', () => {
    const { made, make } = fake()
    parkSim(takeSim('caching', caching.scene, 1, make).kept, 1)
    dropSimUnless(null)
    dropSimUnless('caching')
    expect(made[0].dispose).not.toHaveBeenCalled()
    dropSimUnless('dns')
    expect(made[0].dispose).toHaveBeenCalledOnce()
    expect(parkedSim()).toBeNull()
  })

  it('keeps one at most', () => {
    const { made, make } = fake()
    const a = takeSim('caching', caching.scene, 1, make).kept
    parkSim(a, 1)
    const b = takeSim('dns', dns.scene, 1, make).kept
    parkSim(b, 1)
    expect(made[0].dispose).toHaveBeenCalledOnce()
    expect(parkedSim()).toBe(b)
  })
})

describe('the store keeps the live system of the topic across its steps, and across a visit home', () => {
  it('does not reset the simulation when leaving Play for any step, or for home and back', () => {
    app().navigate({ lessonId: 'caching', path: 'try' })
    const key = Object.keys(app().params)[0]
    app().setParam(key, 'set by the learner')
    const epoch = app().simEpoch
    for (const path of ['learn', 'watch', 'real', 'inside', 'quiz'] as const) {
      app().navigate({ lessonId: 'caching', path })
      expect(app().simEpoch, path).toBe(epoch)
      app().navigate({ lessonId: 'caching', path: 'try' })
    }
    app().navigate({})
    app().navigate({ lessonId: 'caching', path: 'try' })
    expect(app().simEpoch).toBe(epoch)
    expect(app().params[key]).toBe('set by the learner')
    // Another topic resets it, so a simulation kept for the first one is stale.
    app().navigate({ lessonId: 'dns', path: 'try' })
    expect(app().simEpoch).toBeGreaterThan(epoch)
  })
})
