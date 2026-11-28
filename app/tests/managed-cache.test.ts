import { describe, expect, it } from 'vitest'
import { getLesson } from '@runeazy/learn-content/lessons'
import { SOFTWARE } from '../src/lib/software'
import { controlDefaults } from '@runeazy/learn-engine/sceneData'
import { SimEngine } from '@runeazy/learn-engine/sim/engine'
import { MANAGED_CACHE_TOPICS, type ManagedCacheTopic } from '@runeazy/learn-engine/sim/scenarios/managedCacheTopics'
import { managedCacheReading, migratingSlot } from '@runeazy/learn-engine/sim/scenarios/managedCache'

const topic = (family: string) => Object.entries(MANAGED_CACHE_TOPICS).find(([, value]) => value === family)![0] as ManagedCacheTopic

describe('managed cache cloud track', () => {
  it('requires a majority separately from the down-detection quorum', () => {
    expect(managedCacheReading(topic('sentinel'), { votes: 2, eligible: true })).toMatchObject({ value: 0, detail: 'Down quorum; no majority' })
    expect(managedCacheReading(topic('sentinel'), { votes: 3, eligible: true }).value).toBe(1)
    expect(managedCacheReading(topic('sentinel'), { votes: 5, eligible: false }).value).toBe(0)
  })
  it('keeps one logical owner per migrated key and distinguishes temporary redirects', () => {
    for (let moved = 0; moved <= 3; moved++) {
      const slot = migratingSlot(moved)
      expect(new Set(slot.map((key) => key.key)).size).toBe(3)
      expect(slot.filter((key) => key.owner === 'destination')).toHaveLength(moved)
      expect(slot.filter((key) => key.owner === 'source')).toHaveLength(3 - moved)
      for (const key of slot.filter((key) => key.owner === 'destination')) expect(key.redirect).toBe(moved === 3 ? 'MOVED' : 'ASK')
    }
  })
  it('accounts for overhead and changed pages beyond the counted cache memory', () => {
    expect(managedCacheReading(topic('memory'), {}).value).toBe(12)
    expect(managedCacheReading(topic('memory'), { dirty: 8 }).value).toBe(0)
    expect(managedCacheReading(topic('memory'), { dirty: 20, limit: 96 }).value).toBe(0)
  })
  it('denies reserved configuration and refuses to publish an invalid restore', () => {
    expect(managedCacheReading(topic('settings'), { unsafe: true, guard: true }).value).toBe(0)
    expect(managedCacheReading(topic('settings'), { unsafe: false, guard: true }).value).toBe(1)
    expect(managedCacheReading(topic('backup'), { valid: false, snapshot: 6 }).value).toBe(0)
    expect(managedCacheReading(topic('backup'), { valid: true, snapshot: 4 }).value).toBe(4)
  })
  it('distinguishes missing observations from a measured zero hit rate', () => {
    expect(managedCacheReading(topic('monitor'), { hits: 0, misses: 0 })).toMatchObject({ available: false, detail: 'No samples: rate unavailable' })
    expect(managedCacheReading(topic('monitor'), { hits: 0, misses: 4 })).toMatchObject({ value: 0, available: true })
    const lesson = getLesson(topic('monitor'))!
    const engine = new SimEngine(lesson.scene, 7)
    engine.step(.05, { params: { ...controlDefaults(lesson.scene.sim), hits: 0, misses: 0 }, failed: [], mission: null })
    expect(engine.drain().stats.find((stat) => stat.label === 'Cache hit percent')).toMatchObject({ value: 'No samples' })
  })
  it('opens every cloud-track item and verifies every new lesson experiment through the engine', () => {
    const items = SOFTWARE.find((product) => product.id === 'redis')!.page.levels.filter((level) => level.track === 'cloud').flatMap((level) => level.items)
    expect(items).toHaveLength(13)
    expect(items.every((item) => typeof item === 'string' && Boolean(getLesson(item)))).toBe(true)
    for (const id of Object.keys(MANAGED_CACHE_TOPICS) as ManagedCacheTopic[]) {
      const lesson = getLesson(id)!
      expect(lesson.walkthroughs).toHaveLength(3)
      expect(lesson.quiz).toHaveLength(3)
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
