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
import { vkaclOutcome } from '@runeazy/learn-engine/sim/scenarios/vkuAcl'
import { vkclusOutcome } from '@runeazy/learn-engine/sim/scenarios/vkuCluster'
import { vksentOutcome } from '@runeazy/learn-engine/sim/scenarios/vkuSentinel'
import { vkpersistOutcome } from '@runeazy/learn-engine/sim/scenarios/vkuPersistence'
import { vkevictOutcome } from '@runeazy/learn-engine/sim/scenarios/vkuEviction'
import { vkscanOutcome } from '@runeazy/learn-engine/sim/scenarios/vkuScan'
import { vkbigOutcome } from '@runeazy/learn-engine/sim/scenarios/vkuBigKeys'
import { vkluaOutcome } from '@runeazy/learn-engine/sim/scenarios/vkuLua'
import { vkwatchOutcome } from '@runeazy/learn-engine/sim/scenarios/vkuWatch'
import { vkpipeOutcome } from '@runeazy/learn-engine/sim/scenarios/vkuPipeline'
import { vklockOutcome } from '@runeazy/learn-engine/sim/scenarios/vkuLocks'
import { vksessOutcome } from '@runeazy/learn-engine/sim/scenarios/vkuSessions'
import { vkmsgOutcome } from '@runeazy/learn-engine/sim/scenarios/vkuMessaging'
import { vkcollOutcome } from '@runeazy/learn-engine/sim/scenarios/vkuCollections'
import { vkstrOutcome } from '@runeazy/learn-engine/sim/scenarios/vkuStrings'
import { vkstreamOutcome } from '@runeazy/learn-engine/sim/scenarios/vkuStreams'
import { vkzsetOutcome } from '@runeazy/learn-engine/sim/scenarios/vkuSorted'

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
  it('requires a majority separately from the down-detection quorum', () => {
    expect(cacheLearningReading(topic('sentinel'), { votes: 2, eligible: true })).toMatchObject({ value: 0, detail: 'Down quorum; no majority' })
    expect(cacheLearningReading(topic('sentinel'), { votes: 3, eligible: true }).value).toBe(1)
    expect(cacheLearningReading(topic('sentinel'), { votes: 5, eligible: false }).value).toBe(0)
  })
  it('locks out a user whose blocked attempts are recorded, caps the window with a script, and turns a listpack into a btree past 128 members (rolling-rate-limiter, Valkey 9.2.2 t_zset.c)', () => {
    const base = { rate: 60, record: true, read: 'zrange' } as const
    // 60 a minute against 100 in 60 s: all allowed, a 60-member listpack, the whole window read back each time
    expect(vkzsetOutcome(base)).toMatchObject({ kept: 60, allowed: 60, blocked: 0, encoding: 'listpack', reply: 60, sent: 3600, lockedOut: false })
    // 300 a minute in one MULTI: every attempt is added, so the window never drops to 100 and nothing gets through
    expect(vkzsetOutcome({ ...base, rate: 300 })).toMatchObject({ kept: 300, allowed: 0, blocked: 300, encoding: 'btree', reply: 300, sent: 90000, over: 200, lockedOut: true })
    // the script adds only allowed attempts: the window stays at the limit and 100 a minute get through
    expect(vkzsetOutcome({ ...base, rate: 300, record: false })).toMatchObject({ kept: 100, allowed: 100, blocked: 200, encoding: 'listpack', reply: 100, sent: 30000, runsAs: 'EVAL, 1 script' })
    // ZCARD returns one integer per check
    expect(vkzsetOutcome({ rate: 300, record: false, read: 'zcard' })).toMatchObject({ kept: 100, reply: 1, sent: 300 })
    // exactly at the limit is still allowed; 120 locks out but 120 members is still a listpack; 150 passes 128
    expect(vkzsetOutcome({ ...base, rate: 90 })).toMatchObject({ allowed: 90, blocked: 0 })
    expect(vkzsetOutcome({ ...base, rate: 120 })).toMatchObject({ allowed: 0, kept: 120, encoding: 'listpack' })
    expect(vkzsetOutcome({ ...base, rate: 150, read: 'zcard' })).toMatchObject({ kept: 150, encoding: 'btree', reply: 1 })
    expect(vkzsetOutcome({ ...base, rate: 600, record: false })).toMatchObject({ kept: 100, allowed: 100, blocked: 500, encoding: 'listpack' })
  })
  it('redelivers a crashed consumer\'s entries after min-idle-time, loses them to MAXLEN ~ trimming first and claims from a slow consumer too soon (Valkey XAUTOCLAIM, Dapr issue 4599)', () => {
    const base = { fault: 'crash', idle: 60, maxlen: 10000 } as const
    // 100 XADDs a second: MAXLEN ~ 10000 keeps c2's batch 100 s, so c1 claims all 10 at 60 s
    expect(vkstreamOutcome(base)).toMatchObject({ window: 100, redelivered: 10, waited: 60, deliveryCount: 2, lost: 0, deletedIds: 0, c2Ack: null })
    // MAXLEN ~ 5000 keeps it 50 s: trimmed while pending, XAUTOCLAIM returns 10 deleted IDs
    expect(vkstreamOutcome({ ...base, maxlen: 5000 })).toMatchObject({ window: 50, redelivered: 0, lost: 10, deletedIds: 10, waited: null, deliveryCount: 1 })
    // claiming at 30 s comes first; a claim exactly at the trim still finds the entries
    expect(vkstreamOutcome({ ...base, maxlen: 5000, idle: 30 })).toMatchObject({ redelivered: 10, lost: 0, waited: 30 })
    expect(vkstreamOutcome({ ...base, maxlen: 5000, idle: 50 })).toMatchObject({ redelivered: 10, lost: 0 })
    // a live consumer needing 45 s is claimed from at 30 s: processed twice, its XACK replies 0
    expect(vkstreamOutcome({ ...base, maxlen: 5000, idle: 30, fault: 'slow' })).toMatchObject({ twice: 10, c2Ack: 0, lost: 0 })
    expect(vkstreamOutcome({ ...base, maxlen: 5000, idle: 60, fault: 'slow' })).toMatchObject({ twice: 0, c2Ack: 10, redelivered: 0, deletedIds: 0 })
    // XCLAIM to itself with JUSTID every min-idle-time / 2 keeps the entries from being claimed
    expect(vkstreamOutcome({ ...base, maxlen: 5000, idle: 30, fault: 'keepalive' })).toMatchObject({ twice: 0, c2Ack: 10, redelivered: 0, keepalives: 2 })
    // trimmed while c2 still works: the next keep-alive drops the IDs from the PEL, so c2's XACK replies 0
    expect(vkstreamOutcome({ ...base, maxlen: 1000, fault: 'keepalive' })).toMatchObject({ keepaliveDropped: true, c2Ack: 0, lost: 0 })
  })
  it('loses increments with GET then SET, keeps them with INCR, leaks a counter without EXPIRE and bounds it with INCREX (Valkey 9.2 INCR, SET and INCREX docs)', () => {
    const base = { method: 'incr', servers: 3, crash: false } as const
    // 30 INCRs from 3 servers: replies 1 to 30, the first 10 admitted, TTL set on reply 1
    expect(vkstrOutcome(base)).toMatchObject({ counter: 30, admitted: 10, rejected: 20, over: 0, lost: 0, ttl: 60, allowed2: 10, invites: 20 })
    // GET then SET in rounds: every server in a round reads the same value and stores it plus one
    expect(vkstrOutcome({ ...base, method: 'getset' })).toMatchObject({ counter: 10, admitted: 30, over: 20, lost: 20, ttl: 60 })
    expect(vkstrOutcome({ ...base, method: 'getset', servers: 2 })).toMatchObject({ counter: 15, admitted: 20, over: 10, lost: 15 })
    expect(vkstrOutcome({ ...base, method: 'getset', servers: 1 })).toMatchObject({ counter: 30, admitted: 10, lost: 0 })
    expect(vkstrOutcome({ ...base, method: 'getset', servers: 6 })).toMatchObject({ counter: 5, lost: 25 })
    // the server that got reply 1 dies before EXPIRE: TTL -1, minute 2 refused
    expect(vkstrOutcome({ ...base, crash: true })).toMatchObject({ ttl: -1, leaked: true, allowed2: 0, counter2: 40, invites: 10 })
    // INCREX EX 60 ENX UBOUND 10: one command, the counter stops at the bound
    expect(vkstrOutcome({ ...base, method: 'increx', crash: true })).toMatchObject({ counter: 10, admitted: 10, lost: 0, ttl: 60, leaked: false, allowed2: 10 })
  })
  it('stores a million photos as string keys, hashes or listpack buckets, and converts buckets past hash-max-listpack-entries (Valkey 9.2.2 valkey.conf, t_hash.c; Instagram)', () => {
    const base = { shape: 'strings', fields: 1, limit: 512 } as const
    // one string key per photo: a 48-byte object plus a keyspace slot, 262144 buckets of 64 bytes
    expect(vkcollOutcome(base)).toMatchObject({ keys: 1000000, encoding: 'embstr', objectBytes: 48, table: 16.8, memory: 64.8, saved: 0 })
    // buckets of 100 photos: 10000 listpacks of 100 fields
    expect(vkcollOutcome({ ...base, shape: 'bucket100' })).toMatchObject({ keys: 10000, perHash: 100, encoding: 'listpack', bodyBytes: 2048, memory: 20.9, saved: 68 })
    // Instagram's buckets of 1000 pass the default 512 and become hashtables; 1024 keeps them listpacks
    expect(vkcollOutcome({ ...base, shape: 'bucket1000' })).toMatchObject({ keys: 1000, perHash: 1000, encoding: 'hashtable', converted: true, memory: 48.5, saved: 25 })
    expect(vkcollOutcome({ ...base, shape: 'bucket1000', limit: 1024 })).toMatchObject({ encoding: 'listpack', bodyBytes: 24576, memory: 24.6, scansNum: 1000 })
    // a hash for a one-field photo costs more than a string key; with 4 fields it saves half
    expect(vkcollOutcome({ ...base, shape: 'hash' })).toMatchObject({ keys: 1000000, memory: 80.8, saved: -25 })
    expect(vkcollOutcome({ ...base, shape: 'hash', fields: 4 })).toMatchObject({ memory: 128.8, saved: 50, stringsMemory: 259.1 })
    // 6 fields in buckets of 100: 600 fields, converted at 512, listpacks at 1024
    expect(vkcollOutcome({ ...base, shape: 'bucket100', fields: 6 })).toMatchObject({ perHash: 600, encoding: 'hashtable', memory: 275.3 })
    expect(vkcollOutcome({ ...base, shape: 'bucket100', fields: 6, limit: 1024 })).toMatchObject({ encoding: 'listpack', memory: 123.3 })
    expect(vkcollOutcome({ ...base, shape: 'bucket100' })).toMatchObject({ read: 'HMGET, 1 field', expire: 'HEXPIRE, 1 field', whole: 'HGETALL: 100 fields' })
  })
  it('drops messages for a crashed or over-limit subscriber, keeps jobs in a list and recovers them from a BLMOVE processing list (valkey.conf output buffer limits, LMOVE reliable queue)', () => {
    const base = { transport: 'channel', away: 10, crash: false } as const
    // 1000 messages of 1 KiB a second: about 1 MB a second into a paused subscriber's output buffer
    expect(vkmsgOutcome(base)).toMatchObject({ lost: 0, bufferPeak: 9.8, delivered: 10000, softAt: 8.2, hardAt: 32.8, closedAt: null, connection: 'open' })
    expect(vkmsgOutcome({ ...base, away: 30 })).toMatchObject({ lost: 0, bufferPeak: 29.3, connection: 'open' })
    // the 32mb hard limit closes the client at 32.8 s: everything of the pause is lost
    expect(vkmsgOutcome({ ...base, away: 40 })).toMatchObject({ lost: 40000, bufferPeak: 32, closedAt: 32.8, delivered: 0 })
    expect(vkmsgOutcome({ ...base, crash: true })).toMatchObject({ lost: 10005, bufferPeak: 0, connection: 'closed by the crash' })
    // a list keeps the backlog; BRPOP loses the 5 jobs in hand, BLMOVE keeps them in the processing list
    expect(vkmsgOutcome({ transport: 'list', away: 40, crash: false })).toMatchObject({ lost: 0, waiting: 40000, recovered: 0 })
    expect(vkmsgOutcome({ transport: 'list', away: 40, crash: true })).toMatchObject({ lost: 5, waiting: 40000, recovered: 0 })
    expect(vkmsgOutcome({ transport: 'reliable', away: 40, crash: true })).toMatchObject({ lost: 0, waiting: 40000, recovered: 5, processing: 5 })
  })
  it('evicts idle sessions from a shared allkeys-lru instance, refuses writes under noeviction and sizes a sessions instance by logins x TTL (Valkey key eviction docs, GitLab Redis classes)', () => {
    const base = { placement: 'shared', policy: 'allkeys-lru', ttl: 30 } as const
    // 500 MB cache + 400 MB burst + 120 MB of sessions in 1000 MB: LRU takes 20 MB of idle sessions
    expect(vksessOutcome(base)).toMatchObject({ sessMb: 120, over: 20, loggedOut: 5000, refusedMb: 0, live: 25000, lastIdle: 25, cacheUsed: 1000, cacheEvicted: 0 })
    // every key has a TTL, so volatile-lru picks from the same keys
    expect(vksessOutcome({ ...base, policy: 'volatile-lru' })).toMatchObject({ loggedOut: 5000 })
    expect(vksessOutcome({ ...base, ttl: 60 })).toMatchObject({ loggedOut: 35000, live: 25000 })
    expect(vksessOutcome({ ...base, ttl: 120 }).loggedOut).toBe(95000)
    expect(vksessOutcome({ ...base, ttl: 20 })).toMatchObject({ over: 0, loggedOut: 0 })
    // noeviction: nobody logged out, the writes over the limit get OOM
    expect(vksessOutcome({ ...base, policy: 'noeviction' })).toMatchObject({ loggedOut: 0, refusedMb: 20, live: 30000 })
    // a 760mb cache instance and a 240mb sessions instance
    expect(vksessOutcome({ ...base, placement: 'separate', policy: 'noeviction' })).toMatchObject({ loggedOut: 0, refusedMb: 0, cacheEvicted: 140, sessUsed: 120, cacheUsed: 760 })
    expect(vksessOutcome({ placement: 'separate', policy: 'noeviction', ttl: 120 })).toMatchObject({ sessMb: 480, refusedMb: 240, loginsRefused: 60000, live: 60000 })
    expect(vksessOutcome({ placement: 'separate', policy: 'allkeys-lru', ttl: 120 })).toMatchObject({ loggedOut: 60000, lastIdle: 60, refusedMb: 0 })
  })
  it('lets a stalled holder outlive its PX TTL, keeps DELIFEQ from deleting a successor lock that DEL deletes, and loses the lock when the primary fails before replicating (Valkey distlock, DELIFEQ, WAIT)', () => {
    const base = { stall: 0, delifeq: true, fault: 'none' } as const
    // a 45 s job under a 60 s TTL: one holder at a time, every release deletes its own key
    expect(vklockOutcome(base)).toMatchObject({ overlap: 0, most: 1, foreign: 0, aEnd: 45 })
    // a 30 s stall: the key expires at 60 s, B takes it, A's DELIFEQ at 75 s returns 0
    const stalled = vklockOutcome({ ...base, stall: 30 })
    expect(stalled).toMatchObject({ overlap: 15, most: 2, foreign: 0 })
    expect(stalled.release('A')).toMatchObject({ at: 75, result: '0, not its token', deleted: null })
    // plain DEL: A deletes B's lock, C takes it, B deletes C's: 45 s with two holders
    const del = vklockOutcome({ ...base, stall: 30, delifeq: false })
    expect(del).toMatchObject({ overlap: 45, foreign: 2 })
    expect(del.hold('C')).toMatchObject({ from: 75, to: 120 })
    // ending exactly at the TTL is no overlap
    expect(vklockOutcome({ ...base, stall: 15 })).toMatchObject({ overlap: 0, most: 1 })
    // the SET never reached the replica: B takes the lock on the promoted replica at 31 s, no stall needed
    expect(vklockOutcome({ ...base, fault: 'lost' })).toMatchObject({ overlap: 14, most: 2, promotedAt: 31, replicaHasKey: false })
    // WAIT 1 got the key to the replica first: the same deadline survives, only the stall still hurts
    expect(vklockOutcome({ ...base, fault: 'waited' })).toMatchObject({ overlap: 0, promotedAt: 31, replicaHasKey: true })
    expect(vklockOutcome({ ...base, fault: 'waited', stall: 20 })).toMatchObject({ overlap: 5 })
  })
  it('pays one round trip per batch, and queues a whole batch of replies against maxmemory (Valkey pipelining docs, evict.c 9.2.2)', () => {
    const base = { batch: 1, rtt: 'zone' as const, limit: false }
    // one GET at a time at 0.5 ms: a million round trips, 500 s waiting, 10 s of server time
    expect(vkpipeOutcome(base)).toMatchObject({ roundTrips: 1000000, networkS: 500, serverS: 10, totalS: 510, perSecond: 1961, oom: false })
    // batches of 10000: 100 round trips, 1.05 s, 1.0 MB of replies queued at a time
    expect(vkpipeOutcome({ ...base, batch: 10000 })).toMatchObject({ roundTrips: 100, totalS: 1.0509, queuedMb: 1.03, overMb: 0, done: true })
    // one batch of everything: 103 MB of replies, 960 + 103 MB is over maxmemory 1gb, other writes refused
    expect(vkpipeOutcome({ ...base, batch: 1000000 })).toMatchObject({ roundTrips: 1, queuedMb: 103, usedPeakMb: 1063, overMb: 39, oom: true, done: true })
    // maxmemory-clients 5% (51.2 MB) evicts the job's client instead; 100000 stays under it
    expect(vkpipeOutcome({ ...base, batch: 1000000, limit: true })).toMatchObject({ evicted: true, done: false, queuedMb: 51.2, overMb: 0 })
    expect(vkpipeOutcome({ ...base, batch: 100000, limit: true })).toMatchObject({ evicted: false, queuedMb: 10.3 })
    // the round trip sets the batch size that matters: 50 ms, batches of 1000 take 51 s, one at a time almost 14 hours
    expect(vkpipeOutcome({ ...base, rtt: 'region', batch: 1000 }).totalS).toBe(51.009)
    expect(vkpipeOutcome({ ...base, rtt: 'region' }).totalS).toBe(50010)
    expect(vkpipeOutcome({ ...base, rtt: 'host' }).totalS).toBe(110)
  })
  it('lets one EXEC per round run under WATCH, overdraws without it and keeps half a transfer on a runtime error (Valkey 9.2 transactions, multi.c)', () => {
    const base = { clients: 6, watch: true, fault: 'valid' } as const
    // one EXEC per round runs: 6 + 5 + 4 = 15 calls for the 3 transfers of 30 that fit in 100
    expect(vkwatchOutcome(base)).toMatchObject({ execCalls: 15, nulls: 12, ran: 3, declined: 3, balanceA: 10, creditedB: 90, missing: 0, retriesPerSuccess: 4 })
    // without WATCH every EXEC runs on the stale read of 100
    expect(vkwatchOutcome({ ...base, watch: false })).toMatchObject({ execCalls: 6, nulls: 0, ran: 6, balanceA: -80, overdrawn: 80, creditedB: 180 })
    expect(vkwatchOutcome({ ...base, clients: 3, watch: false })).toMatchObject({ balanceA: 10, overdrawn: 0 })
    // contention: 12 + 11 + 10 calls for the same 3 transfers
    expect(vkwatchOutcome({ ...base, clients: 12 })).toMatchObject({ execCalls: 33, nulls: 30, retriesPerSuccess: 10, declined: 9 })
    expect(vkwatchOutcome({ ...base, clients: 1 })).toMatchObject({ execCalls: 1, nulls: 0, balanceA: 70 })
    // WRONGTYPE while EXEC runs: DECRBY stays, nothing is rolled back
    expect(vkwatchOutcome({ ...base, clients: 12, fault: 'runtime' })).toMatchObject({ ran: 3, errors: 3, balanceA: 10, creditedB: 0, missing: 90 })
    // an error while queuing: EXECABORT, nothing runs
    expect(vkwatchOutcome({ ...base, clients: 12, fault: 'queued' })).toMatchObject({ execCalls: 12, nulls: 0, ran: 0, errors: 12, balanceA: 100, missing: 0 })
  })
  it('answers BUSY past busy-reply-threshold, kills only a script that has not written and is never interrupted at 0 (Valkey 9.2.2 script.c)', () => {
    const base = { script: 'long', threshold: 5, writes: false } as const
    // the 8 s loop at the default 5000 ms: 5 s of silence, then BUSY until it ends, 1000 commands a second
    expect(vkluaOutcome(base)).toMatchObject({ end: 'finished', silent: 5, busyErrors: 3000, servedAt: 8, restarts: 0 })
    expect(vkluaOutcome({ ...base, threshold: 2 })).toMatchObject({ silent: 2, busyErrors: 6000, servedAt: 8 })
    expect(vkluaOutcome({ ...base, threshold: 8 })).toMatchObject({ silent: 8, busyErrors: 0, busyMode: false })
    // a runaway loop that only read: SCRIPT KILL 30 s after the first BUSY error
    expect(vkluaOutcome({ ...base, script: 'runaway' })).toMatchObject({ end: 'killed', killReply: 'OK', busyErrors: 30000, servedAt: 35, restarts: 0 })
    // after one write: UNKILLABLE, SHUTDOWN NOSAVE, the script cache is gone
    expect(vkluaOutcome({ ...base, script: 'runaway', writes: true })).toMatchObject({ end: 'shutdown', killReply: 'UNKILLABLE', restarts: 1, servedAt: null, replicaGets: 'nothing: never sent' })
    expect(vkluaOutcome({ ...base, script: 'runaway', writes: true }).scriptCache).toContain('NOSCRIPT')
    // 0 disables the mechanism: no BUSY error, nothing read, the loop never stops
    expect(vkluaOutcome({ ...base, script: 'runaway', writes: true, threshold: 0 })).toMatchObject({ end: 'never', busyErrors: 0, silent: null, servedAt: null })
    expect(vkluaOutcome({ ...base, threshold: 0 })).toMatchObject({ silent: 8, busyErrors: 0 })
    // a rate-limit check ends long before any threshold
    expect(vkluaOutcome({ ...base, script: 'rate', writes: true })).toMatchObject({ end: 'finished', busyErrors: 0, replicaGets: 'MULTI/EXEC at the end' })
  })
  it('frees a big hash on the main thread only when DEL is synchronous, and logs slow and large-reply commands (Valkey 9.2.2 db.c, lazyfree.c, valkey.conf)', () => {
    const base = { command: 'del', fields: 1000, lazy: true } as const
    // Valkey 8.0+ default lazyfree-lazy-user-del yes: DEL unlinks the key, the lazyfree thread frees 1000000 fields
    expect(vkbigOutcome(base)).toMatchObject({ lazyPath: true, blockedMs: 0.01, freedMain: 0, freedBg: 1000000, bgMs: 1000, slow: 0, heldGets: 0 })
    // lazy freeing off: 1 us a field on the main thread, 10000 GETs a second held up, one slow log entry
    expect(vkbigOutcome({ ...base, lazy: false })).toMatchObject({ lazyPath: false, blockedMs: 1000, execUs: 1000000, freedMain: 1000000, freedBg: 0, slow: 1, heldGets: 10000 })
    expect(vkbigOutcome({ ...base, lazy: false, fields: 2500 })).toMatchObject({ blockedMs: 2500, heldGets: 25000 })
    // UNLINK ignores lazyfree-lazy-user-del
    expect(vkbigOutcome({ ...base, command: 'unlink', lazy: false })).toMatchObject({ lazyPath: true, blockedMs: 0.01, freedBg: 1000000, slow: 0 })
    // HGETALL frees nothing: 0.5 us a field and a 40 MB reply, slow and large-reply entries, the key stays
    expect(vkbigOutcome({ ...base, command: 'hgetall' })).toMatchObject({ blockedMs: 500, slow: 1, largeReply: 1, replyMb: 40, freedBg: 0, keyLeft: true })
    // the slow log threshold is 10000 us: 100 thousand fields with DEL off is 100000 us, logged
    expect(vkbigOutcome({ ...base, lazy: false, fields: 100 })).toMatchObject({ execUs: 100000, slow: 1 })
  })
  it('blocks every client for the whole KEYS or SCAN script and pauses only one page at a time from the app (valkey.io KEYS and SCAN, db.c and valkey.conf 9.2.2, Drupal Redis module)', () => {
    const base = { walk: 'keys-eval', keys: 1.5, count: 100 } as const
    // KEYS walks 1.5M keys in 60 ms, the 600000 DELs take 6000 ms, all in one script; BUSY after busy-reply-threshold 5000 ms
    expect(vkscanOutcome(base)).toMatchObject({ matched: 600000, visited: 1500000, blockMs: 6060, calls: 1, waitMs: 5000, busy: true, busyMs: 1060, stale: 0 })
    // a SCAN loop inside the same script blocks exactly as long
    expect(vkscanOutcome({ ...base, walk: 'scan-eval' })).toMatchObject({ blockMs: 6060, calls: 1, busyMs: 1060 })
    // the loop in the app: one SCAN and one DEL per page of COUNT keys
    expect(vkscanOutcome({ ...base, walk: 'scan-app' })).toMatchObject({ blockMs: 0.404, calls: 30000, clearS: 12.06, busy: false, waitMs: 0.404 })
    expect(vkscanOutcome({ ...base, walk: 'scan-app', count: 10 })).toMatchObject({ blockMs: 0.04, calls: 300000, clearS: 66.06 })
    expect(vkscanOutcome({ ...base, walk: 'scan-app', count: 1000 })).toMatchObject({ blockMs: 4.04, calls: 3000, clearS: 6.66 })
    expect(vkscanOutcome({ ...base, walk: 'scan-app', count: 10000 })).toMatchObject({ blockMs: 40.4, calls: 300, clearS: 6.12 })
    // no walk: one SET of a timestamp; the old entries stay with a TTL of up to a year
    expect(vkscanOutcome({ ...base, walk: 'timestamp' })).toMatchObject({ visited: 0, calls: 1, stale: 600000, staleTtl: 31536000, busy: false })
    // smaller and bigger instances
    expect(vkscanOutcome({ ...base, keys: 0.5 })).toMatchObject({ blockMs: 2020, busy: false, waitMs: 2020 })
    expect(vkscanOutcome({ ...base, keys: 10 })).toMatchObject({ blockMs: 40400, busyMs: 35400, clearS: 40.4 })
  })
  it('evicts only keys with a TTL under volatile policies and fails like noeviction once they run out (Valkey key eviction)', () => {
    const base = { policy: 'volatile-lru', ttlPct: 20, rate: 1000 } as const
    // 20000 keys with a TTL drain at 800 a second: empty at 25 s, then every write is refused
    expect(vkevictOutcome(base)).toMatchObject({ writes: 60000, accepted: 25000, oom: 35000, oomAt: 25, evicted: 25000, cartsLost: 0, poolLeft: 0 })
    expect(vkevictOutcome({ ...base, policy: 'volatile-ttl' })).toMatchObject({ oom: 35000, oomAt: 25 })
    // noeviction evicts nothing; volatile with no TTL keys behaves the same
    expect(vkevictOutcome({ ...base, policy: 'noeviction' })).toMatchObject({ oom: 60000, oomAt: 0, evicted: 0 })
    expect(vkevictOutcome({ ...base, ttlPct: 0 })).toMatchObject({ oom: 60000, oomAt: 0, evicted: 0 })
    // allkeys-lru never refuses but evicts carts in proportion
    expect(vkevictOutcome({ ...base, policy: 'allkeys-lru' })).toMatchObject({ oom: 0, oomAt: null, evicted: 60000, cartsLost: 48000 })
    // more TTLs: 50000 keys drain at 500 a second, 100 s, longer than the minute
    expect(vkevictOutcome({ ...base, ttlPct: 50 })).toMatchObject({ oom: 0, oomAt: null, cartsLost: 0, poolLeft: 20000 })
    // the rate changes when the pool empties, not how many writes it takes
    expect(vkevictOutcome({ ...base, rate: 1600 })).toMatchObject({ accepted: 25000, oomAt: 15.6 })
    expect(vkevictOutcome({ policy: 'volatile-ttl', ttlPct: 20, rate: 500 })).toMatchObject({ oom: 5000, oomAt: 50 })
  })
  it('loses the writes since the last save point or fsync and loads the AOF when both are on (Valkey persistence docs, valkey.conf 9.2.2)', () => {
    const base = { mode: 'rdb', fsync: 'everysec', rate: 1000 } as const
    // default save points: at 1000 writes a second 60 10000 fires first, every 60 s
    expect(vkpersistOutcome(base)).toMatchObject({ snapshotEvery: 60, lost: 60000, loads: 'dump.rdb', restart: 30, forksPerHour: 60, fsyncs: 0 })
    // at 50 a second 10000 changes take 200 s; at 1 a second the 300 100 point wins
    expect(vkpersistOutcome({ ...base, rate: 50 })).toMatchObject({ snapshotEvery: 200, lost: 10000, savePoint: 'save 60 10000' })
    expect(vkpersistOutcome({ ...base, rate: 1 })).toMatchObject({ snapshotEvery: 300, lost: 300, savePoint: 'save 300 100' })
    // AOF everysec: about 1 s lost; the restart loads the RDB base and replays an hour of commands
    expect(vkpersistOutcome({ ...base, mode: 'aof' })).toMatchObject({ lost: 1000, fsyncs: 1, replay: 3600000, restart: 48, loads: 'appendonlydir', forksPerHour: 0 })
    // always: nothing acknowledged lost, an fsync per write; no: the kernel's 30 s
    expect(vkpersistOutcome({ ...base, mode: 'aof', fsync: 'always' })).toMatchObject({ lost: 0, fsyncs: 1000 })
    expect(vkpersistOutcome({ ...base, mode: 'aof', fsync: 'no' })).toMatchObject({ lost: 30000, fsyncs: 0 })
    // both on: the AOF wins at restart and snapshots still fork
    expect(vkpersistOutcome({ ...base, mode: 'both', fsync: 'no' })).toMatchObject({ lost: 30000, loads: 'appendonlydir', forksPerHour: 60, restart: 48 })
    expect(vkpersistOutcome({ ...base, mode: 'none' })).toMatchObject({ lost: null, loads: 'nothing', restart: 0, forksPerHour: 0 })
  })
  it('loses the writes a partitioned primary acknowledged, fences it with min-replicas-to-write, refuses writes when too many replicas are required, and leaves pinned clients on a read-only replica (Valkey Sentinel docs, valkey.conf, replication.c)', () => {
    const base = { fault: 'partition', minrep: 0, discover: true } as const
    // the cut-off Valkey 1 answers OK for 60 s and drops all of it at the heal; app server 2 waits 31 s for the promotion
    expect(vksentOutcome(base)).toMatchObject({ total: 18000, kept: 8900, lost: 6000, noreplicas: 0, readonly: 0, unreachable: 3100, promotedAt: 31, primaryAtEnd: 'v2', onOldPrimary: 0 })
    // min-replicas-to-write 1, max lag 10: refused from 10 s, only the first 1000 are lost
    expect(vksentOutcome({ ...base, minrep: 1 })).toMatchObject({ kept: 8900, lost: 1000, noreplicas: 5000, firstRefusal: 10 })
    // 2 does not shorten the window, and also stops the promoted Valkey 2 until Valkey 1 rejoins
    expect(vksentOutcome({ ...base, minrep: 2 })).toMatchObject({ kept: 6000, lost: 1000, noreplicas: 7900 })
    // pinned to Valkey 1's address: timeouts until the heal, then READONLY from the demoted Valkey 1
    expect(vksentOutcome({ ...base, minrep: 1, discover: false })).toMatchObject({ kept: 0, lost: 1000, noreplicas: 5000, readonly: 6000, unreachable: 6000, onOldPrimary: 2 })
    // one replica down and no partition: 2 refuses every write for 50 s, 1 refuses none
    expect(vksentOutcome({ fault: 'replica', minrep: 2, discover: true })).toMatchObject({ kept: 8000, lost: 0, noreplicas: 10000, promotedAt: null })
    expect(vksentOutcome({ fault: 'replica', minrep: 1, discover: true })).toMatchObject({ kept: 18000, noreplicas: 0 })
    expect(vksentOutcome({ fault: 'none', minrep: 2, discover: false })).toMatchObject({ kept: 18000, lost: 0 })
  })
  it('routes by the client slot map: one MOVED and a reload, one MOVED per slot, CROSSSLOT before MOVED and one hot tag (Valkey cluster spec, cluster.c 9.2.2)', () => {
    const base = { client: 'full', keys: 'tag', shards: 4 } as const
    // 4096 slots moved to primary D; {user:42} is slot 15880, moved from C to D; one MOVED, one reload
    expect(vkclusOutcome(base)).toMatchObject({ moved: 4096, movedFirst: 1, reloads: 1, wrong: 0, crossRate: 0, served: 30000, busiest: 'D', busiestLoad: 7521, busiestShare: 25.1, slotsInUse: 7607 })
    expect(vkclusOutcome(base).example).toMatchObject({ slots: [15880, 15880], owner: 'D', oldOwner: 'C' })
    // one slot per MOVED: one redirect per moved slot in use, the unused moved slots stay wrong
    expect(vkclusOutcome({ ...base, client: 'slot' })).toMatchObject({ movedFirst: 1914, movedAfter: 0, wrong: 2182, roundTrips: 1.001 })
    // no map: everything to primary A first, three in four redirected every second
    expect(vkclusOutcome({ ...base, client: 'none' })).toMatchObject({ movedAfter: 22503, roundTrips: 1.75, wrong: null })
    // untagged keys: CROSSSLOT for every request, checked before the owner, so no MOVED and no reload
    expect(vkclusOutcome({ ...base, keys: 'plain' })).toMatchObject({ crossRate: 30000, served: 0, movedFirst: 0, reloads: 0, wrong: 4096 })
    expect(vkclusOutcome({ ...base, keys: 'plain' }).example.slots).toEqual([12984, 9133])
    // one {shop} tag: slot 3808, one primary takes everything at any size
    expect(vkclusOutcome({ ...base, keys: 'hot', shards: 6 })).toMatchObject({ busiestShare: 100, busiestLoad: 30000, slotsInUse: 1, moved: 8191 })
    expect(vkclusOutcome({ ...base, shards: 6 })).toMatchObject({ busiestShare: 16.7, busiestLoad: 5022 })
    expect(vkclusOutcome({ ...base, shards: 3 })).toMatchObject({ moved: 0, movedFirst: 0, busiestShare: 33.4 })
  })
  it('lets FLUSHALL past a key pattern, denies PING without @connection and keeps 128 ACL LOG entries (Valkey 9.2.2 acl.c, commands.def)', () => {
    const base = { rules: 'all', mistake: 'flushall', jobUser: false } as const
    // +@all ~*: the job's FLUSHALL deletes all 50000 keys and nothing is denied
    expect(vkaclOutcome(base)).toMatchObject({ lost: 50000, sessionsLeft: 0, appMayName: 50000, denied: 0, logEntries: 0 })
    // ~cache:* does not stop FLUSHALL (no key arguments, in @write); PING is not in @read or @write
    expect(vkaclOutcome({ ...base, rules: 'rw' })).toMatchObject({ lost: 50000, appMayName: 30000, healthDenied: 20, denied: 1200, logEntries: 1, newest: 'ping by cache-svc' })
    // -@dangerous refuses FLUSHALL and KEYS; +@connection gives PING back
    expect(vkaclOutcome({ ...base, rules: 'nodanger' })).toMatchObject({ lost: 0, healthDenied: 20, logEntries: 2 })
    expect(vkaclOutcome({ ...base, rules: 'least' })).toMatchObject({ lost: 0, healthDenied: 0, denied: 1, logEntries: 1, reason: 'command' })
    // 20000 key denials of different keys do not fold: the log keeps acllog-max-len 128; SCAN still lists the names
    expect(vkaclOutcome({ ...base, rules: 'least', mistake: 'unlink' })).toMatchObject({ lost: 0, denied: 20000, logEntries: 128, logFull: true, reason: 'key', namesListed: 20000 })
    expect(vkaclOutcome({ ...base, mistake: 'unlink' })).toMatchObject({ lost: 20000, sessionsLeft: 0, logEntries: 0 })
    // KEYS * is in @read: a key pattern does not filter the names it returns
    expect(vkaclOutcome({ ...base, rules: 'rw', mistake: 'keys' })).toMatchObject({ lost: 0, namesListed: 20000 })
    // the job's own user (~cache:* +scan +unlink) refuses FLUSHALL whatever cache-svc may do
    expect(vkaclOutcome({ ...base, jobUser: true })).toMatchObject({ lost: 0, jobAs: 'cleanup-job', newest: 'flushall by cleanup-job' })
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
    const kube = SOFTWARE.find((product) => product.id === 'kubernetes')!.page.levels.find((level) => level.track === 'cloud' && level.name === 'Clusters on demand')!
    for (const id of [...Object.keys(CACHE_LEARNING_TOPICS), ...(kube.items as string[])]) {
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
