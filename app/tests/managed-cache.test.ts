import { describe, expect, it } from 'vitest'
import { getLesson } from '@runeazy/learn-content/lessons'
import { SOFTWARE } from '../src/lib/software'
import { controlDefaults } from '@runeazy/learn-engine/sceneData'
import { SimEngine } from '@runeazy/learn-engine/sim/engine'
import { MANAGED_CACHE_TOPICS, type ManagedCacheTopic } from '@runeazy/learn-engine/sim/scenarios/managedCacheTopics'
import { managedCacheReading, migratingSlot } from '@runeazy/learn-engine/sim/scenarios/managedCache'
import { vkreshardOutcome } from '@runeazy/learn-engine/sim/scenarios/vkcReshard'
import { vksettingsOutcome } from '@runeazy/learn-engine/sim/scenarios/vkcSettings'
import { vkfailOutcome } from '@runeazy/learn-engine/sim/scenarios/vkcFailover'
import { vknoisyOutcome } from '@runeazy/learn-engine/sim/scenarios/vkcNoisy'
import { vkmonOutcome } from '@runeazy/learn-engine/sim/scenarios/vkcMonitor'
import { vkprovOutcome } from '@runeazy/learn-engine/sim/scenarios/vkcProvision'
import { vkmeterOutcome } from '@runeazy/learn-engine/sim/scenarios/vkcMetering'
import { vktenantOutcome } from '@runeazy/learn-engine/sim/scenarios/vkcTenancy'
import { vksecOutcome } from '@runeazy/learn-engine/sim/scenarios/vkcSecurity'
import { vkupgradeOutcome } from '@runeazy/learn-engine/sim/scenarios/vkcUpgrade'
import { vkmemoryOutcome } from '@runeazy/learn-engine/sim/scenarios/vkcMemory'
import { vkbackupOutcome } from '@runeazy/learn-engine/sim/scenarios/vkcBackup'
import { vklabOutcome } from '@runeazy/learn-engine/sim/scenarios/vkcLabs'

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
  })
  it('packs 16 labs per server, lets one FLUSHALL empty them unless a db= rule limits the user, and costs a process per container lab (SELECT, FLUSHALL, ACL database permissions)', () => {
    const base = { mode: 'database', labs: 16, acl: false } as const
    expect(vklabOutcome(base)).toMatchObject({ processes: 1, perServer: 16, wiped: 15, readable: 15, totalMb: 72, perLabMb: 4.5, reply: 'OK, all 16 databases' })
    // databases is 16 and fixed at startup: the 17th lab needs a second server
    expect(vklabOutcome({ ...base, labs: 24 })).toMatchObject({ processes: 2, perServer: 16, wiped: 15, totalMb: 112, free: 8 })
    expect(vklabOutcome({ ...base, labs: 40 }).wiped).toBe(15)
    expect(vklabOutcome({ ...base, labs: 8 }).wiped).toBe(7)
    // FLUSHALL needs alldbs, which a db=7 user lacks; memory is unchanged
    expect(vklabOutcome({ ...base, labs: 24, acl: true })).toMatchObject({ wiped: 0, readable: 0, reply: 'NOPERM', totalMb: 112 })
    // a container per lab: own server, own FLUSHALL, a whole process each
    expect(vklabOutcome({ ...base, labs: 24, mode: 'container' })).toMatchObject({ processes: 24, perServer: 1, wiped: 0, totalMb: 288, perLabMb: 12 })
    expect(vklabOutcome({ ...base, labs: 64 }).totalMb).toBe(vklabOutcome({ ...base, labs: 24, mode: 'container' }).totalMb)
  })
  it('copies a page for every write during a dump, swaps past the 30% Aiven leaves free, and restores from the local dump or the 12-hour backup (Aiven for Valkey docs)', () => {
    const base = { rate: 5, persist: 'frequent', failure: 'crash' }
    // 8192 MB node - 350 MB overhead = 7842 MB; maxmemory 70% = 5489 MB, full; 2353 MB left
    expect(vkbackupOutcome(base)).toMatchObject({ usable: 7842, maxmemory: 5489, free: 2353, cow: 1200, left: 1153, swapping: false, restoredFrom: 'local dump.rdb', lostMin: 10 })
    expect(vkbackupOutcome({ ...base, rate: 9 })).toMatchObject({ cow: 2160, left: 193, swapping: false })
    expect(vkbackupOutcome({ ...base, rate: 10 })).toMatchObject({ cow: 2400, swapping: true, event: 'swap', lostMin: 720 })
    expect(vkbackupOutcome({ ...base, rate: 15 })).toMatchObject({ cow: 3600, swapping: true, restoredFrom: 'latest backup', lostMin: 720 })
    expect(vkbackupOutcome({ ...base, rate: 50 }).cow).toBe(5489)
    // valkey_persistence off: no dump, no fork, nothing to restore
    expect(vkbackupOutcome({ ...base, rate: 15, persist: 'off' })).toMatchObject({ cow: 0, swapping: false, lostMin: null, lost: 'everything' })
    // a lost node has only the backup; frequent_snapshots off leaves a crash with the backup's dump
    expect(vkbackupOutcome({ ...base, failure: 'node' })).toMatchObject({ restoredFrom: 'latest backup', lostMin: 720 })
    expect(vkbackupOutcome({ ...base, persist: 'backups' })).toMatchObject({ restoredFrom: 'local dump.rdb', lostMin: 720 })
  })
  it('keeps the replica buffer and copied pages outside maxmemory, so a full sync cuts the replica off or OOM kills the container (valkey.conf, evict.c, Aiven)', () => {
    const base = { maxmemory: '8gb', writes: 10, limit: 'default' as const }
    expect(vkmemoryOutcome(base)).toMatchObject({ base: 8704, need: 9216, headroom: 1024, cut: true, cutAt: 25.6, killed: false, container: 'holds' })
    expect(vkmemoryOutcome({ ...base, limit: 'none' })).toMatchObject({ buffer: 2560, cow: 2560, need: 13824, headroom: -3584, killed: true, killedAt: 76.8 })
    expect(vkmemoryOutcome({ ...base, limit: 'none', writes: 5 })).toMatchObject({ need: 11264, killedAt: 153.6 })
    expect(vkmemoryOutcome({ ...base, limit: 'none', writes: 5, maxmemory: '7gb' })).toMatchObject({ syncSeconds: 224, need: 9920, headroom: 320, killed: false, cut: false, sync: 'complete at 224 s' })
    expect(vkmemoryOutcome({ ...base, limit: 'none', maxmemory: '7gb' })).toMatchObject({ need: 12160, killedAt: 128 })
    expect(vkmemoryOutcome({ ...base, writes: 5 })).toMatchObject({ cutAt: 51.2, killed: false })
    expect(vkmemoryOutcome({ ...base, limit: 'aiven' })).toMatchObject({ bufferLimit: '1638mb 0 0', killed: true, killedAt: 76.8 })
    expect(vkmemoryOutcome({ ...base, maxmemory: '10gb', writes: 0 })).toMatchObject({ killedIdle: true, need: 10752, container: 'OOM killed before the sync' })
  })
  it('keeps an 8.1 rollback standby in sync only when it can load the new primary\'s RDB (Valkey rdb.c, replication.c)', () => {
    const base = { target: '9.0', relaxed: false, fieldTtl: false } as const
    // Valkey 9.0 sends RDB 80; strict 8.1 refuses any version newer than RDB 11
    expect(vkupgradeOutcome(base)).toMatchObject({ rdbSent: 80, sync: 'version', inSync: 0, lost: 300000, pause: 10 })
    // relaxed loading is best effort: it works until a type 8.1 does not know, hash field TTLs (type 22)
    expect(vkupgradeOutcome({ ...base, relaxed: true })).toMatchObject({ sync: 'loaded', inSync: 1, lost: 0 })
    expect(vkupgradeOutcome({ ...base, relaxed: true, fieldTtl: true })).toMatchObject({ sync: 'type', lost: 300000, ttlHashes: 2000 })
    // from 9.1 the primary sends RDB 11 to an 8.x replica, but cannot store a hash with field TTLs in it
    expect(vkupgradeOutcome({ ...base, target: '9.1' })).toMatchObject({ rdbSent: 11, sync: 'loaded', lost: 0 })
    expect(vkupgradeOutcome({ ...base, target: '9.1', relaxed: true, fieldTtl: true })).toMatchObject({ rdbSent: 11, sync: 'store', lost: 300000 })
  })
  it('refuses remote clients in protected mode, and loses the data to REPLICAOF once it is off (networking.c, config.c, REPLICAOF)', () => {
    const base = { listen: 'loopback', protected: true, auth: 'none' } as const
    expect(vksecOutcome(base)).toMatchObject({ app: 'refused', scanner: 'refused', appOk: 0, lost: 0 })
    // protected mode ignores bind: the private app is refused too
    expect(vksecOutcome({ ...base, listen: 'private' })).toMatchObject({ app: 'denied', scanner: 'refused', appOk: 0 })
    expect(vksecOutcome({ ...base, listen: 'all' })).toMatchObject({ app: 'denied', scanner: 'denied', lost: 0, accepted: 0 })
    // off on a public address: INFO and REPLICAOF accepted, CONFIG SET dir and MODULE LOAD refused
    expect(vksecOutcome({ ...base, listen: 'all', protected: false })).toMatchObject({ scanner: 'open', app: 'readonly', appOk: 1500, accepted: 2, lost: 40000, plaintext: 2000 })
    expect(vksecOutcome({ ...base, listen: 'private', protected: false })).toMatchObject({ scanner: 'refused', app: 'ok', lost: 0 })
    // a password keeps the scanner out but not the wire; TLS with client certificates closes both
    expect(vksecOutcome({ ...base, listen: 'all', auth: 'password' })).toMatchObject({ scanner: 'noauth', app: 'ok', lost: 0, plaintext: 2000, protectedActive: false })
    expect(vksecOutcome({ ...base, listen: 'all', protected: false, auth: 'tls' })).toMatchObject({ scanner: 'handshake', app: 'ok', appOk: 2000, lost: 0, plaintext: 0 })
    for (const listen of ['loopback', 'private', 'all'] as const) for (const prot of [true, false]) for (const auth of ['none', 'password', 'tls'] as const) {
      expect(vksecOutcome({ listen, protected: prot, auth }).lost > 0).toBe(listen === 'all' && !prot && auth === 'none')
    }
  })
  it('lets SCAN list other tenants under ~kite:*, and closes it with -@keyspace or db= (acl.c, Valkey ACL docs, ElastiCache RBAC)', () => {
    const base = { acl: 'prefix', dbs: false, tenants: 40 } as const
    expect(vktenantOutcome(base)).toMatchObject({ namesSeen: 19500, larkReadable: 0, wiped: 0, refused: 5, ownScan: true, caches: 1, inCache: 40 })
    expect(vktenantOutcome({ ...base, acl: 'all' })).toMatchObject({ namesSeen: 19500, larkReadable: 500, wiped: 20000, refused: 0, adminOpen: true, channelOpen: true })
    expect(vktenantOutcome({ ...base, acl: 'tight' })).toMatchObject({ namesSeen: 0, refused: 7, ownScan: false })
    expect(vktenantOutcome({ ...base, dbs: true })).toMatchObject({ namesSeen: 0, ownScan: true, caches: 3, inCache: 16, refused: 5 })
    // FLUSHALL needs alldbs, and channels span databases
    expect(vktenantOutcome({ ...base, acl: 'all', dbs: true })).toMatchObject({ wiped: 0, larkReadable: 0, refused: 2, channelOpen: true })
    // one user group holds at most 100 users
    expect(vktenantOutcome({ ...base, tenants: 250 })).toMatchObject({ namesSeen: 49500, caches: 3, inCache: 100, dedicated: 250 })
  })
  it('meters ECPUs by the higher of bytes and vCPU, bills GB-hours with a 100 MB floor and finds the node break-even (ElastiCache Serverless pricing)', () => {
    const base = { cmd: 'get', rate: 15, data: 1 } as const
    expect(vkmeterOutcome(base)).toMatchObject({ ecpuPerReq: 1, ecpuPerSec: 15000, ecpuUsd: 0.1242, storageUsd: 0.084, serverlessUsd: 0.2082, shards: 1, nodeUsd: 0.3504, breakEven: 32174, cheaper: 'serverless' })
    // 1 ECPU per KB transferred, not rounded
    expect(vkmeterOutcome({ ...base, cmd: 'get32' })).toMatchObject({ ecpuPerReq: 3.2, serverlessUsd: 0.4814, breakEven: 10054, cheaper: 'nodes' })
    // the higher dimension counts, never the sum
    expect(vkmeterOutcome({ ...base, cmd: 'sort' })).toMatchObject({ ecpuPerReq: 3, larger: 'vcpu', breakEven: 10725 })
    expect(vkmeterOutcome({ ...base, cmd: 'zadd' })).toMatchObject({ ecpuPerReq: 3, larger: 'data' })
    // 12 GB needs two shards; storage alone outprices them
    expect(vkmeterOutcome({ ...base, cmd: 'sort', data: 12 })).toMatchObject({ shards: 2, nodeUsd: 0.7008, storageUsd: 1.008, serverlessUsd: 1.3806, breakEven: null })
    // Valkey's 100 MB minimum
    expect(vkmeterOutcome({ ...base, data: 0.05 })).toMatchObject({ billedGb: 0.1, storageUsd: 0.0084, floored: true })
    expect(vkmeterOutcome({ cmd: 'get32', rate: 10, data: 5 }).serverlessUsd).toBe(0.685)
  })
  it('fails a cluster with an unowned slot under full coverage, serves the covered share without it, and hands over only when 16384 slots are assigned (cluster_legacy.c, cluster.c, valkey-cli.c)', () => {
    const base = { given: 2, coverage: true, check: 'ping' } as const
    expect(vkprovOutcome(base)).toMatchObject({ assigned: 10923, uncovered: 5461, state: 'fail', served: 0, status: 'available', broken: true, reply: 'The cluster is down' })
    expect(vkprovOutcome({ ...base, check: 'state' })).toMatchObject({ state: 'fail', served: 0, status: 'creating', handedOver: false })
    expect(vkprovOutcome({ ...base, check: 'state', coverage: false })).toMatchObject({ state: 'ok', served: 66.7, status: 'available', reply: 'Hash slot not served' })
    expect(vkprovOutcome({ ...base, check: 'slots', coverage: false })).toMatchObject({ assigned: 16384, state: 'ok', served: 100, repaired: ['10923-16383'], perShard: [5461, 5462, 5461] })
    // with no slot-owning primary the quorum check fails the cluster whatever the coverage setting
    expect(vkprovOutcome({ ...base, given: 0, coverage: false })).toMatchObject({ size: 0, state: 'fail', served: 0 })
    expect(vkprovOutcome({ ...base, given: 1, coverage: false }).served).toBe(33.3)
  })
  it('divides INFO keyspace_hits since start or per minute, and treats a falling counter as a reset (INFO, server.c 8.1, ElastiCache CacheHitRate)', () => {
    const base = { method: 'since', uptime: 24, failover: false } as const
    expect(vkmonOutcome(base)).toMatchObject({ hits: 824400000, misses: 45600000, shown: 94.8, alarmAfter: 1081, alarmNow: false })
    expect(vkmonOutcome({ ...base, uptime: 1 })).toMatchObject({ shown: 90, alarmAfter: 46 })
    expect(vkmonOutcome({ ...base, uptime: 72 })).toMatchObject({ shown: 94.9, alarmAfter: 3241 })
    expect(vkmonOutcome({ ...base, method: 'delta' })).toMatchObject({ shown: 60, alarmAfter: 1, alarmNow: true, resets: 0 })
    // a failover hands the collector a node whose counters hold only the minutes since the failover
    expect(vkmonOutcome({ ...base, failover: true })).toMatchObject({ hits: 3600000, shown: 60, alarmAfter: 1 })
    expect(vkmonOutcome({ ...base, method: 'delta', failover: true })).toMatchObject({ shown: 60, resets: 1 })
    for (const uptime of [1, 12, 48]) expect(vkmonOutcome({ ...base, uptime }).evictedPerMin).toBe(240000)
  })
  it('holds every tenant behind one KEYS on the shared main thread, until -@dangerous or SCAN (valkey.io KEYS, SCAN, ACL)', () => {
    const base = { method: 'keys' as const, keys: 2, acl: false }
    expect(vknoisyOutcome(base)).toMatchObject({ blockMs: 80, bHeld: 160, bTimeouts: 60, cHeld: 40, slowEntries: 1, aErrors: 0 })
    expect(vknoisyOutcome({ ...base, acl: true })).toMatchObject({ denied: true, blockMs: 0, bTimeouts: 0, aErrors: 1, slowEntries: 0 })
    expect(vknoisyOutcome({ ...base, acl: true, method: 'scan1000' })).toMatchObject({ blockMs: 0.04, calls: 2000, busyMs: 80, listSec: 2.08, bTimeouts: 0 })
    expect(vknoisyOutcome({ ...base, acl: true, method: 'scan10' })).toMatchObject({ calls: 200000, busyMs: 80, listSec: 200.08 })
    // 40 ms per million keys: under the 50 ms timeout at 1 million, over it from 1.5 million
    expect(vknoisyOutcome({ ...base, keys: 1 })).toMatchObject({ blockMs: 40, bTimeouts: 0, slowEntries: 1 })
    expect(vknoisyOutcome({ ...base, keys: 3 })).toMatchObject({ blockMs: 120, bTimeouts: 140 })
    expect(vknoisyOutcome({ ...base, keys: 0.5 })).toMatchObject({ blockMs: 20, bHeld: 40, bTimeouts: 0 })
  })
  it('fails a primary over after cluster-node-timeout, bounds what a cut-off primary loses and needs a replica (Valkey cluster spec, cluster_legacy.c)', () => {
    const base = { fault: 'crash', timeout: 15, replicas: 2 } as const
    expect(vkfailOutcome(base)).toMatchObject({ detected: true, failover: true, promotedAt: 16, failing: 16, lost: 0, dataAgeLimit: 160 })
    // a cut-off primary takes writes until the node timeout; they are lost when replica-a1 is promoted
    expect(vkfailOutcome({ ...base, fault: 'split' })).toMatchObject({ lost: 15000, failing: 45, refusesAt: 15 })
    expect(vkfailOutcome({ ...base, fault: 'split', timeout: 5 })).toMatchObject({ lost: 5000, failing: 55, promotedAt: 6 })
    // a cut shorter than the timeout causes no failover; a shorter timeout turns it into one
    expect(vkfailOutcome({ ...base, fault: 'blip', timeout: 5 })).toMatchObject({ detected: false, failover: false, lost: 0, failing: 0 })
    expect(vkfailOutcome({ ...base, fault: 'blip', timeout: 2 })).toMatchObject({ failover: true, unneeded: true, lost: 2000 })
    // no replica: slots unserved, cluster-require-full-coverage stops the cluster
    expect(vkfailOutcome({ ...base, replicas: 0 })).toMatchObject({ failover: false, clusterDown: true, failing: null })
    expect(vkfailOutcome({ ...base, timeout: 30, replicas: 1 })).toMatchObject({ promotedAt: 31, dataAgeLimit: 310 })
  })
  it('applies modifiable configs at once, restarts for immutable ones and refuses protected ones unless enable-protected-configs allows it (Valkey 8.1 config.c)', () => {
    const base = { setting: 'policy', via: 'api', protected: 'no' }
    expect(vksettingsOutcome(base)).toMatchObject({ applied: 1, restarts: 0, down: 0, dropped: 0, kept: 'yes, in the service config', when: 'next command' })
    expect(vksettingsOutcome({ ...base, setting: 'databases' })).toMatchObject({ applied: 1, restarts: 1, down: 20, dropped: 200, when: 'after a restart' })
    expect(vksettingsOutcome({ ...base, setting: 'dir' })).toMatchObject({ applied: 0, refusedBy: 'provider API' })
    // the customer's own CONFIG SET: NOPERM without the ACL, then Valkey's own flags
    expect(vksettingsOutcome({ ...base, via: 'denied' })).toMatchObject({ applied: 0, refusedBy: 'ACL' })
    expect(vksettingsOutcome({ ...base, via: 'allowed' })).toMatchObject({ applied: 1, down: 0, kept: 'no, only in memory' })
    expect(vksettingsOutcome({ ...base, via: 'allowed', setting: 'databases', protected: 'yes' }).reply).toContain("can't set immutable config")
    for (const level of ['no', 'local']) expect(vksettingsOutcome({ ...base, via: 'allowed', setting: 'dir', protected: level })).toMatchObject({ applied: 0, fileWrite: false })
    expect(vksettingsOutcome({ ...base, via: 'allowed', setting: 'dir', protected: 'yes' })).toMatchObject({ applied: 1, fileWrite: true, reply: '+OK' })
  })
  it('counts legacy slot-migration round trips, refuses a RESTORE over proto-max-bulk-len and moves it atomically (Valkey blog, cluster.c, networking.c)', () => {
    const base = { method: 'legacy' as const, pipeline: 10, bigHash: 0 }
    // 4096 slots x (2 + 3 x ceil(160 / 10) + 2) = 212,992 round trips, 63.9 s at 0.3 ms
    expect(vkreshardOutcome(base)).toMatchObject({ perSlot: 52, roundTrips: 212992, waitS: 63.9, blockedMs: 0.61, slotsMoved: 4096, handovers: 4096 })
    expect(vkreshardOutcome({ ...base, pipeline: 40 })).toMatchObject({ roundTrips: 65536, waitS: 19.7 })
    expect(vkreshardOutcome({ ...base, pipeline: 100 })).toMatchObject({ perSlot: 10, roundTrips: 40960, waitS: 12.3, blockedMs: 6.1 })
    // one RESTORE-ASKING argument per key: 512 MB passes, 768 MB is over proto-max-bulk-len
    expect(vkreshardOutcome({ ...base, bigHash: 512 })).toMatchObject({ refused: false, slotsMoved: 4096, blockedMs: 2000 })
    expect(vkreshardOutcome({ ...base, pipeline: 100, bigHash: 768 })).toMatchObject({ refused: true, slotsMoved: 4095, stuck: 1, blockedMs: 3000 })
    // atomic slot migration: one MIGRATESLOTS per source, collections sent 64 items a command
    expect(vkreshardOutcome({ method: 'atomic', pipeline: 100, bigHash: 768 })).toMatchObject({ roundTrips: 3, waitS: 0, blockedMs: 0, refused: false, slotsMoved: 4096, handovers: 3, redirect: 'MOVED only' })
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
