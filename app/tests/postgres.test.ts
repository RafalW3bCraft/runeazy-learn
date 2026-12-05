import { describe, expect, it } from 'vitest'
import { getLesson } from '@runeazy/learn-content/lessons'
import { controlDefaults } from '@runeazy/learn-engine/sceneData'
import { SimEngine } from '@runeazy/learn-engine/sim/engine'
import { SOFTWARE } from '../src/lib/software'
import { COURSE } from '../src/lib/course'
import { POSTGRES_TOPICS, type PostgresTopic } from '@runeazy/learn-engine/sim/scenarios/postgresTopics'
import { migrationRun, pageScans, postgresReading, treeLookup, waitCycle } from '@runeazy/learn-engine/sim/scenarios/postgres'
import { pitrOutcome, walFile } from '@runeazy/learn-engine/sim/scenarios/pitr'
import { mvccOutcome } from '@runeazy/learn-engine/sim/scenarios/mvcc'

const topic = (family: string) => Object.entries(POSTGRES_TOPICS).find(([, value]) => value === family)![0] as PostgresTopic

describe('PostgreSQL execution examples', () => {
  it('traverses actual page ranges and accounts for repeated buffer accesses', () => {
    expect(treeLookup(32, 4)).toMatchObject({ visited: 3, key: 16 })
    expect(treeLookup(128, 4).visited).toBe(4)
    expect(treeLookup(32, 16).visited).toBe(2)
    expect(pageScans(200, 128, 2)).toMatchObject({ pages: 4, tuplesPerPage: 61, reads: 8 })
    expect(pageScans(200, 128, 4).reads).toBe(4)
    expect(pageScans(200, 512, 2)).toMatchObject({ pages: 14, reads: 28 })
  })
  it('checks transaction status as well as the simplified snapshot boundary', () => {
    for (const snapshot of [3, 6, 8, 10, 12]) {
      expect(postgresReading(topic('visibility'), { snapshot, committed: false }).value).toBe(1)
      expect(postgresReading(topic('visibility'), { snapshot, committed: true }).value).toBe(snapshot > 8 ? 2 : 1)
    }
  })
  it('requires a physical replay base and continuous WAL through the target', () => {
    for (const target of [4, 8, 12]) for (const archive of [4, 8, 12]) for (const physical of [true, false]) {
      expect(postgresReading(topic('backup'), { target, archive, physical }).value).toBe(Number(physical && archive >= target))
    }
  })
  it('bounds leases by clients, pool size and server budget', () => {
    for (const clients of [1, 20, 40]) for (const pool of [1, 10, 30]) for (const limit of [1, 10, 30]) {
      expect(postgresReading(topic('pool'), { clients, pool, limit }).value).toBe(clients - Math.min(clients, pool, limit))
    }
  })
  it('detects a cycle and breaks it by ordering or victim removal', () => {
    expect(waitCycle(true, false).cycle).toBe(true)
    expect(waitCycle(false, false).cycle).toBe(false)
    expect(waitCycle(true, true).cycle).toBe(false)
  })
  it('guards replacement promotion and distinguishes an unfenced former primary fault', () => {
    for (const oldStopped of [true, false]) for (const ready of [true, false]) for (const promote of [true, false]) {
      expect(postgresReading(topic('upgrade'), { oldStopped, ready, promote }).value).toBe(Number(!oldStopped) + Number(oldStopped && ready && promote))
    }
    expect(postgresReading(topic('ha'), { dcs: false, oldAlive: false, fence: true }).value).toBe(0)
    expect(postgresReading(topic('ha'), { dcs: true, oldAlive: true, fence: false }).value).toBe(2)
    expect(postgresReading(topic('ha'), { dcs: true, oldAlive: true, fence: true }).value).toBe(1)
  })
  it('reconciles retries without orphaning a duplicate host', () => {
    expect(postgresReading(topic('provision'), {}).value).toBe(1)
    expect(postgresReading(topic('provision'), { idempotent: true }).value).toBe(0)
    expect(postgresReading(topic('provision'), { compensate: true }).value).toBe(0)
  })
  it('keeps snapshot retention, tenant scope, storage layers and lab leases observable', () => {
    expect(postgresReading(topic('vacuum'), { oldest: 6 }).value).toBe(5)
    expect(postgresReading(topic('vacuum'), { oldest: 14 }).value).toBe(12)
    expect(postgresReading(topic('vacuum'), { oldest: 14, run: false }).value).toBe(0)
    expect(postgresReading(topic('tenant'), {}).value).toBe(0)
    expect(postgresReading(topic('tenant'), { enforce: false }).value).toBe(2)
    expect(postgresReading(topic('storage'), { volume: 20 }).value).toBe(2)
    expect(postgresReading(topic('storage'), { volume: 20, filesystem: 20 }).value).toBe(12)
    expect(postgresReading(topic('storage'), { volume: 10, filesystem: 30 }).value).toBe(2)
    expect(postgresReading(topic('labs'), { age: 60, ttl: 60, lease: false }).value).toBe(0)
    expect(postgresReading(topic('labs'), { age: 120, lease: true }).value).toBe(1)
  })
  it('queues queries behind a waiting ALTER and bounds it with lock_timeout (tools/rollout/pg_migration.py)', () => {
    expect(migrationRun('alter', 30, 0)).toMatchObject({ stalled: 250, worst: 25, attempts: 1, done: 30 })
    expect(migrationRun('alter', 30, 2)).toMatchObject({ stalled: 80, worst: 2, attempts: 5, done: 33 })
    expect(migrationRun('alter', 30, 5)).toMatchObject({ stalled: 150, attempts: 3 })
    expect(migrationRun('alter', 0, 0).stalled).toBe(0)
    expect(migrationRun('index', 30, 0)).toMatchObject({ stalled: 100, done: 25 })
    expect(migrationRun('concurrent', 30, 0)).toMatchObject({ stalled: 0, done: 45 })
  })
  it('replays a base backup to a recovery target, and stops at a WAL gap (xlogrecovery.c, PostgreSQL 19 docs 25.3)', () => {
    const base = { source: 'basebackup', hours: 12, target: 'before', gap: false } as const
    expect(pitrOutcome(base)).toMatchObject({ kind: 'paused', lost: 0, segments: 1201, minutes: 16 })
    expect(pitrOutcome({ ...base, target: 'latest' })).toMatchObject({ kind: 'replayed', lost: 2_400_000 })
    expect(pitrOutcome({ ...base, gap: true })).toMatchObject({ kind: 'fatal', lost: 2700, segments: 750 })
    expect(pitrOutcome({ ...base, gap: true, target: 'latest' })).toMatchObject({ kind: 'gap', lost: 2700 })
    // a gap before the base backup is never read
    expect(pitrOutcome({ ...base, hours: 4, gap: true })).toMatchObject({ kind: 'paused', lost: 0, segments: 401 })
    expect(pitrOutcome({ ...base, source: 'dump' })).toMatchObject({ kind: 'dump', lost: 7200, segments: 0, minutes: 120 })
    expect([1, 24].map((hours) => pitrOutcome({ ...base, hours }).minutes)).toEqual([9, 24])
    expect(walFile(0x4b12)).toBe('000000010000004B00000012')
  })
  it('picks row versions by snapshot and keeps dead ones behind an old xmin (heapam_visibility.c, snapmgr.c)', () => {
    expect(mvccOutcome({ iso: 'rc', orders: 3, open: false })).toMatchObject({ second: 497, versions: 4, removed: 3, kept: 0, cutoff: 1003, snapshot: '1003:1003:' })
    expect(mvccOutcome({ iso: 'rr', orders: 3, open: false })).toMatchObject({ second: 500, removed: 0, kept: 3, cutoff: 1000, remain: 4, age: 3, snapshot: '1000:1000:' })
    expect(mvccOutcome({ iso: 'rc', orders: 3, open: true })).toMatchObject({ second: 497, versions: 5, removed: 3, remain: 1, age: 1 })
    expect(mvccOutcome({ iso: 'rr', orders: 60, open: false })).toMatchObject({ second: 500, kept: 60, remain: 61 })
    expect(mvccOutcome({ iso: 'rc', orders: 12, open: true }).second).toBe(488)
  })
  it('makes every PostgreSQL product track openable with full lessons', () => {
    const page = SOFTWARE.find((product) => product.id === 'postgresql')!.page
    for (const track of ['use', 'inside', 'cloud']) {
      const items = page.levels.filter((level) => level.track === track).flatMap((level) => level.items)
      expect(items.length).toBeGreaterThan(0)
      expect(items.every((item) => typeof item === 'string' && Boolean(getLesson(item)))).toBe(true)
    }
    for (const id of Object.keys(POSTGRES_TOPICS) as PostgresTopic[]) {
      const lesson = getLesson(id)!
      expect(COURSE.filter((entry) => entry.id === id)).toHaveLength(1)
      expect(lesson.quiz).toHaveLength(3)
      expect(lesson.walkthroughs).toHaveLength(3)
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
