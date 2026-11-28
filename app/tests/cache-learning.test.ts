import { describe, expect, it } from 'vitest'
import { getLesson } from '@runeazy/learn-content/lessons'
import { COURSE } from '../src/lib/course'
import { SOFTWARE } from '../src/lib/software'
import { SimEngine } from '@runeazy/learn-engine/sim/engine'
import { controlDefaults } from '@runeazy/learn-engine/sceneData'
import { CACHE_LEARNING_TOPICS, type CacheLearningTopic } from '@runeazy/learn-engine/sim/scenarios/cacheLearningTopics'
import { cacheHashSlot, cacheLearningReading, parseCacheCommands, rehashCacheFixture, RESP_COUNTER, rewriteCacheLog, skiplistFixture } from '@runeazy/learn-engine/sim/scenarios/cacheLearning'

const topic = (family: string) => Object.entries(CACHE_LEARNING_TOPICS).find(([, value]) => value === family)![0] as CacheLearningTopic

describe('Redis and Valkey learning examples', () => {
  it('matches known CRC16 slot vectors and the first nonempty tag rule', () => {
    expect(cacheHashSlot('123456789')).toBe(0x31c3)
    expect(cacheHashSlot('foo')).toBe(12182)
    expect(cacheHashSlot('bar')).toBe(5061)
    expect(cacheHashSlot('{foo}:bar')).toBe(cacheHashSlot('foo'))
    expect(cacheHashSlot('prefix{foo}suffix')).toBe(cacheHashSlot('foo'))
    expect(cacheHashSlot('{foo}{bar}')).toBe(cacheHashSlot('foo'))
    expect(cacheHashSlot('{}{foo}')).not.toBe(cacheHashSlot('foo'))
    expect(cacheHashSlot('no-closing{foo')).toBeGreaterThanOrEqual(0)
    expect(cacheHashSlot('用户:{七}')).toBeLessThan(16384)
  })
  it('buffers every fragmented command prefix and separates pipelined frames', () => {
    for (let bytes = 0; bytes < RESP_COUNTER.length; bytes++) {
      const prefix = RESP_COUNTER.slice(0, bytes)
      expect(parseCacheCommands(prefix), `prefix ${bytes}`).toEqual({ commands: [], remainder: prefix })
    }
    expect(parseCacheCommands(RESP_COUNTER)).toEqual({ commands: [['INCR', 'counter']], remainder: '' })
    expect(parseCacheCommands(RESP_COUNTER + RESP_COUNTER.slice(0, 12))).toEqual({ commands: [['INCR', 'counter']], remainder: RESP_COUNTER.slice(0, 12) })
    expect(parseCacheCommands(RESP_COUNTER + RESP_COUNTER).commands).toHaveLength(2)
    expect(() => parseCacheCommands('*2\r\n$4\r\nINCRxx')).toThrow('terminator')
    expect(() => parseCacheCommands('*-1\r\n')).toThrow('argument count')
  })
  it('keeps every key findable throughout incremental rehash', () => {
    for (let moved = 0; moved <= 4; moved++) {
      const tables = rehashCacheFixture(moved)
      expect(tables.remaining).toBe(8 - 2 * moved)
      const keys = [...tables.old.flat(), ...tables.next.flat()]
      expect(new Set(keys).size).toBe(8)
      for (let index = 0; index < 8; index++) expect(tables.lookup(index)).toBe(true)
    }
  })
  it('traverses fixed skiplist towers and preserves state when compacting a write log', () => {
    expect(skiplistFixture(13)).toMatchObject({ traversed: 3, found: true })
    expect(skiplistFixture(15)).toMatchObject({ traversed: 4, found: true })
    expect(skiplistFixture(16)).toMatchObject({ traversed: 1, found: true })
    for (let repeats = 1; repeats <= 8; repeats++) {
      const log = rewriteCacheLog(repeats)
      expect(log.compact).toHaveLength(2)
      expect(log.replay(log.compact)).toEqual(log.replay(log.original))
      expect(log.replay(log.compact)).toEqual({ x: repeats, y: 1 })
    }
  })
  it('distinguishes acknowledgment, ownership-safe release and optimistic conflict checks', () => {
    expect(cacheLearningReading(topic('streams'), { claim: true, ack: false }).value).toBe(1)
    expect(cacheLearningReading(topic('streams'), { claim: true, ack: true }).value).toBe(0)
    expect(cacheLearningReading(topic('locks'), { safe: true, successor: true }).value).toBe(1)
    expect(cacheLearningReading(topic('locks'), { safe: false, successor: true }).value).toBe(0)
    expect(cacheLearningReading(topic('watch'), { watch: true, concurrent: true }).value).toBe(1)
    expect(cacheLearningReading(topic('watch'), { watch: false, concurrent: true }).detail).toContain('Stale write')
  })
  it('enforces expiry, eviction eligibility and persistence history boundaries', () => {
    expect(cacheLearningReading(topic('expiry'), {}).value).toBe(2)
    expect(cacheLearningReading(topic('expiry'), { read: true }).value).toBe(1)
    expect(cacheLearningReading(topic('expiry'), { budget: 3 }).value).toBe(0)
    expect(cacheLearningReading(topic('eviction'), { policy: 'volatile-ttl', ttl: false }).value).toBe(0)
    expect(cacheLearningReading(topic('eviction'), { policy: 'volatile-ttl', ttl: true }).value).toBe(1)
    expect(cacheLearningReading(topic('manifest'), {}).value).toBe(2)
    expect(cacheLearningReading(topic('manifest'), { orphan: true }).value).toBe(99)
    expect(cacheLearningReading(topic('manifest'), { missing: true }).value).toBe(0)
    expect(cacheLearningReading(topic('backlog'), { last: 60, sameId: true }).value).toBe(0)
    expect(cacheLearningReading(topic('backlog'), { last: 50, sameId: true }).value).toBe(1)
    expect(cacheLearningReading(topic('backlog'), { last: 100, sameId: false }).value).toBe(1)
  })
  it('separates control-plane quorum, hosting blast radius and node-pool capacity', () => {
    expect(cacheLearningReading(topic('k8s-control'), { failed: 2, api: true }).value).toBe(0)
    expect(cacheLearningReading(topic('k8s-control'), { failed: 1, api: true }).value).toBe(1)
    expect(cacheLearningReading(topic('k8s-control'), { failed: 0, api: false }).value).toBe(0)
    expect(cacheLearningReading(topic('k8s-hosted'), { shared: true, failed: true }).value).toBe(2)
    expect(cacheLearningReading(topic('k8s-hosted'), { shared: false, failed: true }).value).toBe(1)
    expect(cacheLearningReading(topic('k8s-pool'), { desired: 6, capacity: 6 }).value).toBe(1)
    expect(cacheLearningReading(topic('k8s-api'), { stable: true }).value).toBe(0)
    expect(cacheLearningReading(topic('k8s-api'), { stable: false }).value).toBe(1)
  })
  it('opens every Redis/Valkey track and the Kubernetes provisioning module', () => {
    const redis = SOFTWARE.find((product) => product.id === 'redis')!
    for (const track of ['use', 'inside', 'cloud']) {
      const items = redis.page.levels.filter((level) => level.track === track).flatMap((level) => level.items)
      expect(items.every((item) => typeof item === 'string' && Boolean(getLesson(item)))).toBe(true)
    }
    const kube = SOFTWARE.find((product) => product.id === 'kubernetes')!.page.levels.find((level) => level.track === 'cloud' && level.name === 'Clusters on demand')!
    expect(kube.items).toHaveLength(4)
    expect(kube.items.every((item) => typeof item === 'string' && Boolean(getLesson(item)))).toBe(true)
  })
  it('fulfills every new experiment through the registered simulation engine', () => {
    for (const id of Object.keys(CACHE_LEARNING_TOPICS) as CacheLearningTopic[]) {
      const lesson = getLesson(id)!
      expect(COURSE.filter((entry) => entry.id === id)).toHaveLength(1)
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
