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
import { vkgossipOutcome } from '@runeazy/learn-engine/sim/scenarios/vkiGossip'
import { vkslotOutcome } from '@runeazy/learn-engine/sim/scenarios/vkiSlots'
import { vksentinOutcome } from '@runeazy/learn-engine/sim/scenarios/vkiSentinel'
import { vkbacklogOutcome } from '@runeazy/learn-engine/sim/scenarios/vkiBacklog'
import { vkmaofOutcome } from '@runeazy/learn-engine/sim/scenarios/vkiManifest'
import { vkaofOutcome } from '@runeazy/learn-engine/sim/scenarios/vkiAof'
import { vkforkOutcome } from '@runeazy/learn-engine/sim/scenarios/vkiFork'
import { vkarenaOutcome } from '@runeazy/learn-engine/sim/scenarios/vkiFragmentation'
import { vksampOutcome } from '@runeazy/learn-engine/sim/scenarios/vkiSampling'
import { vksdsOutcome } from '@runeazy/learn-engine/sim/scenarios/vkiSds'
import { vkqlistOutcome } from '@runeazy/learn-engine/sim/scenarios/vkiQuicklist'
import { vkexpOutcome } from '@runeazy/learn-engine/sim/scenarios/vkiExpiry'
import { vkskipOutcome } from '@runeazy/learn-engine/sim/scenarios/vkiSkiplist'
import { vkpackOutcome } from '@runeazy/learn-engine/sim/scenarios/vkiPacked'
import { vkdictOutcome } from '@runeazy/learn-engine/sim/scenarios/vkiRehash'
import { vkcmdOutcome } from '@runeazy/learn-engine/sim/scenarios/vkiCommands'
import { vkioOutcome } from '@runeazy/learn-engine/sim/scenarios/vkiIoThreads'
import { vkaeOutcome } from '@runeazy/learn-engine/sim/scenarios/vkiEventLoop'
import { vkrespOutcome } from '@runeazy/learn-engine/sim/scenarios/vkiResp'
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
  it('reserves a big argument at its $ line, counts query buffers as used memory and refuses a value above proto-max-bulk-len (Valkey 9.2.2 networking.c, evict.c)', () => {
    const base = { value: '100b', clients: 300, limit: '1gb' } as const
    // 100-byte values: 133-byte frames, 123 per 16 KB read, nothing pending, no private buffer
    expect(vkrespOutcome(base)).toMatchObject({ frame: 133, header: 31, perRead: 123, bigArg: false, totalMb: 0, usedMb: 800, oom: false, closed: 0, writes: 'OK' })
    // 2 MB is at least 32 KB: length + 2 bytes reserved per connection
    expect(vkrespOutcome({ ...base, value: '2mb' })).toMatchObject({ bigArg: true, perClientBytes: 2097154, totalMb: 600, usedMb: 1400, oom: false })
    // 1000 connections: 2000 MB of buffers + 800 MB of keys passes maxmemory 2gb, SET gets -OOM
    expect(vkrespOutcome({ ...base, value: '2mb', clients: 1000 })).toMatchObject({ totalMb: 2000, usedMb: 2800, oom: true, closed: 0, writes: '-OOM, reads still served' })
    expect(vkrespOutcome({ ...base, value: '64kb', clients: 1000 })).toMatchObject({ perClientBytes: 65538, totalMb: 62.5, usedMb: 862.5, oom: false })
    // client-query-buffer-limit counts bytes received: 1mb closes every 2 MB upload; a 64 MB value plus CRLF passes 16mb
    expect(vkrespOutcome({ ...base, value: '2mb', limit: '1mb' })).toMatchObject({ closedAtLimit: true, closed: 300, writes: 'closed at the limit' })
    expect(vkrespOutcome({ value: '64mb', clients: 1, limit: '16mb' })).toMatchObject({ closed: 1 })
    expect(vkrespOutcome({ value: '64mb', clients: 1, limit: '1gb' })).toMatchObject({ closed: 0, usedMb: 864 })
    // 600 MB is above proto-max-bulk-len 512mb: refused at the header, nothing reserved
    expect(vkrespOutcome({ ...base, value: '600mb' })).toMatchObject({ rejected: true, perClientBytes: 0, totalMb: 0, closed: 300, writes: 'Protocol error, closed' })
  })
  it('drains priority links between client events every priority-preemptive-poll-interval-us, never inside one command, and runs timers after the batch (Valkey 9.2.2 ae.c, server.c)', () => {
    const base = { work: 'light', hz: 10, preempt: 2000 } as const
    // 100 ready clients at 10 µs: a 1 ms turn, shorter than the interval, so the PING waits for the next turn
    expect(vkaeOutcome(base)).toMatchObject({ events: 100, turnMs: 1, pingWaitMs: 1, polls: 0, periodMs: 100, idleTimeoutMs: 100, rehashUs: 1000, cronPerSec: 10 })
    // 2000 ready clients: a 20 ms turn, serverCron 20 ms late, a priority poll after events 200, 400, ... 1800
    expect(vkaeOutcome({ ...base, work: 'burst' })).toMatchObject({ turnMs: 20, lastClientMs: 20, cronLateMs: 20, pingWaitMs: 2.01, polls: 9 })
    expect(vkaeOutcome({ ...base, work: 'burst', preempt: 0 })).toMatchObject({ pingWaitMs: 20, polls: 0 })
    expect(vkaeOutcome({ ...base, work: 'burst', preempt: 500 })).toMatchObject({ pingWaitMs: 0.53, polls: 38 })
    expect(vkaeOutcome({ ...base, work: 'burst', preempt: 10000 })).toMatchObject({ pingWaitMs: 10.01, polls: 1 })
    // one 30 ms command first: the clock is checked only after it returns
    expect(vkaeOutcome({ ...base, work: 'slow' })).toMatchObject({ events: 101, turnMs: 31, pingWaitMs: 30, polls: 1, lastClientMs: 31 })
    expect(vkaeOutcome({ ...base, work: 'slow', preempt: 500 }).pingWaitMs).toBe(30)
    expect(vkaeOutcome({ ...base, work: 'slow', preempt: 0 }).pingWaitMs).toBe(31)
    // hz: serverCron every 1000 / hz ms, at most once per turn; rehash budget 1000000 / hz / 100 µs
    expect(vkaeOutcome({ ...base, work: 'burst', hz: 100 })).toMatchObject({ periodMs: 10, cronPerSec: 50, rehashUs: 100 })
    expect(vkaeOutcome({ ...base, hz: 1 })).toMatchObject({ periodMs: 1000, idleTimeoutMs: 1000, rehashUs: 10000, cronPerSec: 1 })
    expect(vkaeOutcome({ ...base, hz: 500 })).toMatchObject({ periodMs: 2, idleTimeoutMs: 2, rehashUs: 20, cronPerSec: 500 })
  })
  it('moves I/O off the main thread until commands fill it, and loses speed with more busy threads than vCPUs (Valkey 9.2.2 io_threads.c, valkey.conf)', () => {
    const base = { threads: 1, command: 'set', vcpus: 16 } as const
    // io-threads 1: 2 us of I/O + 0.8 us of SET on the main thread
    expect(vkioOutcome(base)).toMatchObject({ throughput: 357000, mainActive: 100, activeIo: 0, bottleneck: 'main thread, doing I/O' })
    // the I/O threads are the limit at 2 and 3, the main thread from 4 on; the scaler wakes only 3 of 8
    expect(vkioOutcome({ ...base, threads: 2 }).throughput).toBe(500000)
    expect(vkioOutcome({ ...base, threads: 3 })).toMatchObject({ throughput: 1000000, bottleneck: 'I/O threads' })
    expect(vkioOutcome({ ...base, threads: 9 })).toMatchObject({ throughput: 1176000, speedup: 3.3, activeIo: 3, configuredIo: 8, ioActive: 78, bottleneck: 'main thread, commands' })
    expect(vkioOutcome({ ...base, threads: 4 }).throughput).toBe(1176000)
    // a 25 us script gains almost nothing; a 64 KB GET keeps all 8 busy
    expect(vkioOutcome({ ...base, threads: 9, command: 'lua' })).toMatchObject({ throughput: 40000, speedup: 1.1, activeIo: 1 })
    expect(vkioOutcome({ ...base, threads: 9, command: 'big' })).toMatchObject({ throughput: 667000, speedup: 8.5, activeIo: 8, mainActive: 57 })
    expect(vkioOutcome({ ...base, threads: 5, command: 'big' }).throughput).toBe(333000)
    // 4 vCPUs, one left to the kernel: 4 busy threads on 3 share 75% each; io-threads 3 fits
    expect(vkioOutcome({ ...base, threads: 9, vcpus: 4 })).toMatchObject({ throughput: 882000, share: 75, running: 4, bottleneck: 'CPU cores shared' })
    expect(vkioOutcome({ ...base, threads: 3, vcpus: 4 })).toMatchObject({ throughput: 1000000, share: 100 })
  })
  it('checks arity first, then refuses denyoom commands over maxmemory and write commands on a replica (Valkey 9.2.2 server.c, commands/*.json)', () => {
    const base = { command: 'set', args: 2, node: 'primary' } as const
    // SET page:1 <html>: arity -3 fits, 5 of 5 checks pass, setCommand runs
    expect(vkcmdOutcome(base)).toMatchObject({ arityOk: true, keys: 1, rejection: null, passed: 5, okPerSec: 1000, flags: 'write denyoom' })
    // over maxmemory with noeviction: SET is denyoom, refused with -OOM after lookup, arity and ACL
    expect(vkcmdOutcome({ ...base, node: 'full' })).toMatchObject({ rejection: 'oom', passed: 3, okPerSec: 0, rejectedPerSec: 1000 })
    // DEL is write but not denyoom: it runs on the full primary; its key spec runs to the last argument
    expect(vkcmdOutcome({ ...base, node: 'full', command: 'del' })).toMatchObject({ rejection: null, keys: 2, okPerSec: 1000, changedPerSec: 2000 })
    expect(vkcmdOutcome({ ...base, node: 'full', command: 'del', args: 3 })).toMatchObject({ keys: 3, okPerSec: 1000 })
    // a read-only replica refuses the write flag, and never answers OOM; GET runs there
    expect(vkcmdOutcome({ ...base, node: 'replica', command: 'del' })).toMatchObject({ rejection: 'readonly', passed: 4, okPerSec: 0 })
    expect(vkcmdOutcome({ ...base, node: 'replica' }).rejection).toBe('readonly')
    expect(vkcmdOutcome({ command: 'get', args: 1, node: 'replica' })).toMatchObject({ rejection: null, okPerSec: 1000 })
    // arity is checked before anything that looks at memory or role
    expect(vkcmdOutcome({ command: 'get', args: 2, node: 'full' })).toMatchObject({ rejection: 'arity', passed: 1, keys: 0 })
    expect(vkcmdOutcome({ ...base, args: 1, node: 'replica' })).toMatchObject({ rejection: 'arity', error: "-ERR wrong number of arguments for 'set' command" })
  })
  it('moves one bucket per command plus 1 ms per cron run, keeps both tables until the end and holds back while a fork child runs (Valkey 9.2.2 hashtable.c, server.c)', () => {
    const base = { traffic: 'busy', active: true, save: false } as const
    // 7340032 keys fill 2^20 buckets of 7: one SET allocates 2^21 buckets, 128 MiB, and 64 MiB stays until the end
    expect(vkdictOutcome(base)).toMatchObject({ oldBuckets: 1048576, newBuckets: 2097152, oldMiB: 64, newMiB: 128, overheadBytes: 67108864, fillAfter: 50, commandSteps: 20000, cronSteps: 40000, seconds: 17.5, pauseUs: 1000, oneShotMs: 262.1 })
    // quiet: the cron does almost all of it; off: only commands, and an idle server never finishes
    expect(vkdictOutcome({ ...base, traffic: 'quiet' }).seconds).toBe(26.1)
    expect(vkdictOutcome({ ...base, traffic: 'quiet', active: false })).toMatchObject({ seconds: 5242.9, pauseUs: 0.25, cronSteps: 0 })
    expect(vkdictOutcome({ ...base, active: false }).seconds).toBe(52.4)
    expect(vkdictOutcome({ ...base, traffic: 'idle', active: false })).toMatchObject({ seconds: null, finish: 'never' })
    // a 60 s BGSAVE: policy AVOID, only writes step and the cron skips; the rest moves afterwards
    expect(vkdictOutcome({ ...base, save: true })).toMatchObject({ commandSteps: 4000, cronSteps: 0, movedInSave: 240000, seconds: 73.5 })
    expect(vkdictOutcome({ ...base, traffic: 'quiet', save: true })).toMatchObject({ movedInSave: 2400, seconds: 86 })
  })
  it('keeps small sets as intsets or listpacks and converts them to hashtables for good past the limits (Valkey 9.2.2 t_set.c, intset.c, listpack.c; Salesforce)', () => {
    const base = { kind: 'ints', count: 100, word: false } as const
    // 100 job numbers: an int16 intset, 8 + 200 bytes in jemalloc's 224 class, binary search
    expect(vkpackOutcome(base)).toMatchObject({ encoding: 'intset', widthBytes: 2, intsetRaw: 208, bytes: 224, compares: 7, conversions: 'none' })
    // one 64-bit id widens every element to int64
    expect(vkpackOutcome({ ...base, kind: 'wide' })).toMatchObject({ encoding: 'intset', widthBytes: 8, intsetRaw: 808, bytes: 896, conversions: 'int16 to int64' })
    // a string into an intset of fewer than 128 members: a listpack walked entry by entry
    expect(vkpackOutcome({ ...base, word: true })).toMatchObject({ encoding: 'listpack', listpackRaw: 233, bytes: 256, compares: 101, conversions: 'intset to listpack' })
    // 300 members: the string sends the intset straight to a hashtable presized for 301
    expect(vkpackOutcome({ ...base, count: 300, word: true })).toMatchObject({ encoding: 'hashtable', buckets: 64, sdsBytes: 2432, bytes: 6528, sremBack: 'stays hashtable' })
    expect(vkpackOutcome({ ...base, count: 300 })).toMatchObject({ encoding: 'intset', bytes: 640, compares: 9 })
    // set-max-intset-entries 512: 500 stays, 600 converts
    expect(vkpackOutcome({ ...base, count: 500 })).toMatchObject({ encoding: 'intset', intsetRaw: 1008, bytes: 1024 })
    expect(vkpackOutcome({ ...base, count: 600 })).toMatchObject({ encoding: 'hashtable', buckets: 128, bytes: 12992 })
    // strings: a listpack up to set-max-listpack-entries 128, then a hashtable
    expect(vkpackOutcome({ ...base, kind: 'text' })).toMatchObject({ encoding: 'listpack', listpackRaw: 2607, bytes: 3072 })
    expect(vkpackOutcome({ ...base, kind: 'text', count: 150 })).toMatchObject({ encoding: 'hashtable', buckets: 32, bytes: 6848, conversions: 'listpack to hashtable' })
  })
  it('passes about 3 skiplist nodes per level at p = 1/4, jumps a deep LIMIT offset with spans since 8.0 and walks it at 7.2.4 (Valkey t_zset.c 9.1.5, fbtree 9.2.2)', () => {
    const base = { command: 'zadd', members: 1000000, version: 'v91' } as const
    // 1000000 members: about 10 levels, 3 nodes per level, the blog's 50.3 B of index per member
    expect(vkskipOutcome(base)).toMatchObject({ encoding: 'skiplist', levels: 10, visited: 30, lookups: 1, perMember: 50.3, wholeMb: 50.3 })
    expect(vkskipOutcome({ ...base, command: 'zscore' })).toMatchObject({ visited: 0, lookups: 1 })
    // LIMIT 500000 10: span jump on 9.1.5, a level-0 walk on 7.2.4, a rank seek in the 9.2.2 B+ tree
    expect(vkskipOutcome({ ...base, command: 'page' })).toMatchObject({ visited: 39, offsetBy: 'span jump', lookups: 0 })
    expect(vkskipOutcome({ ...base, command: 'page', version: 'v72' })).toMatchObject({ visited: 500009, offsetBy: 'walk at level 0', perMember: null, v72Range: [56.3, 58.8] })
    expect(vkskipOutcome({ ...base, command: 'page', version: 'v92' })).toMatchObject({ encoding: 'btree', height: 4, visited: 5, perMember: 32 })
    // 50000000 members: 13 levels, 48 nodes for the page; the B+ tree has 5 levels and 1600 MB of index
    expect(vkskipOutcome({ ...base, command: 'page', members: 50000000 })).toMatchObject({ levels: 13, visited: 48, wholeMb: 2515 })
    expect(vkskipOutcome({ ...base, members: 50000000, version: 'v92' })).toMatchObject({ height: 5, visited: 5, wholeMb: 1600 })
    // up to zset-max-listpack-entries 128 the set is one listpack, read entry by entry
    expect(vkskipOutcome({ ...base, command: 'page', members: 100 })).toMatchObject({ encoding: 'listpack', visited: 59, lookups: 0 })
  })
  it('holds the stale share at 10 - (effort - 1) percent while the time budget lasts, lets reads expire keys first and climbs past it when every cycle hits its limit (Valkey 9.2.2 expire.c, db.c)', () => {
    const base = { rate: 'steady', effort: 1, reads: false } as const
    // 5000 expiring a second, nobody reads: the cycle stops at 10%, checking 10 keys per deletion
    expect(vkexpOutcome(base)).toMatchObject({ perLoop: 20, acceptPct: 10, slowPct: 25, fastUs: 1000, stale: 1000000, stalePct: 10, staleMB: 100, checked: 50000, cpuPct: 2.5, pauseMs: 2.5, regime: 'slow', fast: false })
    // effort 10: 65 keys a loop, 1% accepted, 43% slow share, 3250 us fast cycles; 10 times the checks
    expect(vkexpOutcome({ ...base, effort: 10 })).toMatchObject({ perLoop: 65, acceptPct: 1, slowPct: 43, fastUs: 3250, stale: 100000, checked: 500000, cpuPct: 25, pauseMs: 25 })
    expect(vkexpOutcome({ ...base, effort: 5 })).toMatchObject({ acceptPct: 6, stale: 600000, cpuPct: 4.17 })
    // random reads delete most expired keys on access; the cycle does one loop a run
    expect(vkexpOutcome({ ...base, reads: true })).toMatchObject({ stale: 249750, lazyDeletes: 4995, activeDeletes: 5, checked: 200, cpuPct: 0.01, regime: 'one loop' })
    expect(vkexpOutcome({ ...base, rate: 'busy', reads: true })).toMatchObject({ stale: 1000000, cpuPct: 10, lazyDeletes: 20000 })
    expect(vkexpOutcome({ ...base, rate: 'busy', effort: 5 })).toMatchObject({ regime: 'fast', fast: true })
    // a flood: every slow cycle stops at its 25 ms limit, fast cycles join, the share climbs to 40%
    expect(vkexpOutcome({ ...base, rate: 'flood' })).toMatchObject({ stale: 4000000, stalePct: 40, staleMB: 400, checked: 1250000, cpuPct: 62.5, pauseMs: 25, capped: true, fast: true })
    expect(vkexpOutcome({ ...base, rate: 'flood', effort: 10 })).toMatchObject({ stale: 3496503, cpuPct: 71.5, capped: true })
  })
  it('builds a list as 8 Kb listpack nodes, compresses the inner ones with LZF and walks nodes to the middle (valkey.conf, quicklist.c 9.2.2)', () => {
    const base = { fill: -2, depth: 0, length: 100000 } as const
    // 19-digit IDs, 10 bytes each: a node takes 816 at -2; the listpack becomes a quicklist at push 818
    expect(vkqlistOutcome(base)).toMatchObject({ encoding: 'quicklist', nodes: 123, capacity: 816, memoryKb: 981.3, walkNodes: 61, walkEntries: 222, decompress: 0, lpushMoves: 8161, convertedAt: 817 })
    expect(vkqlistOutcome({ ...base, length: 817 })).toMatchObject({ encoding: 'listpack', nodes: 1, memory: 8177 })
    expect(vkqlistOutcome({ ...base, length: 818 })).toMatchObject({ encoding: 'quicklist', nodes: 2 })
    // depth 1: head and tail plain, 121 inner nodes LZF-compressed; a read in the middle decompresses one node
    expect(vkqlistOutcome({ ...base, depth: 1 })).toMatchObject({ compressed: 121, raw: 2, memoryKb: 797.9, lzfPct: 18.8, decompress: 8167 })
    expect(vkqlistOutcome({ ...base, depth: 3 })).toMatchObject({ compressed: 117, raw: 6 })
    // 64 Kb nodes: 16 nodes, 7 skipped, but 65517 bytes decompressed and up to 65511 bytes shifted by LPUSH
    expect(vkqlistOutcome({ ...base, depth: 1, fill: -5 })).toMatchObject({ nodes: 16, capacity: 6551, walkNodes: 7, decompress: 65517, lpushMoves: 65511 })
    // 16 entries a node: 6250 nodes and their overhead; a positive fill is exact
    expect(vkqlistOutcome({ ...base, fill: 16 })).toMatchObject({ nodes: 6250, walkNodes: 3124, perEntry: 12.44 })
    expect(vkqlistOutcome({ fill: 16, depth: 0, length: 20000 }).nodes).toBe(1250)
    expect(vkqlistOutcome({ ...base, fill: -1 })).toMatchObject({ nodes: 246, capacity: 407 })
  })
  it('embeds a string value while object, key, expire and value fit in 128 bytes, and grows an appended sds by doubling below 1 MB and by 1 MB above (Valkey 9.2.2 object.c, sds.c)', () => {
    const base = { len: 100, write: 'set', ttl: false } as const
    // 8 + 15 (12-byte key) + 104 (sdshdr8 value) = 127: one 128-byte allocation
    expect(vksdsOutcome(base)).toMatchObject({ encoding: 'embstr', allocations: 1, embedSize: 127, usage: 128 })
    // the 8-byte expire field makes it 135: a 48-byte object and a 112-byte sds
    expect(vksdsOutcome({ ...base, ttl: true })).toMatchObject({ encoding: 'raw', allocations: 2, embedSize: 135, objAlloc: 48, sdsAlloc: 112, usage: 160 })
    // APPEND turns the value raw even when it would fit
    expect(vksdsOutcome({ ...base, write: 'append' })).toMatchObject({ encoding: 'raw', usage: 144, grows: 2, commands: 10 })
    // 64 x 1 KB: 5 reallocations; the last one asks for 128 KB and gets the 160 KiB class
    expect(vksdsOutcome({ len: 65536, write: 'append', ttl: true })).toMatchObject({ grows: 5, headerType: 32, sdsAlloc: 163840, free: 98294, usage: 163888 })
    expect(vksdsOutcome({ len: 65536, write: 'set', ttl: true })).toMatchObject({ grows: 0, sdsAlloc: 81920, free: 16374, usage: 81968 })
    // exactly 128 KB: header and null byte push either way into the 160 KiB class
    expect(vksdsOutcome({ len: 131072, write: 'set', ttl: true }).usage).toBe(163888)
    expect(vksdsOutcome({ len: 131072, write: 'append', ttl: true }).usage).toBe(163888)
    // past 1 MB growth adds 1 MB: a 3.5 MiB class, not the 5 MiB doubling would give
    expect(vksdsOutcome({ len: 2097152, write: 'append', ttl: true })).toMatchObject({ grows: 9, sdsAlloc: 3670016, free: 1572854 })
    expect(vksdsOutcome({ len: 2097152, write: 'set', ttl: true }).sdsAlloc).toBe(2621440)
  })
  it('evicts by sampling maxmemory-samples keys into a pool of 16, and lfu-decay-time 0 lets a burst evict its own new keys (Valkey 9.2.2 evict.c, lrulfu.c)', () => {
    const base = { policy: 'allkeys-lru', samples: 5, decay: 1 } as const
    // 1000 keys, key j read at second j; 500 new keys force 500 evictions; true LRU evicts keys 1 to 500
    expect(vksampOutcome(base)).toMatchObject({ trueLru: 428, match: 86, recent: 72, fresh: 0, hitRate: 93, perEviction: 5, cost: 1, pool: 16 })
    // one sample: the pool evicts each key as it enters, the same victims as allkeys-random
    expect(vksampOutcome({ ...base, samples: 1 })).toMatchObject({ match: 39, fresh: 113, hitRate: 70 })
    expect(vksampOutcome({ ...base, policy: 'allkeys-random' })).toMatchObject({ match: 39, fresh: 113, pool: 0, perEviction: 0 })
    // more samples get closer to true LRU for more work per eviction
    expect(vksampOutcome({ ...base, samples: 3 })).toMatchObject({ match: 76, hitRate: 88 })
    expect(vksampOutcome({ ...base, samples: 10 })).toMatchObject({ match: 94, hitRate: 97, cost: 2 })
    expect(vksampOutcome({ ...base, samples: 64 })).toMatchObject({ match: 99, cost: 12.8 })
    // LFU: old keys read once sit at 6 and decay one per minute; new keys start at 5
    expect(vksampOutcome({ ...base, policy: 'allkeys-lfu' })).toMatchObject({ match: 75, fresh: 0, lowestCounter: 0, tiedAtLowest: 659 })
    expect(vksampOutcome({ ...base, policy: 'allkeys-lfu', decay: 0 })).toMatchObject({ fresh: 295, hitRate: 59, lowestCounter: 5, tiedAtLowest: 500 })
    expect(vksampOutcome({ ...base, policy: 'allkeys-lfu', decay: 0, samples: 64 }).fresh).toBe(479)
    expect(vksampOutcome({ ...base, policy: 'allkeys-lfu', decay: 2 })).toMatchObject({ match: 86, tiedAtLowest: 299 })
  })
  it('keeps RSS at the pages held, starts defrag only above both thresholds and paces it by active-defrag-cycle-max (Valkey 9.2.2 defrag.c, allocator_defrag.c)', () => {
    const base = { deletes: 'half', activedefrag: false, cycleMax: 25 } as const
    // half the 64-byte values deleted, spread out: every slab keeps 32 of 64, no page goes back
    expect(vkarenaOutcome(base)).toMatchObject({ used: 2048, rss: 4096, memRatio: 2, fragBytes: 2048, fragPct: 100, perSlab: 32, cpu: 0, returned: 0 })
    // activedefrag at 100% fragmentation runs at the cap: 25%, 32 s, 75000 of 100000 commands a second left
    expect(vkarenaOutcome({ ...base, activedefrag: true })).toMatchObject({ started: true, cpu: 25, seconds: 32, movedMiB: 1024, rss: 2048, memRatio: 1, capacity: 75000, behind: 0 })
    expect(vkarenaOutcome({ ...base, activedefrag: true, cycleMax: 75 })).toMatchObject({ cpu: 75, seconds: 10.7, capacity: 25000, behind: 35000 })
    expect(vkarenaOutcome({ ...base, activedefrag: true, cycleMax: 5 })).toMatchObject({ cpu: 5, seconds: 160, behind: 0 })
    // 1 key in 16: 256 MiB passes ignore-bytes 100mb but 6.7% is under threshold-lower 10
    expect(vkarenaOutcome({ ...base, deletes: 'few', activedefrag: true })).toMatchObject({ used: 3840, fragBytes: 256, fragPct: 6.7, started: false, cpu: 0, rss: 4096 })
    // the oldest half frees whole slabs: nothing to defrag
    expect(vkarenaOutcome({ ...base, deletes: 'oldest', activedefrag: true })).toMatchObject({ rss: 2048, fragBytes: 0, started: false, reason: 'no fragmentation' })
  })
  it('copies page tables at fork and pages on write, doubles memory with huge pages and copies nothing forkless (Valkey 9.2.2 latency, admin and forkless docs)', () => {
    const base = { gb: 8, rate: 10000, pages: 'small' } as const
    // 8 GB: 16 MB of page tables, 80 ms here; 320000 writes in a 32 s save copy 14% of the 4 kB pages
    expect(vkforkOutcome(base)).toMatchObject({ pageTableText: '16 MB', stallMs: 80, saveS: 32, writes: 320000, copiedPct: 14, cowMb: 1159, peakMb: 9367, leftMb: 5993, overcommit0: 'fails: needs 8192 MB free' })
    // more writes land on pages already copied: 78%, not ten times 14%
    expect(vkforkOutcome({ ...base, rate: 100000 })).toMatchObject({ copiedPct: 78, cowMb: 6411, leftMb: 741, stallMs: 80 })
    expect(vkforkOutcome({ ...base, rate: 50000 })).toMatchObject({ copiedPct: 53, cowMb: 4372 })
    // huge pages: 512 times smaller page tables, but every 2 MB page is copied and the host runs out
    expect(vkforkOutcome({ ...base, pages: 'huge' })).toMatchObject({ pageTableText: '32 kB', stallMs: 0.2, copiedPct: 100, cowMb: 8192, peakMb: 16384, leftMb: -1024, swapping: true })
    // Valkey 9.2 forkless save: no fork, no copies, 4 bytes per key
    expect(vkforkOutcome({ ...base, pages: 'forkless' })).toMatchObject({ stallMs: 0, cowMb: 0, metadataMb: 32, peakMb: 8224, method: 'forkless', overcommit0: 'no fork needed' })
    // the stall grows with the dataset, not the writes
    expect(vkforkOutcome({ ...base, gb: 12 })).toMatchObject({ pageTableText: '24 MB', stallMs: 120, saveS: 48, cowMb: 1739 })
    expect(vkforkOutcome({ ...base, gb: 6 })).toMatchObject({ stallMs: 60, overcommit0: 'allowed' })
    expect(vkforkOutcome({ ...base, rate: 0 })).toMatchObject({ cowMb: 0, stallMs: 80 })
  })
  it('postpones the everysec write for 2 s behind a slow fsync, then stalls, and rewrites the AOF at 100% growth (Valkey 9.2.2 aof.c, server.c, valkey.conf)', () => {
    const base = { fsync: 'everysec', disk: 2, pct: 100 } as const
    // healthy disk: one background fsync a second, about 1 s not on disk; a 360 MB base doubles every 30 min
    expect(vkaofOutcome(base)).toMatchObject({ fsyncs: 1, held: 2, stall: 0, delayed: 0, notOnDisk: 1, atRisk: 2000, rewrites: 2, rewriteMin: 30, aofWorst: 720, replay: 3600000 })
    // a 1500 ms fsync: back to back, still under the 2000 ms wait, but 3 s not on disk
    expect(vkaofOutcome({ ...base, disk: 1500 })).toMatchObject({ held: 1500, stall: 0, delayed: 0, notOnDisk: 3 })
    // a 3000 ms fsync: the write gives up after 2000 ms and blocks 1000 ms, 20 times a minute
    expect(vkaofOutcome({ ...base, disk: 3000 })).toMatchObject({ held: 2000, stall: 1000, replyWait: 1000, delayed: 20, warning: true, notOnDisk: 6 })
    // always: the main thread fsyncs before replying; no: no stall, the kernel's 30 s
    expect(vkaofOutcome({ ...base, fsync: 'always' })).toMatchObject({ fsyncs: 500, stall: 2, replyWait: 4, notOnDisk: 0, atRisk: 0 })
    expect(vkaofOutcome({ ...base, fsync: 'no', disk: 3000 })).toMatchObject({ fsyncs: 0, stall: 0, notOnDisk: 30, atRisk: 60000 })
    // the rewrite percentage: 200 rewrites once an hour at 1080 MB; 0 never rewrites
    expect(vkaofOutcome({ ...base, pct: 200 })).toMatchObject({ rewrites: 1, aofWorst: 1080, replay: 7200000 })
    expect(vkaofOutcome({ ...base, pct: 0 })).toMatchObject({ rewrites: 0, rewriteEvery: null, aofWorst: 17640, replay: 172800000 })
  })
  it('swaps the AOF manifest atomically, loads only the files it names and truncates only the last one (Valkey 9.2.2 aof.c)', () => {
    const base = { cut: 'none', fails: 0, truncated: true } as const
    // the rewrite finishes: the manifest, BASE 2 and INCR 2; BASE 1 and INCR 1 were history and are deleted
    expect(vkmaofOutcome(base)).toMatchObject({ open: 2, filesInDir: 3, incrListed: 1, history: 0, loaded: 2, starts: true, torn: false })
    // a power cut while the child writes: the old manifest names BASE 1, INCR 1 and INCR 2; the torn tail is truncated
    expect(vkmaofOutcome({ ...base, cut: 'child' })).toMatchObject({ filesInDir: 4, incrListed: 2, loaded: 3, starts: true, orphan: true, newBase: null })
    // aof-load-truncated no: a short read at the end of the last file stops the start
    expect(vkmaofOutcome({ ...base, cut: 'child', truncated: false })).toMatchObject({ loaded: 0, starts: false, filesAfter: 4 })
    // a cut just after the swap: history files still on disk, skipped by loading, deleted at start
    expect(vkmaofOutcome({ ...base, cut: 'swap' })).toMatchObject({ filesInDir: 5, history: 2, loaded: 2, filesAfter: 3 })
    expect(vkmaofOutcome({ ...base, cut: 'swap', fails: 2 })).toMatchObject({ open: 4, filesInDir: 7, history: 4 })
    // each failed rewrite keeps its INCR file; after 3 in a row automatic retries wait 1, 2, 4 ... minutes, at most 60
    expect(vkmaofOutcome({ ...base, cut: 'child', fails: 4 })).toMatchObject({ open: 6, incrListed: 6, filesInDir: 8, loaded: 7, delay: 2 })
    expect([0, 2, 3, 4, 5, 6].map((fails) => vkmaofOutcome({ ...base, fails }).delay)).toEqual([0, 0, 1, 2, 4, 8])
    expect(vkmaofOutcome({ ...base, fails: 12 }).delay).toBe(60)
  })
  it('resyncs partially while the missed stream fits the backlog and loops full syncs past the replica output buffer limit (Valkey 9.2.2 replication.c, networking.c)', () => {
    const base = { cut: 4, backlog: 10, dual: false }
    expect(vkbacklogOutcome(base)).toMatchObject({ type: 'partial', reply: '+CONTINUE', missed: 8, covers: 5, sent: 8, backInSync: 4.1, fullPerHour: 0 })
    // 60 MB missed, 10 MB kept: full sync; over the 64 MB soft limit from 32 s, dropped 60 s later, 97 s after PSYNC
    expect(vkbacklogOutcome({ ...base, cut: 30 })).toMatchObject({ type: 'looping', reply: '+FULLRESYNC', primaryPeak: 184, dropAt: 97, fullPerHour: 31, backInSync: null })
    // dual channel: the replica buffers the 220 MB itself and the one full sync completes
    expect(vkbacklogOutcome({ ...base, cut: 30, dual: true })).toMatchObject({ type: 'full', primaryPeak: 0, replicaPeak: 220, sent: 8220, backInSync: 145, fullPerHour: 1 })
    // 64 MB covers 32 s: the same cut resyncs 60 MB
    expect(vkbacklogOutcome({ ...base, cut: 30, backlog: 64 })).toMatchObject({ type: 'partial', sent: 60, backInSync: 30.6 })
    // a replica limit below repl-backlog-size is raised to it: 128 MB lets the full sync after a 120 s cut finish
    expect(vkbacklogOutcome({ cut: 120, backlog: 128, dual: false })).toMatchObject({ type: 'full', soft: 128, primaryPeak: 220, backInSync: 235 })
    expect(vkbacklogOutcome({ ...base, cut: 5 })).toMatchObject({ type: 'partial', sent: 10 })
    expect(vkbacklogOutcome({ ...base, cut: 6 }).type).toBe('looping')
  })
  it('needs the quorum for ODOWN, a majority of every known Sentinel for a leader, and makes voters wait 2 x failover-timeout (Valkey 9.2.2 sentinel.c)', () => {
    const base = { lost: 'none', quorum: 2, timeout: 180 } as const
    // five Sentinels see the crash: SDOWN and ODOWN at 30 s, 5 votes of 3 needed, replica 1 promoted at 31 s
    expect(vksentinOutcome(base)).toMatchObject({ odown: true, odownAt: 30, needed: 3, votes: 5, promotedAt: 31, failovers: 1, chosen: 'replica 1' })
    // three lost: 2 agree meets quorum 2, but 2 votes are not a majority of the 5 known; aborted at 40 s, next try 390 s
    expect(vksentinOutcome({ ...base, lost: 'three' })).toMatchObject({ odown: true, votes: 2, promotedAt: null, abortAt: 40, nextTry: 390, failovers: 0 })
    // two lost: 3 is a majority, but quorum 4 is never reached, so nobody asks for votes
    expect(vksentinOutcome({ ...base, lost: 'two', quorum: 4 })).toMatchObject({ agreeing: 3, odown: false, votes: 0, promotedAt: null })
    expect(vksentinOutcome({ ...base, lost: 'two', quorum: 3 })).toMatchObject({ needed: 3, promotedAt: 31 })
    // a quorum above the majority raises the votes needed; quorum 5 stops at one lost Sentinel
    expect(vksentinOutcome({ ...base, lost: 'one', quorum: 4 })).toMatchObject({ needed: 4, votes: 4, promotedAt: 31 })
    expect(vksentinOutcome({ ...base, lost: 'one', quorum: 5 })).toMatchObject({ odown: false, promotedAt: null })
    // the leader crashes after its election: the four voters wait 2 x failover-timeout
    expect(vksentinOutcome({ ...base, lost: 'leader' })).toMatchObject({ nextTry: 390, promotedAt: 391, votes: 4, reachableEnd: 4 })
    expect(vksentinOutcome({ ...base, lost: 'leader', timeout: 60 })).toMatchObject({ promotedAt: 151 })
    expect(vksentinOutcome({ ...base, lost: 'leader', timeout: 30 })).toMatchObject({ promotedAt: 91 })
    expect(vksentinOutcome({ ...base, lost: 'leader', quorum: 5 })).toMatchObject({ promotedAt: null })
    // the election timeout is the smaller of 10 s and failover-timeout
    expect(vksentinOutcome({ ...base, timeout: 10 }).electionTimeout).toBe(10)
    expect(vksentinOutcome({ ...base, lost: 'three', timeout: 10 })).toMatchObject({ abortAt: 40, nextTry: 50 })
  })
  it('moves slots by snapshot, buffered writes and one claim, fails and rolls back at the replica output buffer limit, and changes owner once per slot with legacy MIGRATE (Valkey cluster spec, atomic slot migration, cluster_migrateslots.c and networking.c 9.2.2)', () => {
    const base = { method: 'atomic', writes: 10, obuf: '256mb' } as const
    // 4096 MB at 256 MB/s: a 16 s snapshot; 10 MB/s of writes wait for D, then D claims all 1365 slots at once
    expect(vkslotOutcome(base)).toMatchObject({ peakMb: 160, failed: false, slotsD: 1365, slotsA: 4096, handovers: 1, jobS: 16.7, owner: 'D, configEpoch 4' })
    // 20 MB/s would need 320 MB: the link is dropped at the 256 MB hard limit, the import is wiped, A keeps its slots
    expect(vkslotOutcome({ ...base, writes: 20 })).toMatchObject({ peakMb: 256, failed: true, droppedAt: 12.8, slotsD: 0, slotsA: 5461, handovers: 0, owner: 'A, configEpoch 1' })
    // the hard limit is reached at >= 256 MB, so 16 MB/s for 16 s already fails; 14 MB/s fits
    expect(vkslotOutcome({ ...base, writes: 16 })).toMatchObject({ failed: true, droppedAt: 16 })
    expect(vkslotOutcome({ ...base, writes: 14 })).toMatchObject({ failed: false, peakMb: 224 })
    // a 1gb hard limit holds the 320 MB, drained in 320 / 236 s after the snapshot
    expect(vkslotOutcome({ ...base, writes: 20, obuf: '1gb' })).toMatchObject({ peakMb: 320, failed: false, slotsD: 1365, jobS: 17.4 })
    // legacy MIGRATE buffers nothing but finishes each slot with its own SETSLOT NODE
    expect(vkslotOutcome({ ...base, writes: 20, method: 'legacy' })).toMatchObject({ peakMb: 0, failed: false, handovers: 1365, slotsD: 1365, jobS: null })
  })
  it('turns PFAIL into FAIL only with failure reports from a majority of primaries, and counts heartbeat gossip growing with the square of the cluster (Valkey 9.2.2 cluster_legacy.c)', () => {
    const base = { nodes: 6, timeout: 15, fault: 'crash' } as const
    // 3 primaries: P2 and P3 report P1, 2 of 2 needed; FAIL by 1.5 x the timeout; R1 wins epoch 7 with 2 votes
    expect(vkgossipOutcome(base)).toMatchObject({ primaries: 3, needed: 2, reports: 2, detected: true, failBy: 22.5, votes: 2, epoch: 7, pings: 6, entries: 3, bytes: 2568, busKb: 5.1, down: false })
    // one broken link: a single report is no majority
    expect(vkgossipOutcome({ ...base, fault: 'partial' })).toMatchObject({ reports: 1, detected: false, failBy: null, votes: 0, epoch: 6 })
    // two of three primaries crash: the survivor is a minority, 10923 slots unserved
    expect(vkgossipOutcome({ ...base, fault: 'two' })).toMatchObject({ reports: 1, detected: false, down: true, unserved: 10923 })
    expect(vkgossipOutcome({ ...base, nodes: 8, fault: 'two' })).toMatchObject({ down: true, unserved: 8192 })
    expect(vkgossipOutcome({ ...base, nodes: 10, fault: 'two' })).toMatchObject({ detected: true, secondBy: 24, epoch: 8 })
    // 400 nodes: both shards fail over, but each node reads 4256 gossip entries a second
    expect(vkgossipOutcome({ ...base, nodes: 400, fault: 'two' })).toMatchObject({ needed: 101, reports: 198, epoch: 8, pings: 21280, entries: 40, bytes: 6416, busKb: 683, gossipPerNode: 4256, down: false })
    // the specification's example: 100 nodes, 60 s timeout, 330 pings a second
    expect(vkgossipOutcome({ nodes: 100, timeout: 60, fault: 'none' })).toMatchObject({ pings: 330, entries: 10, reports: 0 })
    expect(vkgossipOutcome({ nodes: 400, timeout: 60, fault: 'crash' })).toMatchObject({ gossipPerNode: 1064, busKb: 171, failBy: 90 })
    expect(vkgossipOutcome({ nodes: 1000, timeout: 15, fault: 'none' })).toMatchObject({ gossipPerNode: 26640, entries: 100 })
    expect(vkgossipOutcome({ ...base, timeout: 1 })).toMatchObject({ delayMs: 33, failBy: 1.5 })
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
