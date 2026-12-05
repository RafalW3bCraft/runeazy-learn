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
import { pgtenantOutcome } from '@runeazy/learn-engine/sim/scenarios/pgcTenancy'
import { pglabOutcome } from '@runeazy/learn-engine/sim/scenarios/pgcLabs'
import { pgmeterOutcome } from '@runeazy/learn-engine/sim/scenarios/pgcMetering'
import { pgmonOutcome } from '@runeazy/learn-engine/sim/scenarios/pgcMonitor'
import { pgsecOutcome } from '@runeazy/learn-engine/sim/scenarios/pgcSecurity'
import { pgstorageOutcome } from '@runeazy/learn-engine/sim/scenarios/pgcStorage'
import { pgnoisyOutcome } from '@runeazy/learn-engine/sim/scenarios/pgcNoisy'
import { pgupgradeOutcome } from '@runeazy/learn-engine/sim/scenarios/pgcUpgrade'
import { pgbackupOutcome } from '@runeazy/learn-engine/sim/scenarios/pgcBackup'
import { pghaOutcome } from '@runeazy/learn-engine/sim/scenarios/pgcPatroni'
import { pgpoolOutcome } from '@runeazy/learn-engine/sim/scenarios/pgcPooling'
import { pgprovOutcome } from '@runeazy/learn-engine/sim/scenarios/pgcProvision'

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
  it('builds one CloudNativePG Cluster per request only when the retry reuses its name (cluster_controller.go, Kubernetes generateName)', () => {
    const base = { naming: 'generate', instances: 3, timeout: 60 } as const
    expect(pgprovOutcome(base)).toMatchObject({ ready: 120, calls: 3, clusters: 3, ok: false, ran: 180, orphans: 3, pods: 9 })
    expect(pgprovOutcome({ ...base, naming: 'fixed' })).toMatchObject({ calls: 2, clusters: 1, ok: true, ran: 120, orphans: 0, handedOver: 'db-req-7f3a' })
    expect(pgprovOutcome({ ...base, instances: 1 })).toMatchObject({ ready: 60, calls: 1, clusters: 1, orphans: 0 })
    expect(pgprovOutcome({ ...base, naming: 'fixed', timeout: 30 })).toMatchObject({ calls: 3, clusters: 1, ok: false, ran: 90, orphans: 0, handedOver: null })
    expect(pgprovOutcome({ ...base, instances: 2 }).orphans).toBe(3)
    expect(pgprovOutcome({ ...base, timeout: 120 })).toMatchObject({ calls: 1, orphans: 0 })
  })
  it('pools 600 clients onto 60 server connections, refuses direct ones past 443 and leaks a plain SET (Neon, PgBouncer docs)', () => {
    const base = { instances: 600, endpoint: 'pooled', context: 'local' } as const
    expect(pgpoolOutcome(base)).toMatchObject({ server: 60, refused: 0, slotsLeft: 383, atRisk: 0, poolerClients: 600, migration: 'connects' })
    expect(pgpoolOutcome({ ...base, endpoint: 'direct' })).toMatchObject({ server: 443, refused: 157, slotsLeft: 0, migration: 'refused' })
    expect(pgpoolOutcome({ ...base, context: 'session' })).toMatchObject({ server: 60, atRisk: 600 })
    expect(pgpoolOutcome({ instances: 400, endpoint: 'direct', context: 'session' })).toMatchObject({ server: 400, refused: 0, slotsLeft: 43, atRisk: 0 })
    expect(pgpoolOutcome({ ...base, instances: 850 }).server).toBe(85)
  })
  it('fails over when the leader key expires, keeps lagging replicas out and loses no commit in synchronous_mode (Patroni ha.py, config.py)', () => {
    const base = { sync: false, lag: 0.5, ttl: 30 }
    expect(pghaOutcome(base)).toMatchObject({ eligible: true, promoted: 'pg2', lost: 128, down: 33, loopWait: 10, retryTimeout: 10 })
    // a replica is out only when it is more than maximum_lag_on_failover (1048576 bytes) behind
    expect(pghaOutcome({ ...base, lag: 1 })).toMatchObject({ eligible: true, lost: 256 })
    expect(pghaOutcome({ ...base, lag: 1.5 })).toMatchObject({ eligible: false, promoted: null, lost: 0, down: null, atRisk: 384 })
    expect(pghaOutcome({ ...base, lag: 1.5, sync: true })).toMatchObject({ eligible: true, lost: 0, down: 33 })
    // loop_wait + 2 * retry_timeout <= ttl: loop_wait is lowered first, then retry_timeout
    expect(pghaOutcome({ ...base, ttl: 25 })).toMatchObject({ loopWait: 5, retryTimeout: 10, down: 28 })
    expect(pghaOutcome({ ...base, ttl: 20, sync: true })).toMatchObject({ loopWait: 1, retryTimeout: 9, down: 23, lost: 0 })
  })
  it('keeps full backups by count, bounds unarchived WAL with archive_timeout and replays WAL since the newest backup (pgBackRest 2.60, PostgreSQL 19 docs 19.5)', () => {
    const base = { schedule: 'incr', keep: 2, timeout: 60 } as const
    expect(pgbackupOutcome(base)).toMatchObject({ restoreMin: 22, windowDays: 7, repoGb: 798, lossMin: 1, walFiles: 2256, backups: 28, forkOk: true })
    // one full kept: Sunday's full expires last week, so a fork to Friday fails
    expect(pgbackupOutcome({ ...base, keep: 1 })).toMatchObject({ windowDays: 0, repoGb: 399, forkOk: false })
    expect(pgbackupOutcome({ ...base, schedule: 'weekly' })).toMatchObject({ restoreMin: 181, repoGb: 694, windowDays: 7 })
    expect(pgbackupOutcome({ ...base, timeout: 0 })).toMatchObject({ lossMin: 30, walFiles: 1560, repoGb: 645 })
    expect(pgbackupOutcome({ ...base, timeout: 300 })).toMatchObject({ lossMin: 5, walFiles: 1680 })
    expect(pgbackupOutcome({ ...base, schedule: 'daily' })).toMatchObject({ windowDays: 1, restoreMin: 34, repoGb: 271, forkOk: false })
    expect(pgbackupOutcome({ ...base, schedule: 'daily', keep: 3 })).toMatchObject({ windowDays: 2, forkOk: true })
  })
  it('stops writes for the copy, burns the way back with --link, and needs sequences set for a logical switchover (pg_upgrade, 29.9 Restrictions)', () => {
    const base = { method: 'copy', size: 500, seqs: false } as const
    expect(pgupgradeOutcome(base)).toMatchObject({ downtime: 1370, copied: 500, rollbackOk: true, failed: 0 })
    expect(pgupgradeOutcome({ ...base, size: 2000 }).downtime).toBe(5120)
    expect([500, 2000].map((size) => pgupgradeOutcome({ ...base, method: 'link', size }).downtime)).toEqual([120, 120])
    expect(pgupgradeOutcome({ ...base, method: 'link' })).toMatchObject({ copied: 0, rollbackOk: false })
    expect(pgupgradeOutcome({ ...base, method: 'logical' })).toMatchObject({ downtime: 5, failed: 3000, nextId: 1, totalMin: 83 })
    expect(pgupgradeOutcome({ ...base, method: 'logical', seqs: true })).toMatchObject({ downtime: 6, failed: 0, nextId: 48_000_001, rollbackOk: true })
  })
  it('lets leaked connections of one role fill the shared slots, and caps them with CONNECTION LIMIT (miscinit.c, postinit.c)', () => {
    const base = { leak: 1, limit: -1, timeout: false }
    expect(pgnoisyOutcome(base)).toMatchObject({ heldA: 70, heldB: 13, heldC: 14, refusedB: 7, causeB: 'reserved', used: 97 })
    expect(pgnoisyOutcome({ ...base, limit: 20 })).toMatchObject({ heldA: 20, refusedA: 50, causeA: 'role', refusedB: 0, used: 60 })
    expect(pgnoisyOutcome({ ...base, limit: 10 })).toMatchObject({ heldB: 10, refusedB: 10, causeB: 'role', used: 30 })
    expect(pgnoisyOutcome({ ...base, limit: 40 })).toMatchObject({ heldA: 40, refusedB: 0, used: 80 })
    expect(pgnoisyOutcome({ ...base, timeout: true })).toMatchObject({ heldA: 11, leakedOpen: 1, refusedB: 0, used: 51 })
    // over 97 the leaking role itself meets the superuser-reserved slots
    expect(pgnoisyOutcome({ ...base, leak: 1.5 })).toMatchObject({ heldA: 97, refusedA: 3, causeA: 'reserved', refusedB: 20 })
    expect(pgnoisyOutcome({ ...base, leak: 0 })).toMatchObject({ heldA: 10, refusedB: 0, used: 50, suFree: 3 })
  })
  it('keeps WAL for an unread slot until the volume fills, and autoscaling only delays it (RDS storage autoscaling, slot.c)', () => {
    const base = { hours: 12, autoscale: false, cap: -1 }
    expect(pgstorageOutcome(base)).toMatchObject({ allocated: 200, retained: 24, free: 16, hoursToFull: 8, walStatus: 'extended', status: 'available' })
    expect(pgstorageOutcome({ ...base, hours: 24 })).toMatchObject({ retained: 40, free: 0, hoursToFull: 0, status: 'storage-full' })
    expect(pgstorageOutcome({ ...base, hours: 24, autoscale: true })).toMatchObject({ allocated: 242, free: 34, hoursToFull: 46, scaled: 2 })
    expect(pgstorageOutcome({ ...base, hours: 30, autoscale: true })).toMatchObject({ allocated: 267, retained: 60, free: 47 })
    expect(pgstorageOutcome({ ...base, hours: 72, autoscale: true })).toMatchObject({ allocated: 300, retained: 140, free: 0, scaled: 5, status: 'storage-full' })
    expect(pgstorageOutcome({ ...base, hours: 24, autoscale: true }).events.map((e) => e.to)).toEqual([220, 242, 267, 294, 300])
    // a cap below the free space gives up the slot; one above it does not save the disk
    expect(pgstorageOutcome({ ...base, hours: 24, cap: 32 })).toMatchObject({ retained: 0, free: 40, walStatus: 'lost', hoursToFull: null, lostAt: 16 })
    expect(pgstorageOutcome({ ...base, hours: 12, cap: 32 }).safeWal).toBe(8)
    expect(pgstorageOutcome({ ...base, hours: 24, cap: 64 })).toMatchObject({ status: 'storage-full', fullAt: 20 })
    expect(pgstorageOutcome({ ...base, hours: 72, autoscale: true, cap: 64 })).toMatchObject({ allocated: 267, walStatus: 'lost', free: 107 })
  })
  it('verifies the server only with verify-ca or verify-full, and judges only the last hop in pg_hba.conf (libpq 32.19, auth.c)', () => {
    const base = { mode: 'require', enforce: true, attacker: 'none' } as const
    expect(pgsecOutcome(base)).toMatchObject({ kind: 'ok', exposed: 0, failed: 0, attempts: 1, check: 'not checked' })
    expect(pgsecOutcome({ ...base, attacker: 'publicca' })).toMatchObject({ kind: 'mitm', exposed: 600, failed: 0 })
    expect(pgsecOutcome({ ...base, attacker: 'publicca', mode: 'verify-ca' })).toMatchObject({ kind: 'mitm', exposed: 600 })
    expect(pgsecOutcome({ ...base, attacker: 'selfsigned', mode: 'verify-ca' })).toMatchObject({ kind: 'certfail', exposed: 0, failed: 600 })
    expect(pgsecOutcome({ ...base, attacker: 'publicca', mode: 'verify-full' })).toMatchObject({ kind: 'namefail', exposed: 0, failed: 600 })
    // hostssl only: plaintext matches no line; allow retries with SSL
    expect(pgsecOutcome({ ...base, mode: 'disable' })).toMatchObject({ kind: 'hba', failed: 600, line: 'none, no encryption' })
    expect(pgsecOutcome({ ...base, mode: 'allow' })).toMatchObject({ kind: 'ok', attempts: 2, encrypted: true })
    expect(pgsecOutcome({ ...base, mode: 'disable', enforce: false })).toMatchObject({ kind: 'plaintext', line: 'line 2, host' })
    // the relay's own TLS connection passes hostssl, so enforcement does not protect a weak client
    for (const mode of ['disable', 'allow', 'prefer', 'require'] as const) for (const enforce of [true, false]) {
      expect(pgsecOutcome({ mode, enforce, attacker: 'selfsigned' }).exposed).toBe(600)
    }
  })
  it('keys pg_stat_statements by database and discards the least-executed entries when full (pg_stat_statements.c, F.34)', () => {
    const base = { tenants: 16, max: 5000, group: 'statement' } as const
    expect(pgmonOutcome(base)).toMatchObject({ needed: 4000, kept: 4000, dealloc: 0, counted: 100, reportSeenS: 48, rank: 1, found: true })
    expect(pgmonOutcome({ ...base, tenants: 32 })).toMatchObject({ needed: 8000, kept: 5000, dropped: 3000, dealloc: 305, counted: 28, reportSeenS: 13, rank: 1601, found: false })
    expect(pgmonOutcome({ ...base, tenants: 32, max: 10000 })).toMatchObject({ kept: 8000, dealloc: 0, counted: 100, found: true, warn: false })
    expect(pgmonOutcome({ ...base, tenants: 32, max: 10000, group: 'server' })).toMatchObject({ found: false, serverMean: 0.56, usualMean: 0.56 })
    expect(pgmonOutcome({ ...base, group: 'database' })).toMatchObject({ found: false, shopMean: 0.58 })
    expect([24, 26].map((tenants) => pgmonOutcome({ ...base, tenants }).found)).toEqual([true, false])
    expect(pgmonOutcome({ ...base, max: 20000 }).warn).toBe(true)
  })
  it('meters a Neon compute in CU-hours and storage in GB-months (Neon plans, scale to zero, usage calculations)', () => {
    const base = { min: 0.25, stz: 'on', days: 1 } as const
    expect(pgmeterOutcome(base)).toMatchObject({ cuHours: 496.65, running: 250.58, wakeups: 31, historyGbMonth: 4, computeUsd: 52.64, billUsd: 60.44 })
    // a health check every 60 s resets the 300 s idle timer: never suspended
    expect(pgmeterOutcome({ ...base, stz: 'pinged' })).toMatchObject({ cuHours: 620, running: 744, wakeups: 0, checksPerDay: 1440 })
    expect(pgmeterOutcome({ ...base, stz: 'off', min: 2 })).toMatchObject({ cuHours: 1488, computeUsd: 157.73 })
    expect(pgmeterOutcome({ ...base, stz: 'off', min: 1 }).cuHours).toBe(992)
    expect(pgmeterOutcome({ ...base, min: 2, days: 7 })).toMatchObject({ cuHours: 501.17, historyGbMonth: 28, billUsd: 65.72 })
    expect(pgmeterOutcome({ ...base, min: 4 }).cuHours).toBe(1002.33)
    expect(pgmeterOutcome({ ...base, days: 0 }).reach).toBe('none')
  })
  it('copies, templates or branches a lab seed and expires labs from creation (CREATE DATABASE, Neon branching and branch expiration)', () => {
    const base = { method: 'restore', size: 20, expiry: 'none' } as const
    expect(pglabOutcome(base)).toMatchObject({ ready: 400, perLab: 20.05, classGb: 601.5, lost: 0, left: 30, leftGb: 601.5 })
    expect(pglabOutcome({ ...base, method: 'template' })).toMatchObject({ ready: 80, perLab: 20.05, copied: 20 })
    expect(pglabOutcome({ ...base, method: 'branch' })).toMatchObject({ ready: 1, perLab: 0.05, classGb: 1.5, copied: 0, left: 30 })
    // a branch takes the same time whatever the seed size; the copies grow with it
    expect([1, 50].map((size) => pglabOutcome({ ...base, method: 'branch', size }).ready)).toEqual([1, 1])
    expect(pglabOutcome({ ...base, method: 'template', size: 45 }).ready).toBe(180)
    // a 1-hour expiry ends a 90-minute class early; 1 day clears every lab without that
    expect(pglabOutcome({ ...base, method: 'branch', expiry: '1h' })).toMatchObject({ lost: 30, left: 0 })
    expect(pglabOutcome({ ...base, expiry: '1d' })).toMatchObject({ lost: 0, left: 0, leftGb: 0 })
  })
  it('applies a tenant policy unless RLS is off, the owner is not forced or the role has BYPASSRLS (rls.c, PostgreSQL 19 docs 5.10)', () => {
    const base = { iso: 'rls', role: 'app', force: false } as const
    expect(pgtenantOutcome(base)).toMatchObject({ seen: 200, other: 0, forged: 0, applied: true, pools: 1, needed: 20, refused: 0 })
    expect(pgtenantOutcome({ ...base, role: 'owner' })).toMatchObject({ seen: 10000, other: 9800, forged: 1, bypass: 'owner' })
    expect(pgtenantOutcome({ ...base, role: 'owner', force: true })).toMatchObject({ other: 0, forged: 0, applied: true })
    expect(pgtenantOutcome({ ...base, role: 'bypass', force: true })).toMatchObject({ other: 9800, forged: 1, bypass: 'BYPASSRLS' })
    // FORCE does nothing on a table without row security enabled
    expect(pgtenantOutcome({ ...base, iso: 'off', force: true })).toMatchObject({ other: 9800, forged: 1 })
    for (const role of ['app', 'owner', 'bypass'] as const) {
      expect(pgtenantOutcome({ iso: 'db', role, force: false })).toMatchObject({ other: 0, forged: 0, pools: 50, needed: 250, refused: 153 })
    }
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
