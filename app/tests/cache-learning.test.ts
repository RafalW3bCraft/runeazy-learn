import { describe, expect, it } from 'vitest'
import { getLesson } from '@runeazy/learn-content/lessons'
import { COURSE } from '../src/lib/course'
import { SOFTWARE } from '../src/lib/software'
import { SimEngine } from '@runeazy/learn-engine/sim/engine'
import { controlDefaults } from '@runeazy/learn-engine/sceneData'
import { CACHE_LEARNING_TOPICS, type CacheLearningTopic } from '@runeazy/learn-engine/sim/scenarios/cacheLearningTopics'
import { cacheHashSlot, cacheLearningReading, parseCacheCommands, rehashCacheFixture, RESP_COUNTER, rewriteCacheLog, skiplistFixture } from '@runeazy/learn-engine/sim/scenarios/cacheLearning'
import { k8scapiOutcome } from '@runeazy/learn-engine/sim/scenarios/k8cCapi'
import { k8spoolOutcome } from '@runeazy/learn-engine/sim/scenarios/k8cPools'
import { k8shostOutcome } from '@runeazy/learn-engine/sim/scenarios/k8cHosted'
import { k8sctlOutcome } from '@runeazy/learn-engine/sim/scenarios/k8cControl'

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
  it('raises NOSPACE when the whole etcd file reaches the quota, and only defrag plus disarm brings writes back (etcd v3.6 quota.go, Gardener etcd.go)', () => {
    const base = { burst: 5, quota: 8, defrag: false }
    // 1 GiB live + 5 GiB burst = a 6 GiB file; after deletes and compaction 1 GiB is in use, 5 GiB free inside the file
    expect(k8sctlOutcome(base)).toMatchObject({ stored: 5, refused: 0, peak: 6, peakPct: 75, alert: 'none', db: 6, inUse: 1, free: 5, alarm: false, writes: 'accepted', nightly: 'runs in the window' })
    // etcd's default 2 GiB quota: the file is full after 1 GiB, NOSPACE stays after compaction
    expect(k8sctlOutcome({ ...base, quota: 2 })).toMatchObject({ stored: 1, refused: 4, db: 2, free: 1, alarm: true, alarmNow: true, writes: 'refused: NOSPACE', alert: 'DbSizeLimitCrossed' })
    // defragment one member at a time and disarm: the file shrinks to the data in use and writes return
    expect(k8sctlOutcome({ ...base, quota: 2, defrag: true })).toMatchObject({ db: 1, free: 0, alarmNow: false, writes: 'accepted', serving: '2 of 3 while one defrags', quorumKept: true })
    // even 8 GiB fills: 1 GiB refused; Gardener warns above 80% and goes critical above 95%
    expect(k8sctlOutcome({ ...base, burst: 8, defrag: true })).toMatchObject({ stored: 7, refused: 1, peakPct: 100, alert: 'DbSizeLimitCrossed' })
    expect(k8sctlOutcome({ ...base, burst: 6 })).toMatchObject({ peakPct: 88, alert: 'DbSizeLimitApproaching', alarm: false })
    expect(k8sctlOutcome({ ...base, burst: 6, quota: 4 })).toMatchObject({ db: 4, refused: 3 })
    expect(k8sctlOutcome({ ...base, burst: 1 })).toMatchObject({ db: 2, nightly: 'skipped: small, little free' })
  })
  it('places shoot control planes by failure tolerance and counts the API servers a seed node or zone takes down (Gardener HA docs)', () => {
    const base = { tolerance: 'node', fault: 'zone', shoots: 96 } as const
    // node: 3 etcd members on 3 nodes of one zone; the zone takes all three
    expect(k8shostOutcome(base)).toMatchObject({ down: 32, hit: 32, etcdLost: 3, podsPerShoot: 10, podsTotal: 960, zonesRequired: 1 })
    expect(k8shostOutcome({ ...base, fault: 'node' })).toMatchObject({ down: 0, hit: 8, etcdLost: 1 })
    // no failure tolerance: etcd 1, kube-apiserver 2, controllers 1 each
    expect(k8shostOutcome({ ...base, tolerance: 'none', fault: 'node' })).toMatchObject({ down: 8, podsPerShoot: 5, podsTotal: 480, downUntil: 'etcd runs on another node' })
    expect(k8shostOutcome({ ...base, tolerance: 'none' })).toMatchObject({ down: 32, downUntil: 'zone C is back' })
    // zone: one member per zone, a seed with 3 zones
    expect(k8shostOutcome({ ...base, tolerance: 'zone' })).toMatchObject({ down: 0, hit: 96, etcdLost: 1, zonesRequired: 3, podsTotal: 960 })
    expect(k8shostOutcome({ tolerance: 'none', fault: 'node', shoots: 192 })).toMatchObject({ down: 16, capacityLeft: 8 })
    expect(k8shostOutcome({ ...base, fault: 'none' })).toMatchObject({ down: 0, hit: 0, podsLost: 0 })
  })
  it('caps surge nodes by quota, fails without quota or maxUnavailable and leaves Pods Pending with fixed capacity (GKE node upgrade strategies)', () => {
    const base = { surge: 1, unavailable: 0, quota: 1 }
    expect(k8spoolOutcome(base)).toMatchObject({ status: 'done', surgeVms: 1, parallel: 1, rounds: 6, minutes: 60, fewestNodes: 6, mostNodes: 7, pending: 0 })
    // maxSurge is capped by the extra VMs the quota allows
    expect(k8spoolOutcome({ ...base, surge: 3 })).toMatchObject({ surgeVms: 1, capped: true, parallel: 1, minutes: 60 })
    expect(k8spoolOutcome({ ...base, surge: 3, quota: 6 })).toMatchObject({ surgeVms: 3, parallel: 3, minutes: 20, mostNodes: 9 })
    // no room and maxUnavailable 0: the upgrade fails and is retried; both settings 0 is rejected
    expect(k8spoolOutcome({ ...base, surge: 3, quota: 0 })).toMatchObject({ status: 'no-quota', parallel: 0, minutes: null, upgraded: 0 })
    expect(k8spoolOutcome({ surge: 0, unavailable: 0, quota: 6 })).toMatchObject({ status: 'invalid', parallel: 0 })
    // fixed capacity: a node down at a time, its Pods Pending; surge + unavailable at once
    expect(k8spoolOutcome({ ...base, surge: 3, quota: 0, unavailable: 1 })).toMatchObject({ parallel: 1, fewestNodes: 5, pending: 4, minutes: 60 })
    expect(k8spoolOutcome({ surge: 3, unavailable: 1, quota: 2 })).toMatchObject({ surgeVms: 2, parallel: 3, rounds: 2, pending: 4, evictedAtOnce: 12 })
  })
  it('replaces unhealthy Machines only within unhealthyLessThanOrEqualTo, rounded down (Cluster API MachineHealthCheck)', () => {
    const base = { fault: 'one' as const, max: 100, machines: 10 }
    // one stopped kubelet: Unknown at 50 s, flagged 600 s later, replaced at the default 100%
    expect(k8scapiOutcome(base)).toMatchObject({ unhealthy: 1, limit: 10, allowed: true, remediationsAllowed: 9, replaced: 1, runningDeleted: 0, flaggedAt: 650 })
    // the API server is unreachable: every Node Unknown; 100% deletes every running Machine
    expect(k8scapiOutcome({ ...base, fault: 'api' })).toMatchObject({ unhealthy: 10, allowed: true, replaced: 10, runningDeleted: 10, servingAfter: 10 })
    // 20% of 10 is 2: short-circuited, nothing deleted
    expect(k8scapiOutcome({ ...base, fault: 'api', max: 20 })).toMatchObject({ limit: 2, allowed: false, remediationsAllowed: 0, replaced: 0, runningDeleted: 0 })
    // a host with 3 VMs: blocked at 2, allowed at 20% of 15 = 3; the book's 40% of 25 = 10 and 40% of 6 = 2
    expect(k8scapiOutcome({ ...base, fault: 'host', max: 20 })).toMatchObject({ unhealthy: 3, replaced: 0, servingAfter: 7 })
    expect(k8scapiOutcome({ ...base, fault: 'host', max: 20, machines: 15 })).toMatchObject({ limit: 3, allowed: true, replaced: 3, servingAfter: 15 })
    expect(k8scapiOutcome({ ...base, max: 40, machines: 25 }).limit).toBe(10)
    expect(k8scapiOutcome({ ...base, max: 40, machines: 6 }).limit).toBe(2)
    expect(k8scapiOutcome({ ...base, max: 0 })).toMatchObject({ allowed: false, replaced: 0 })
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
