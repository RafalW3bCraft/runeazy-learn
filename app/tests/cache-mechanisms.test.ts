import { describe, expect, it } from 'vitest'
import { getLesson } from '@runeazy/learn-content/lessons'
import { controlDefaults } from '@runeazy/learn-engine/sceneData'
import { SimEngine } from '@runeazy/learn-engine/sim/engine'
import { SUBJECTS } from '../src/lib/explore'
import { bloomFixture, bloomPositions, CACHE_MECHANISM_TOPICS, evictionKey, evictionTrace, httpCacheTimeline } from '@runeazy/learn-engine/sim/scenarios/cacheMechanisms'

describe('cache mechanisms', () => {
  it('follows freshness, ETag revalidation and storage rules over six visits', () => {
    expect(httpCacheTimeline('max-age', 60, false)).toMatchObject({ hits: 3, originRequests: 3, notModified: 2, kib: 120, oldCopies: 0 })
    expect(httpCacheTimeline('max-age', 60, false).visits.map((visit) => visit.outcome)).toEqual(['miss', 'hit', 'revalidated', 'hit', 'revalidated', 'hit'])
    expect(httpCacheTimeline('max-age', 60, true).visits.map((visit) => visit.outcome)).toEqual(['miss', 'hit', 'changed', 'hit', 'revalidated', 'hit'])
    expect(httpCacheTimeline('max-age', 60, true)).toMatchObject({ oldCopies: 1, kib: 240 })
    expect(httpCacheTimeline('max-age', 180, true)).toMatchObject({ oldCopies: 5, originRequests: 1 })
    expect(httpCacheTimeline('max-age', 0, false).hits).toBe(0)
  })
  it('stores no-cache responses for validation, never stores no-store, and renames hashed assets', () => {
    expect(httpCacheTimeline('no-cache', 60, false)).toMatchObject({ hits: 0, originRequests: 6, notModified: 5, kib: 120 })
    expect(httpCacheTimeline('no-store', 60, false)).toMatchObject({ hits: 0, originRequests: 6, notModified: 0, kib: 720 })
    const hashed = httpCacheTimeline('immutable', 60, true)
    expect(hashed).toMatchObject({ oldCopies: 0, originRequests: 2, hits: 4 })
    expect(hashed.visits[1].url).not.toBe(hashed.visits[0].url)
  })
  it('executes the documented bit-array example and distinguishes positives from membership', () => {
    const bloom = bloomFixture(16, 3, 8)
    expect(bloom.bits.join('')).toBe('0111011111111111')
    expect(bloomPositions('item-0', 3, 16)).toEqual([3, 15, 5])
    expect(bloom.probes.find((probe) => probe.key === 'absent-0')?.positive).toBe(true)
    expect(bloom.probes.find((probe) => probe.key === 'absent-3')?.positive).toBe(false)
    expect(bloom.falsePositives).toBe(25)
    expect(bloomFixture(64, 3, 8).falsePositives).toBe(0)
    expect(bloomFixture(64, 3, 16).falsePositives).toBe(4)
  })
  it('preserves every inserted member across the supported filter configurations', () => {
    for (const bits of [8, 16, 64, 128]) for (const hashes of [1, 3, 6]) for (const members of [1, 8, 24]) {
      const bloom = bloomFixture(bits, hashes, members)
      expect(bloom.falseNegatives).toBe(0)
      expect(bloom.bits).toHaveLength(bits)
      expect(bloom.bits.every((bit) => bit === 0 || bit === 1)).toBe(true)
      for (const key of bloom.inserted) expect(bloomPositions(key, hashes, bits).every((position) => bloom.bits[position] === 1)).toBe(true)
    }
  })
  it('compares the same scan example with recency, resident frequency and admission', () => {
    const lru = evictionTrace('lru', 3, 8)
    const lfu = evictionTrace('lfu', 3, 8)
    const tiny = evictionTrace('tinylfu', 3, 8)
    expect([lru.hits, lfu.hits, tiny.hits]).toEqual([5, 7, 8])
    expect(lru.trace[6]).toMatchObject({ key: 'scan-0', victim: 'a', action: 'replace' })
    expect(lfu.trace[6]).toMatchObject({ key: 'scan-0', victim: 'c', action: 'replace' })
    expect(tiny.trace[6]).toMatchObject({ key: 'scan-0', victim: 'a', action: 'reject admission', estimate: 1, victimEstimate: 3, resident: ['a', 'b', 'c'] })
    expect(tiny.misses).toBe(11)
  })
  it('refuses writes under noeviction and names the Redis keys of the trace', () => {
    const full = evictionTrace('noeviction', 3, 8)
    expect(full).toMatchObject({ hits: 8, misses: 11 })
    expect(full.trace.filter((event) => event.action === 'oom')).toHaveLength(8)
    expect(full.trace[6]).toMatchObject({ key: 'scan-0', action: 'oom', victim: '', resident: ['a', 'b', 'c'] })
    expect(full.trace.every((event) => event.action !== 'replace')).toBe(true)
    expect(evictionTrace('lru', 5, 8).hits).toBe(5)
    expect(evictionTrace('lfu', 2, 8).hits).toBe(6)
    expect(['a', 'b', 'c', 'scan-0', 'scan-31'].map(evictionKey)).toEqual(['p:7', 'p:12', 'p:31', 'p:500', 'p:531'])
  })
  it('bounds residency and frequency counters while aging the sketch', () => {
    for (const policy of ['lru', 'lfu', 'tinylfu'] as const) for (const capacity of [2, 3, 5]) for (const scan of [0, 8, 32]) {
      const cache = evictionTrace(policy, capacity, scan)
      expect(cache.hits + cache.misses).toBe(cache.trace.length)
      for (const event of cache.trace) {
        expect(event.resident.length).toBeLessThanOrEqual(capacity)
        expect(new Set(event.resident).size).toBe(event.resident.length)
        if (event.action === 'reject admission') expect(event.estimate).toBeLessThanOrEqual(event.victimEstimate)
      }
      expect(cache.sketch.flat().every((count) => count >= 0 && count <= 15)).toBe(true)
      expect(cache.ages).toBe(scan === 32 ? 1 : 0)
    }
  })
  it('completes the Cache map and fulfills each experiment through the engine', () => {
    const cache = SUBJECTS.find((subject) => subject.id === 'system-design')!.levels.find((level) => level.name === 'Cache')!
    expect(cache.items.every((item) => typeof item === 'string' && Boolean(getLesson(item)))).toBe(true)
    for (const id of CACHE_MECHANISM_TOPICS) {
      expect(cache.items).toContain(id)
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
