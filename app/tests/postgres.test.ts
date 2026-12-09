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
import { pgrecoveryOutcome } from '@runeazy/learn-engine/sim/scenarios/pgiRecovery'
import { pglogicalOutcome } from '@runeazy/learn-engine/sim/scenarios/pgiLogical'
import { pgstreamOutcome } from '@runeazy/learn-engine/sim/scenarios/pgiStream'
import { pgexecOutcome } from '@runeazy/learn-engine/sim/scenarios/pgiExecutor'
import { pgstatsOutcome } from '@runeazy/learn-engine/sim/scenarios/pgiStats'
import { pgplannerOutcome, pgplannerProblems } from '@runeazy/learn-engine/sim/scenarios/pgiPlanner'
import { pglocksOutcome } from '@runeazy/learn-engine/sim/scenarios/pgiLocks'
import { pgvacuumOutcome } from '@runeazy/learn-engine/sim/scenarios/pgiVacuum'
import { pgwalOutcome } from '@runeazy/learn-engine/sim/scenarios/pgiWal'
import { pgtupleOutcome } from '@runeazy/learn-engine/sim/scenarios/pgiTuple'
import { pgbtreeOutcome } from '@runeazy/learn-engine/sim/scenarios/pgiBtree'
import { pgbuffersOutcome } from '@runeazy/learn-engine/sim/scenarios/pgiBuffers'
import { pgpartitionOutcome } from '@runeazy/learn-engine/sim/scenarios/pguPartition'
import { pgprocOutcome } from '@runeazy/learn-engine/sim/scenarios/pgiProcess'
import { pgreplicaOutcome } from '@runeazy/learn-engine/sim/scenarios/pguReplica'
import { pgexplainOutcome } from '@runeazy/learn-engine/sim/scenarios/pguExplain'
import { pgbouncerOutcome } from '@runeazy/learn-engine/sim/scenarios/pguBouncer'
import { pgstatOutcome } from '@runeazy/learn-engine/sim/scenarios/pguStatements'
import { pgtypesOutcome } from '@runeazy/learn-engine/sim/scenarios/pguTypes'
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
  it('keeps snapshot retention observable', () => {
    expect(postgresReading(topic('vacuum'), { oldest: 6 }).value).toBe(5)
    expect(postgresReading(topic('vacuum'), { oldest: 14 }).value).toBe(12)
    expect(postgresReading(topic('vacuum'), { oldest: 14, run: false }).value).toBe(0)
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
  it('lets a NULL through a CHECK, refuses duplicates and orphans only with UNIQUE and a foreign key, and indexes ? only with jsonb_ops (execMain.c, jsonb_gin.c, 8.14)', () => {
    const base = { type: 'jsonb', rules: 'check', opclass: 'jsonb_path_ops' } as const
    expect(pgtypesOutcome(base)).toMatchObject({ stored: 7, rejected: 1, bad: 3, nullAmount: 1, orphans: 1, duplicates: 1, ginKeys: 14, served: 1, failing: 0, pairs: 2 })
    expect(pgtypesOutcome({ ...base, rules: 'notnull' })).toMatchObject({ stored: 6, bad: 2, nullAmount: 0 })
    expect(pgtypesOutcome({ ...base, rules: 'all' })).toMatchObject({ stored: 4, rejected: 4, bad: 0, orphans: 0, duplicates: 0, ginKeys: 8 })
    expect(pgtypesOutcome({ ...base, rules: 'none' })).toMatchObject({ stored: 8, bad: 4 })
    // jsonb_ops indexes every key and value, so it also serves ?
    expect(pgtypesOutcome({ ...base, rules: 'all', opclass: 'jsonb_ops' })).toMatchObject({ ginKeys: 16, served: 2 })
    // json keeps the text with both pairs, has no @> or ? and no GIN operator class
    expect(pgtypesOutcome({ ...base, rules: 'all', type: 'json' })).toMatchObject({ pairs: 3, channel: 'app', indexBuilt: false, ginKeys: 0, served: 0, failing: 2 })
  })
  it('groups statements by queryid and ranks them by total, mean or calls, with nested rows only under track = all (pg_stat_statements.c, F.32)', () => {
    const base = { rank: 'total', n: 25, track: 'top' } as const
    expect(pgstatOutcome(base)).toMatchObject({ count: 4, share: 51.5, topS: 175, sumS: 340, realS: 340, nested: null, itemCalls: 500_000 })
    expect(pgstatOutcome(base).top.name).toBe('order_items lookup')
    expect(pgstatOutcome({ ...base, rank: 'mean' })).toMatchObject({ share: 14.1, top: { name: 'monthly sales report', mean: 4000, calls: 12 } })
    expect(pgstatOutcome({ ...base, rank: 'calls' })).toMatchObject({ share: 7.1, top: { name: 'products lookup', calls: 1_200_000 } })
    // one query per page: the function leads; 10 per page: still the function, 93 of 235 s
    expect(pgstatOutcome({ ...base, n: 1 })).toMatchObject({ share: 54.1, topS: 93, realS: 172, top: { name: 'apply_discounts()' } })
    expect(pgstatOutcome({ ...base, n: 10 })).toMatchObject({ share: 39.6, sumS: 235 })
    expect(pgstatOutcome({ ...base, n: 14 }).top.name).toBe('order_items lookup')
    // track = all: two nested rows, toplevel false, whose time is also inside the function's row
    expect(pgstatOutcome({ ...base, n: 1, track: 'all' })).toMatchObject({ count: 6, share: 35.9, sumS: 259, realS: 172, nestedS: 87, nested: { name: 'UPDATE cart_items', toplevel: false, total: 84_000 } })
    expect(pgstatOutcome({ ...base, n: 50, track: 'all', rank: 'calls' }).top.name).toBe('products lookup')
  })
  it('queues clients behind a small pool, pins servers in session mode and tracks prepared statements (PgBouncer 1.26 config, server.c)', () => {
    const base = { mode: 'transaction', pool: 20, mps: 200 } as const
    expect(pgbouncerOutcome(base)).toMatchObject({ needed: 40, tps: 1000, waiting: 200, maxwait: 0.2, inUse: 20, errors: 0, atRisk: 0, reparses: 0, slotsLeft: 77 })
    expect(pgbouncerOutcome({ ...base, pool: 30 })).toMatchObject({ tps: 1500, waiting: 100, maxwait: 0.07 })
    expect(pgbouncerOutcome({ ...base, pool: 40 })).toMatchObject({ tps: 2000, waiting: 0, maxwait: 0, inUse: 40 })
    // a pool past the work does not add throughput, only PostgreSQL connections
    expect(pgbouncerOutcome({ ...base, pool: 80 })).toMatchObject({ tps: 2000, inUse: 40, slotsLeft: 17 })
    // session mode: each server stays with one client; the rest are cut off by query_wait_timeout (120 s)
    expect(pgbouncerOutcome({ ...base, mode: 'session', pool: 40 })).toMatchObject({ tps: 200, waiting: 360, maxwait: 120, errors: 3 })
    expect(pgbouncerOutcome({ ...base, mode: 'statement', pool: 40 })).toMatchObject({ tps: 0, errors: 2000 })
    expect(pgbouncerOutcome({ ...base, pool: 40, mps: 0 })).toMatchObject({ atRisk: 6000, reparses: 0 })
    expect(pgbouncerOutcome({ ...base, pool: 40, mps: 100 })).toMatchObject({ atRisk: 0, reparses: 2000 })
    expect(pgbouncerOutcome({ ...base, mode: 'session', mps: 0 }).atRisk).toBe(0)
  })
  it('multiplies per-loop rows by loops, counts buffers as totals and picks the join from the estimate (explain.c, costsize.c)', () => {
    const base = { pending: 50, analyzed: false, nestloop: true }
    expect(pgexplainOutcome(base)).toMatchObject({ join: 'Nested Loop', estimate: 50, loops: 50, buffers: 12200, ms: 61, cost: 24900 })
    expect(pgexplainOutcome({ ...base, pending: 50000 })).toMatchObject({ join: 'Nested Loop', estimate: 50, loops: 50000, rowsPerLoop: 3, innerRows: 150000, buffers: 212000, mb: 1656, ms: 1060, off: 1000 })
    expect(pgexplainOutcome({ ...base, pending: 50000, nestloop: false })).toMatchObject({ join: 'Hash Join', estimate: 50, loops: 1, buffers: 42000, ms: 210 })
    expect(pgexplainOutcome({ ...base, pending: 50000, analyzed: true })).toMatchObject({ join: 'Hash Join', estimate: 50000, cost: 92000, ms: 210 })
    // a 100x error below the break-even of 8437.5 estimated rows does not change the plan
    expect(pgexplainOutcome({ ...base, pending: 5000 })).toMatchObject({ join: 'Nested Loop', off: 100, ms: 160 })
    expect(pgexplainOutcome({ ...base, pending: 5000, analyzed: true }).join).toBe('Nested Loop')
    expect(pgexplainOutcome({ ...base, nestloop: false })).toMatchObject({ join: 'Hash Join', ms: 210 })
    // the largest backlog stays under the autoanalyze threshold of 50 + 10% of 1,000,000 rows
    expect(pgexplainOutcome({ ...base, pending: 90000 }).autoanalyze).toBe(false)
  })
  it('hides a save until replay, cancels a standby query 30 s after the cleanup record arrives, and trades that for bloat with hot_standby_feedback (standby.c, PostgreSQL 19 docs 26.4)', () => {
    const base = { route: 'replica', len: 60, rule: 'delay' } as const
    expect(pgreplicaOutcome(base)).toMatchObject({ paused: 30, cancels: 1, cancelAt: 50, stale: 1450, onPrimary: 0, held: 0 })
    // max_standby_streaming_delay counts from the record's receipt at 20 s: a 45 s report finishes
    expect(pgreplicaOutcome({ ...base, len: 45 })).toMatchObject({ paused: 25, cancels: 0, stale: 1200 })
    expect(pgreplicaOutcome({ ...base, len: 15 })).toMatchObject({ paused: 0, cancels: 0, stale: 0 })
    expect(pgreplicaOutcome({ ...base, rule: 'forever' })).toMatchObject({ paused: 40, cancels: 0, stale: 1950 })
    expect(pgreplicaOutcome({ ...base, rule: 'feedback' })).toMatchObject({ paused: 0, cancels: 0, stale: 0, held: 3000 })
    expect(pgreplicaOutcome({ ...base, route: 'wait' })).toMatchObject({ stale: 0, longestWait: 29, cancels: 1 })
    expect(pgreplicaOutcome({ ...base, route: 'sticky', rule: 'forever', len: 120 })).toMatchObject({ stale: 0, onPrimary: 4950, paused: 100 })
  })
  it('forks a backend per connection, multiplies work_mem by them, and resets every session when the OOM killer kills one (postmaster.c, 18.4.4)', () => {
    const base = { conns: 100, workMem: 64, strict: false }
    expect(pgprocOutcome(base)).toMatchObject({ perQuery: 168, perBackend: 170, need: 34.6, spilling: 0, failed: 0, dropped: 0, state: 'running' })
    expect(pgprocOutcome({ ...base, conns: 300 })).toMatchObject({ need: 67.8, oom: true, failed: 300, dropped: 300, state: 'reinitializing' })
    // strict overcommit: 90% of 64 GB, the rest get ERROR: out of memory and keep their sessions
    expect(pgprocOutcome({ ...base, conns: 300, strict: true })).toMatchObject({ limit: 57.6, oom: false, failed: 63, dropped: 0 })
    expect(pgprocOutcome({ ...base, conns: 250, strict: true }).failed).toBe(12)
    expect(pgprocOutcome({ ...base, conns: 250 })).toMatchObject({ need: 59.5, failed: 0 })
    // work_mem is a limit per node, not an allocation
    expect(pgprocOutcome({ ...base, conns: 300, workMem: 16, strict: true })).toMatchObject({ perQuery: 48, spilling: 2, need: 32.6, failed: 0 })
    expect(pgprocOutcome({ ...base, workMem: 256 })).toMatchObject({ perQuery: 168, worstPerQuery: 768, need: 34.6 })
    expect(pgprocOutcome({ ...base, workMem: 4 })).toMatchObject({ perQuery: 12, spilling: 2 })
  })
  it('prunes to one month at plan time or executor startup, scans every partition without the key, and refuses a concurrent detach with a default partition (PostgreSQL 18 docs 5.12, tablecmds.c)', () => {
    const base = { query: 'key', retention: 'delete', deflt: false } as const
    expect(pgpartitionOutcome(base)).toMatchObject({ partitions: 15, scanned: 1, subplansRemoved: 0, prunedAt: 'plan time', rowsDeleted: 10000000, deadTuples: 10000000, queued: 0, pastRetention: 0 })
    expect(pgpartitionOutcome({ ...base, query: 'param' })).toMatchObject({ scanned: 1, subplansRemoved: 14, prunedAt: 'executor startup' })
    expect(pgpartitionOutcome({ ...base, query: 'nokey' })).toMatchObject({ scanned: 15, prunedAt: 'not pruned' })
    // DROP TABLE waits for ACCESS EXCLUSIVE behind the 30 s report; DETACH CONCURRENTLY blocks nobody
    expect(pgpartitionOutcome({ ...base, retention: 'drop' })).toMatchObject({ rowsDeleted: 0, deadTuples: 0, parentLock: 'ACCESS EXCLUSIVE', queued: 60000 })
    expect(pgpartitionOutcome({ ...base, retention: 'detach' })).toMatchObject({ rowsDeleted: 0, parentLock: 'SHARE UPDATE EXCLUSIVE', queued: 0, pastRetention: 0 })
    // a default partition: one more to scan, scanned on attach, and no concurrent detach
    expect(pgpartitionOutcome({ query: 'nokey', retention: 'detach', deflt: true })).toMatchObject({ partitions: 16, scanned: 16, refused: true, pastRetention: 1, attachScan: 2000000 })
    expect(pgpartitionOutcome({ ...base, deflt: true })).toMatchObject({ scanned: 1, refused: false })
    expect(pgpartitionOutcome({ ...base, query: 'param', deflt: true }).subplansRemoved).toBe(15)
  })
  it('reads a table over NBuffers / 4 through a ring, lets dirty pages break the read ring and keeps VACUUM in its own (freelist.c, heapam.c, bufmgr.c)', () => {
    const base = { job: 'select', table: 2, sb: 4 } as const
    expect(pgbuffersOutcome(base)).toMatchObject({ strategy: 'bulkread', ringKb: 2304, ringPages: 288, tablePages: 262144, threshold: 131072, evictedMb: 0, before: 99, after: 99 })
    // exactly a quarter of the pool is not more than NBuffers / 4: no ring
    expect(pgbuffersOutcome({ ...base, table: 1 })).toMatchObject({ strategy: 'normal', evictedMb: 1024, after: 96.4, missesAfter: 360 })
    expect(pgbuffersOutcome({ ...base, table: 1.5 })).toMatchObject({ strategy: 'bulkread', evictedMb: 0 })
    expect(pgbuffersOutcome({ ...base, job: 'update' })).toMatchObject({ strategy: 'normal', degraded: true, evictedMb: 2048, jobMb: 2048, after: 93.9 })
    expect(pgbuffersOutcome({ ...base, job: 'vacuum' })).toMatchObject({ strategy: 'vacuum', ringKb: 2048, jobMb: 2, evictedMb: 0, after: 99 })
    // a larger pool absorbs the UPDATE in its unused buffers and moves the threshold
    expect(pgbuffersOutcome({ ...base, job: 'update', sb: 6 })).toMatchObject({ evictedMb: 0, after: 99, threshold: 196608 })
    expect(pgbuffersOutcome({ job: 'select', table: 0.5, sb: 3 })).toMatchObject({ strategy: 'normal', evictedMb: 512, after: 95.1 })
    expect(pgbuffersOutcome({ ...base, sb: 1 })).toMatchObject({ before: 91.3, after: 91.3 })
  })
  it('splits the rightmost leaf at fillfactor and other leaves 50:50, so random UUIDs half-fill pages and touch every leaf (nbtsplitloc.c, PostgreSQL 18 docs 65.1.4)', () => {
    const base = { key: 'bigserial' as const, fillfactor: 90, rebuilt: false }
    expect(pgbtreeOutcome(base)).toMatchObject({ cap: 407, entry: 20, keepRight: 367, leafPages: 545, fill: 90.2, fpi: 1, nextSplits: 28, lookup: 3 })
    expect(pgbtreeOutcome({ ...base, fillfactor: 100 })).toMatchObject({ leafPages: 492, keepRight: 407 })
    // random keys: middle leaves split 50:50, every leaf changes after a checkpoint
    expect(pgbtreeOutcome({ ...base, key: 'uuidv4' })).toMatchObject({ cap: 291, half: 146, leafPages: 1043, fill: 65.9, fpi: 1043 })
    // REINDEX packs leaves to fillfactor; at 100 the next inserts split almost every page
    expect(pgbtreeOutcome({ ...base, key: 'uuidv4', rebuilt: true })).toMatchObject({ leafPages: 767, fill: 89.6, fpi: 767, nextSplits: 0 })
    expect(pgbtreeOutcome({ key: 'uuidv4', fillfactor: 100, rebuilt: true })).toMatchObject({ leafPages: 688, nextSplits: 687, afterPages: 1375 })
    // uuidv7() ascends like a sequence, with 28-byte entries
    expect(pgbtreeOutcome({ ...base, key: 'uuidv7', rebuilt: true })).toMatchObject({ entry: 28, leafPages: 767, fpi: 1, nextSplits: 38 })
    expect(pgbtreeOutcome({ ...base, rebuilt: true }).leafPages).toBe(547)
  })
  it('keeps room for heap-only updates with fillfactor and writes every index otherwise (heapam.c heap_update, hio.c, README.HOT)', () => {
    const base = { ff: 100, col: 'status', indexes: 3 } as const
    // 8192-byte page, 24-byte page header, 120-byte versions plus 4-byte line pointers: 65 rows, 104 bytes left
    expect(pgtupleOutcome(base)).toMatchObject({ rows: 65, freeAfterLoad: 104, hot: 0, moved: 65, indexEntries: 195, tableMb: 120.2 })
    // inserts keep 8192 * (100 - fillfactor) / 100 bytes free; updates may use them
    expect(pgtupleOutcome({ ...base, ff: 70 })).toMatchObject({ reserve: 2457, rows: 46, freeAfterLoad: 2460, hot: 19, moved: 27, indexEntries: 81, hotShare: 41 })
    expect(pgtupleOutcome({ ...base, ff: 50 })).toMatchObject({ rows: 32, hot: 32, moved: 0, indexEntries: 0, tableMb: 244.1 })
    // an indexed column changed: never HOT, even on the same page, and every index gets an entry
    expect(pgtupleOutcome({ ff: 50, col: 'driver', indexes: 12 })).toMatchObject({ hot: 0, moved: 0, coldSamePage: 32, indexEntries: 384 })
    expect(pgtupleOutcome({ ...base, ff: 80, indexes: 6 })).toMatchObject({ rows: 52, hot: 13, indexEntries: 234 })
  })
  it('starts checkpoints on checkpoint_timeout or at max_wal_size / 1.9 of WAL, and logs a page image per first change (xlog.c, xloginsert.c, checkpointer.c)', () => {
    const base = { rate: 300, timeout: 5, maxWal: 1 }
    expect(pgwalOutcome(base)).toMatchObject({ cause: 'time', perHour: 12, walGbHour: 4.8, fpiShare: 97, pages: 50648, walMb: 409, warning: false })
    // 1 GB = 64 segments / 1.9 = 33; a checkpoint is requested 32 segments (512 MB) past the redo point
    expect(pgwalOutcome(base).trigger).toEqual({ segments: 33, bytes: 512 * 1_048_576 })
    expect(pgwalOutcome({ ...base, rate: 6000 })).toMatchObject({ cause: 'wal', secondsApart: 26, warning: true, walGbHour: 68.5, walMb: 512 })
    expect(pgwalOutcome({ ...base, rate: 6000, maxWal: 4 })).toMatchObject({ cause: 'time', walGbHour: 9.4, fpiShare: 68, triggerMb: 2128 })
    expect(pgwalOutcome({ ...base, timeout: 15, maxWal: 3 })).toMatchObject({ cause: 'time', perHour: 4, walGbHour: 2.2, writeMbS: 0.7 })
    // a longer checkpoint_timeout alone is cut short by the 1 GB trigger
    expect(pgwalOutcome({ ...base, timeout: 15 })).toMatchObject({ cause: 'wal', secondsApart: 525, perHour: 6.8, warning: false })
  })
  it('forces a freeze vacuum at age 200 million, drops the cost delay at the failsafe and refuses XIDs on PostgreSQL 13 (varsup.c, vacuumlazy.c, PostgreSQL 19 docs 24.1.5)', () => {
    const base = { size: 1000, delay: 2, ver: 'pg19' } as const
    expect(pgvacuumOutcome(base)).toMatchObject({ pages: 131072000, costPerPage: 22, hours: 9.4, mbPerS: 30.2, peak: 370, failsafe: false, refused: false, trigger: 100 })
    expect(pgvacuumOutcome({ ...base, delay: 20 })).toMatchObject({ hours: 78, failsafe: true, failsafeAt: 1603, peak: 1604, refused: false })
    expect(pgvacuumOutcome({ ...base, delay: 20, ver: 'pg13' })).toMatchObject({ costPerPage: 30, hours: 110.6, failsafe: false, refusedHours: 2.5, peak: 2146, left: 1, trigger: 1573 })
    expect(pgvacuumOutcome({ ...base, delay: 0, ver: 'pg13' })).toMatchObject({ hours: 1.4, refused: false })
    // with the failsafe no table up to 4000 GB reaches the stop limit, even at 20 ms
    for (let size = 250; size <= 4000; size += 250) expect(pgvacuumOutcome({ size, delay: 20, ver: 'pg19' }).refused).toBe(false)
    expect(pgvacuumOutcome({ size: 3000, delay: 0, ver: 'pg19' }).hours).toBe(4.3)
  })
  it('sleeps deadlock_timeout before checking the waits-for graph, aborts the first waiter in a cycle and has no cycle in key order (lmgr README, proc.c, PostgreSQL 19 docs 13.3.4)', () => {
    const base = { order: 'map', syncs: 2, timeout: 1000 } as const
    expect(pglocksOutcome(base)).toMatchObject({ deadlocks: 10, committed: 30, stuck: 990, checks: 10, needless: 0, logged: 10, firstWaiterVictims: 10 })
    expect(pglocksOutcome(base).example).toMatchObject({ victim: 0, other: 1, victimRow: 5, otherRow: 8, waitedMs: 1000, stuckMs: 997 })
    // one lock order: waits in a queue, never a cycle
    expect(pglocksOutcome({ ...base, order: 'sorted' })).toMatchObject({ deadlocks: 0, committed: 40, longestWait: 435, checks: 0 })
    expect(pglocksOutcome({ ...base, order: 'sorted', syncs: 4 })).toMatchObject({ deadlocks: 0, longestWait: 1296, needless: 20, logged: 20, slowest: 1731 })
    for (const timeout of [200, 1000, 3000]) expect(pglocksOutcome({ order: 'sorted', syncs: 4, timeout }).deadlocks).toBe(0)
    // a shorter deadlock_timeout finds the same deadlocks sooner and checks ordinary waits
    expect(pglocksOutcome({ ...base, timeout: 200 })).toMatchObject({ deadlocks: 10, stuck: 190, needless: 10, logged: 20 })
    expect(pglocksOutcome({ ...base, timeout: 3000 }).stuck).toBe(2990)
    expect(pglocksOutcome({ ...base, syncs: 4 })).toMatchObject({ deadlocks: 42, committed: 38, firstWaiterVictims: 29 })
    expect(pglocksOutcome({ ...base, syncs: 1 })).toMatchObject({ deadlocks: 0, checks: 0, longestWait: 0 })
  })
  it('cuts explicit JOINs at join_collapse_limit and hands problems of geqo_threshold items to GEQO (initsplan.c, allpaths.c, geqo_main.c)', () => {
    expect(pgplannerProblems(12, 8)).toEqual([8, 5])
    expect(pgplannerProblems(16, 8)).toEqual([8, 8, 2])
    expect(pgplannerProblems(12, 1)).toEqual(Array(11).fill(2))
    expect(pgplannerOutcome({ tables: 12, limit: 8, threshold: 12 })).toMatchObject({ pairs: 480, joinRels: 142, search: 'exhaustive', guaranteed: 'only inside each problem' })
    expect(pgplannerOutcome({ tables: 12, limit: 12, threshold: 12 })).toMatchObject({ pairs: 5500, geqoOrders: 500, search: 'GEQO' })
    expect(pgplannerOutcome({ tables: 12, limit: 12, threshold: 20 })).toMatchObject({ pairs: 11264, joinRels: 2047, guaranteed: 'yes: every order searched' })
    expect(pgplannerOutcome({ tables: 18, limit: 18, threshold: 20 }).pairs).toBe(1114112)
    expect(pgplannerOutcome({ tables: 10, limit: 8, threshold: 12 }).pairs).toBe(452)
    expect(pgplannerOutcome({ tables: 12, limit: 1, threshold: 12 })).toMatchObject({ pairs: 11, search: 'written order' })
  })
  it('multiplies per-column selectivities, corrects them with a dependency degree and overestimates an incompatible pair (clausesel.c, dependencies.c)', () => {
    const base = { deps: false, tied: 100, mismatch: false }
    expect(pgstatsOutcome(base)).toMatchObject({ independent: 500, estimated: 500, actual: 5000, bitmap: true, entries: 105000, heap: 5000, work: 5787.5 })
    expect(pgstatsOutcome({ ...base, deps: true })).toMatchObject({ estimated: 5000, actual: 5000, bitmap: false, entries: 5000, work: 5037.5, off: 'exact' })
    // dependencies assume compatible values: account 43 with product 7 is still estimated at 5000
    expect(pgstatsOutcome({ ...base, deps: true, mismatch: true })).toMatchObject({ estimated: 5000, actual: 0, heap: 5000, better: false })
    expect(pgstatsOutcome({ ...base, mismatch: true })).toMatchObject({ estimated: 500, actual: 0, bitmap: true, heap: 0 })
    // P(a,b) = f * Min(P(a), P(b)) + (1-f) * P(a) * P(b)
    expect(pgstatsOutcome({ ...base, deps: true, tied: 50 })).toMatchObject({ estimated: 2750, actual: 2750, bitmap: true, work: 3537.5 })
    expect(pgstatsOutcome({ ...base, deps: true, tied: 60 }).estimated).toBe(3200)
    expect([80, 90].map((tied) => pgstatsOutcome({ ...base, deps: true, tied }).bitmap)).toEqual([true, false])
  })
  it('splits a hash join into power-of-two batches past work_mem x hash_mem_multiplier and sorts past work_mem by external merge (nodeHash.c, tuplesort.c)', () => {
    const base = { workMem: 4, hashMult: 2, rows: 100 }
    expect(pgexecOutcome(base)).toMatchObject({ batches: 2, buckets: 65536, hashLimit: 8, hashNeed: 13.2, hashTemp: 20.8, sortMethod: 'external merge', sortDisk: 49.6, temp: 70.4, tempFiles: 3, peak: 10.6 })
    // 4.9 batches' worth rounds up to the next power of two
    expect(pgexecOutcome({ ...base, rows: 300 }).batches).toBe(8)
    expect(pgexecOutcome({ ...base, rows: 400 })).toMatchObject({ batches: 8, tempFiles: 15, temp: 115 })
    // hash_mem_multiplier 1.0, the default before PostgreSQL 15
    expect(pgexecOutcome({ ...base, hashMult: 1 }).batches).toBe(4)
    // the multiplier lifts only the hash limit: the sort still spills
    expect(pgexecOutcome({ ...base, rows: 400, hashMult: 8 })).toMatchObject({ batches: 2, hashLimit: 32, sortMethod: 'external merge', temp: 87 })
    expect(pgexecOutcome({ ...base, rows: 400, hashMult: 8, workMem: 64 })).toMatchObject({ batches: 1, hashLimit: 512, sortMethod: 'quicksort', temp: 0, tempFiles: 0, peak: 113.9 })
  })
  it('waits for the synchronous standby by FIRST priority or ANY quorum, and blocks commits when too few standbys stream (syncrep.c, PostgreSQL 19 docs 26.2.8)', () => {
    const base = { level: 'on', names: 'first1', fault: 'none' } as const
    expect(pgstreamOutcome(base)).toMatchObject({ latency: 4, syncRep: 3, lost: 0, completed: 1000, s1State: 'sync', s2State: 'potential' })
    // FIRST waits for s1 while it streams, however slow; ANY takes the first reply
    expect(pgstreamOutcome({ ...base, fault: 'slow' })).toMatchObject({ latency: 43, syncRep: 42, s1FlushLag: 42 })
    expect(pgstreamOutcome({ ...base, fault: 'slow', names: 'any1' })).toMatchObject({ latency: 6, syncRep: 5, s1State: 'quorum' })
    expect(pgstreamOutcome({ ...base, fault: 'bothdown', names: 'any1' })).toMatchObject({ blocked: true, latency: null, completed: 0, syncRep: 100 })
    // asynchronous commits are fast and can be lost; off adds up to 3 x wal_writer_delay
    expect(pgstreamOutcome({ ...base, names: 'none' })).toMatchObject({ latency: 1, lost: 2, s1State: 'async' })
    expect(pgstreamOutcome({ ...base, level: 'off' })).toMatchObject({ latency: 0, lost: 602, offRisk: 600 })
    expect((['remote_write', 'on', 'remote_apply'] as const).map((level) => pgstreamOutcome({ ...base, level }).latency)).toEqual([3, 4, 6])
    // pg_receivewal never applies: remote_apply with only s2 never returns
    expect(pgstreamOutcome({ ...base, level: 'remote_apply', fault: 's1down' })).toMatchObject({ blocked: true, s2State: 'sync' })
    expect(pgstreamOutcome({ ...base, level: 'remote_apply', names: 'any1', fault: 'slow' }).latency).toBe(45)
    expect(pgstreamOutcome({ ...base, names: 'first2', fault: 's1down' }).blocked).toBe(true)
  })
  it('decodes at COMMIT, refuses an UPDATE without replica identity and spills or streams past logical_decoding_work_mem (reorderbuffer.c, execReplication.c)', () => {
    const base = { identity: 'pk', rows: 100, streaming: 'off' } as const
    expect(pglogicalOutcome(base)).toMatchObject({ ok: true, changes: 100000, decodedMb: 48.8, exceeded: 0, spilledMb: 0, afterCommitMb: 48.8, lookup: 1 })
    expect(pglogicalOutcome({ ...base, identity: 'nokey' })).toMatchObject({ ok: false, changes: 0, decodedMb: 0, result: 'ERROR: no replica identity' })
    // FULL carries the old row too: twice the memory, one eviction to disk, a scan per change on the subscriber
    expect(pglogicalOutcome({ ...base, identity: 'full' })).toMatchObject({ decodedMb: 97.7, exceeded: 1, spilledMb: 64, earlyMb: 0, lookup: 500000 })
    expect(pglogicalOutcome({ ...base, identity: 'full', streaming: 'parallel' })).toMatchObject({ spilledMb: 0, earlyMb: 64, streamCount: 2, afterCommitMb: 33.7, applied: 'while streaming' })
    expect(pglogicalOutcome({ ...base, identity: 'full', streaming: 'on' }).applied).toBe('after COMMIT, from files')
    expect(pglogicalOutcome({ ...base, rows: 300 })).toMatchObject({ decodedMb: 146.5, exceeded: 2, spilledMb: 128 })
    // under the limit streaming changes nothing
    expect(pglogicalOutcome({ ...base, streaming: 'parallel' })).toMatchObject({ earlyMb: 0, streamCount: 0, applied: 'after COMMIT' })
  })
  it('replays WAL from the last completed redo point, bounded by checkpoint_timeout or max_wal_size, and repairs torn pages only with full_page_writes (xlog.c, xlogutils.c)', () => {
    const base = { timeout: 5, maxWal: '1GB', fpw: true } as const
    expect(pgrecoveryOutcome(base)).toMatchObject({ segments: 33, sizeMb: 528, every: 300, trigger: 'checkpoint_timeout', replayMb: 855, recoveryS: 34, repaired: 3, ok: true })
    // the size trigger fires first at 1.5 MB/s: max_wal_size bounds the worst replay
    expect(pgrecoveryOutcome({ ...base, timeout: 30 })).toMatchObject({ every: 352, trigger: 'max_wal_size', replayMb: 1003, recoveryS: 40 })
    expect(pgrecoveryOutcome({ ...base, timeout: 30, maxWal: '4GB' })).toMatchObject({ segments: 134, sizeMb: 2144, every: 1429, replayMb: 4074, recoveryS: 163 })
    expect(pgrecoveryOutcome({ ...base, timeout: 30, maxWal: '16GB' })).toMatchObject({ segments: 538, every: 1800, trigger: 'checkpoint_timeout', replayMb: 5130, recoveryS: 205 })
    expect(pgrecoveryOutcome({ ...base, fpw: false })).toMatchObject({ torn: 3, repaired: 0, ok: false, replayMb: 855 })
    expect(pgrecoveryOutcome(base)).toMatchObject({ redo: '3A/1C000028', redoFile: '000000010000003A0000001C', done: '3A/5171A3D8' })
  })
  it('makes every PostgreSQL product track openable with full lessons', () => {
    const page = SOFTWARE.find((product) => product.id === 'postgresql')!.page
    for (const track of ['use', 'inside', 'cloud']) {
      const items = page.levels.filter((level) => level.track === track).flatMap((level) => level.items)
      expect(items.length).toBeGreaterThan(0)
      expect(items.every((item) => typeof item === 'string' && Boolean(getLesson(item)))).toBe(true)
    }
    for (const id of page.levels.flatMap((level) => level.items).filter((item): item is string => typeof item === 'string' && item.startsWith('pg-'))) {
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
