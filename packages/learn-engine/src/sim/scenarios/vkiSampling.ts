import type { Params } from '../../types'
import type { ConfigFile, SimContext, Stat } from '../types'
import { COLORS, p } from '../types'

// ── Eviction by sampling: maxmemory-samples, the eviction pool, the LRU clock and the LFU counter ──
//
// What the Valkey 9.2.2 source and docs say (read 2026-12-15):
// src/evict.c (tag 9.2.2): "Every time there is a key to expire, we sample N keys ... to populate a pool of best
// keys to evict of M keys (the pool size is defined by EVPOOL_SIZE)", EVPOOL_SIZE 16. evictionPoolPopulate takes
// maxmemory_samples entries from one hash table, scores each (objectGetIdleness: a higher score is a better victim)
// and inserts it in the pool sorted by score, dropping the lowest when the pool is full; performEvictions then walks
// the pool from the best end, removes the entry and evicts it if the key still exists ("a ghost" otherwise).
// allkeys-random and volatile-random do not use the pool. config.c (9.2.2): maxmemory-samples 1 to 64, default 5;
// lfu-log-factor default 10; lfu-decay-time default 1. valkey.conf (9.2.2): "The default of 5 produces good enough
// results. 10 Approximates very closely true LRU but costs more CPU. 3 is faster but not very accurate."
// src/lrulfu.c (9.2.2): one 24-bit field per key. LRU: the last access time in seconds (LRU_CLOCK_RESOLUTION 1000
// ms), wrapping after 194 days. LFU: 16 bits of minutes since the last decay check and an 8-bit counter; new keys
// start at LFU_INIT_VAL 5; LFULogIncr adds one with probability 1 / ((counter - 5) * lfu-log-factor + 1); LFUDecay
// subtracts one per lfu-decay-time minutes elapsed (0 = never); the LFU score is 255 - counter.
// Valkey docs, Key eviction: the approximation, the pool, and Redis OSS 3.0's test: fill the server, access the
// keys first to last, then add 50% more keys so half the old keys must go; true LRU evicts exactly the older half.
//
// This example runs that test. 1000 keys fill maxmemory; key j was last read at second j (so key 1 is the idlest);
// at second 1001 a burst writes 500 new keys of the same size, each forcing one eviction. True LRU evicts keys 1 to
// 500. Afterwards the app reads every key true LRU would have kept (keys 501 to 1000 and the 500 new keys) once.
// Simplifications, all this example's: samples are drawn uniformly and without repeats from the resident keys
// (Valkey samples from a random spot in its hash table, so close samples can be correlated); one standalone
// database; every key has the same size; each old key was written once and read once, so under LFU its counter is
// 6 (5, plus one read that increments with probability 1) and each new key starts at 5; the LFU minute clock is
// second / 60 rounded down; the random generator is seeded, so every run is the same.

export type VksampPolicy = 'allkeys-lru' | 'allkeys-lfu' | 'allkeys-random'
export interface VksampSetup { policy: VksampPolicy; samples: number; decay: number }

/** This example's keys that fill maxmemory. */
export const VKSAMP_KEYS = 1000
/** This example's burst of new keys, one eviction each. */
export const VKSAMP_BURST = 500
/** EVPOOL_SIZE in src/evict.c. */
export const VKSAMP_POOL = 16
/** LFU_INIT_VAL in src/lrulfu.c. */
export const VKSAMP_LFU_INIT = 5
const NOW = VKSAMP_KEYS + 1

export function vksampParams(params: Params): VksampSetup {
  const policy = String(p(params, 'policy', 'allkeys-lru'))
  const samples = Math.round(Number(p(params, 'samples', 5)))
  return {
    policy: (policy === 'allkeys-lfu' || policy === 'allkeys-random' ? policy : 'allkeys-lru') as VksampPolicy,
    samples: Math.min(64, Math.max(1, Number.isFinite(samples) ? samples : 5)),
    decay: Math.max(0, Math.round(Number(p(params, 'decay', 1)))),
  }
}

function rng(seed: number) {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/** The LFU counter of a key after LFUDecay, as lrulfu.c computes it. */
export function vksampCounter(key: number, decay: number) {
  if (key > VKSAMP_KEYS) return VKSAMP_LFU_INIT
  const elapsed = Math.floor(NOW / 60) - Math.floor(key / 60)
  const periods = decay ? Math.floor(elapsed / decay) : 0
  return Math.max(0, 6 - periods)
}

/** Hits needed, on average, to lift a counter from 5 to `to` (each step needs 1 / p accesses). */
export function vksampHitsFor(to: number, factor = 10) {
  let hits = 0
  for (let c = VKSAMP_LFU_INIT; c < to; c++) hits += (c - VKSAMP_LFU_INIT) * factor + 1
  return hits
}

interface Entry { key: number; score: number }

const memo = new Map<string, ReturnType<typeof run>>()

function run(s: VksampSetup) {
  const rand = rng(309)
  const resident: number[] = []
  const at = new Map<number, number>()
  for (let k = 1; k <= VKSAMP_KEYS; k++) { at.set(k, resident.length); resident.push(k) }
  const remove = (k: number) => {
    const i = at.get(k)!
    const last = resident[resident.length - 1]
    resident[i] = last; at.set(last, i); resident.pop(); at.delete(k)
  }
  const score = (k: number) => s.policy === 'allkeys-lfu' ? 255 - vksampCounter(k, s.decay) : NOW - (k > VKSAMP_KEYS ? NOW : k)
  const pool: (Entry | null)[] = Array(VKSAMP_POOL).fill(null)
  const evicted: number[] = []
  let sampled = 0
  let ghosts = 0
  let firstPick: Entry | null = null
  for (let n = 1; n <= VKSAMP_BURST; n++) {
    // the new key is written, memory goes over maxmemory, one key must go (performEvictions)
    let victim = -1
    if (s.policy === 'allkeys-random') {
      victim = resident[Math.floor(rand() * resident.length)]
    } else {
      while (victim < 0) {
        // evictionPoolPopulate: sample maxmemory-samples distinct resident keys
        const count = Math.min(s.samples, resident.length)
        const picked = new Set<number>()
        while (picked.size < count) picked.add(resident[Math.floor(rand() * resident.length)])
        sampled += count
        for (const key of picked) {
          const idle = score(key)
          let k = 0
          while (k < VKSAMP_POOL && pool[k] && pool[k]!.score < idle) k++
          if (k === 0 && pool[VKSAMP_POOL - 1]) continue
          if (k < VKSAMP_POOL && !pool[k]) { /* empty bucket */ } else if (!pool[VKSAMP_POOL - 1]) {
            pool.splice(k, 0, null); pool.pop()
          } else {
            k--
            pool.shift(); pool.splice(k, 0, null)
          }
          pool[k] = { key, score: idle }
        }
        // walk the pool from the best end; a key that is gone is a ghost
        for (let k = VKSAMP_POOL - 1; k >= 0; k--) {
          const e = pool[k]
          if (!e) continue
          pool[k] = null
          if (at.has(e.key)) { victim = e.key; if (!firstPick) firstPick = e; break }
          ghosts++
        }
      }
    }
    remove(victim)
    evicted.push(victim)
    const fresh = VKSAMP_KEYS + n
    at.set(fresh, resident.length); resident.push(fresh)
  }
  const trueLru = evicted.filter((k) => k <= VKSAMP_BURST).length
  const recent = evicted.filter((k) => k > VKSAMP_BURST && k <= VKSAMP_KEYS).length
  const fresh = evicted.filter((k) => k > VKSAMP_KEYS).length
  const oldest = Math.max(...evicted.filter((k) => k <= VKSAMP_KEYS).map((k) => NOW - k), 0)
  const youngest = Math.min(...evicted.map((k) => (k > VKSAMP_KEYS ? 0 : NOW - k)))
  return { trueLru, recent, fresh, sampled, ghosts, oldest, youngest, first: firstPick }
}

const r1 = (n: number) => Math.round(n * 10) / 10

export function vksampOutcome(s: VksampSetup) {
  const id = `${s.policy}|${s.samples}|${s.decay}`
  let r = memo.get(id)
  if (!r) { r = run(s); memo.set(id, r) }
  const wrong = r.recent + r.fresh
  const kept = VKSAMP_KEYS - wrong
  const usesPool = s.policy !== 'allkeys-random'
  // how many old keys share the worst LFU score (counter 0, or the lowest counter)
  const counters = Array.from({ length: VKSAMP_KEYS }, (_, i) => vksampCounter(i + 1, s.decay))
  const lowest = Math.min(...counters, VKSAMP_LFU_INIT)
  const tied = counters.filter((c) => c === lowest).length + (lowest === VKSAMP_LFU_INIT ? VKSAMP_BURST : 0)
  return {
    policy: s.policy,
    samples: usesPool ? s.samples : 0,
    perEviction: usesPool ? r1(r.sampled / VKSAMP_BURST) : 0,
    sampled: usesPool ? r.sampled : 0,
    cost: usesPool ? r1(r.sampled / VKSAMP_BURST / 5) : 0,
    evicted: VKSAMP_BURST,
    trueLru: r.trueLru,
    match: Math.round((r.trueLru / VKSAMP_BURST) * 100),
    recent: r.recent,
    fresh: r.fresh,
    wrong,
    hits: kept,
    hitRate: Math.round((kept / VKSAMP_KEYS) * 100),
    originReads: wrong,
    pool: usesPool ? VKSAMP_POOL : 0,
    ghosts: usesPool ? r.ghosts : 0,
    youngestIdle: r.youngest,
    oldestIdle: r.oldest,
    lowestCounter: s.policy === 'allkeys-lfu' ? lowest : null,
    tiedAtLowest: s.policy === 'allkeys-lfu' ? tied : null,
    newCounter: VKSAMP_LFU_INIT,
  }
}

type Step = (ctx: SimContext) => void

function vksampSteps(s: VksampSetup): Step[] {
  const o = vksampOutcome(s)
  const lfu = s.policy === 'allkeys-lfu'
  const rnd = s.policy === 'allkeys-random'
  const burst: Step = (ctx) => {
    ctx.emit({ hops: ['app', 'keyspace'], color: COLORS.request, tag: `SET new:1..${VKSAMP_BURST}`, back: true, backColor: COLORS.hit })
    ctx.log('keyspace', `used_memory at maxmemory: ${VKSAMP_KEYS} keys; each new key needs one eviction`, 'info')
    ctx.log('keyspace', `maxmemory-policy ${s.policy}`, 'info')
  }
  const sample: Step = (ctx) => {
    if (rnd) {
      ctx.emit({ hops: ['keyspace', 'sampler'], color: COLORS.request, tag: 'one random key' })
      ctx.log('sampler', 'allkeys-random: one random key, no scoring and no pool', 'info')
      return
    }
    ctx.emit({ hops: ['keyspace', 'sampler'], color: COLORS.request, tag: `${s.samples} sampled keys` })
    ctx.emit({ hops: ['sampler', 'pool'], color: COLORS.sync, tag: lfu ? 'score 255 - counter' : 'score = idle seconds', delay: 0.4 })
    ctx.log('sampler', `maxmemory-samples ${s.samples}: ${o.perEviction} keys looked at per eviction`, 'info')
    if (lfu) ctx.log('sampler', `lfu-decay-time ${s.decay}: lowest counter ${o.lowestCounter}, ${o.tiedAtLowest} keys tied there`, o.tiedAtLowest! > VKSAMP_BURST ? 'warn' : 'info')
  }
  const pick: Step = (ctx) => {
    if (rnd) {
      ctx.emit({ hops: ['sampler', 'keyspace'], color: COLORS.error, tag: 'evict random key', dropAt: 1, dropTag: 'evicted' })
      ctx.log('sampler', `${o.recent} recent and ${o.fresh} new keys among the ${VKSAMP_BURST} evicted`, o.wrong ? 'warn' : 'info')
      return
    }
    ctx.emit({ hops: ['pool', 'keyspace'], color: COLORS.error, tag: 'evict best of 16', dropAt: 1, dropTag: 'evicted' })
    ctx.log('pool', `${VKSAMP_POOL} candidates kept between evictions, best one evicted`, 'info')
    ctx.log('pool', `${o.trueLru} of ${VKSAMP_BURST} evictions are keys true LRU would evict (${o.match}%)`, o.match < 80 ? 'warn' : 'ok')
    if (o.fresh) ctx.log('pool', `${o.fresh} keys of the burst itself were evicted`, 'err')
  }
  const after: Step = (ctx) => {
    ctx.emit({ hops: ['app', 'keyspace'], color: COLORS.request, tag: 'GET the keys LRU keeps', back: true, backColor: COLORS.hit })
    if (o.wrong) ctx.emit({ hops: ['app', 'db'], color: COLORS.miss, tag: `${o.originReads} misses to origin`, delay: 0.4 })
    ctx.log('db', `hit rate ${o.hitRate}%: ${o.originReads} reads fall through to the database`, o.hitRate < 90 ? 'warn' : 'ok')
  }
  return [burst, sample, pick, after, () => {}]
}

/** One step of the eviction burst per cycle, then a pause before it repeats. */
export function vksampCycle(round: number, ctx: SimContext) {
  const steps = vksampSteps(vksampParams(ctx.params))
  const i = round % steps.length
  steps[i](ctx)
  return i === steps.length - 1 ? 2 : 1.6
}

export function vksampStats(ctx: SimContext): Stat[] {
  const s = vksampParams(ctx.params)
  const o = vksampOutcome(s)
  const lfu = s.policy === 'allkeys-lfu'
  return [
    { node: 'app', label: 'New keys in the burst', value: `${VKSAMP_BURST}`, num: VKSAMP_BURST },
    { node: 'keyspace', label: 'evicted_keys', value: `${o.evicted}`, num: o.evicted },
    { node: 'keyspace', label: 'Keys in memory', value: `${VKSAMP_KEYS}`, num: VKSAMP_KEYS },
    { node: 'keyspace', label: 'Eviction policy', value: s.policy },
    { node: 'sampler', label: 'Keys sampled per eviction', value: `${o.perEviction}`, num: o.perEviction },
    { node: 'sampler', label: 'Sampling work vs default', value: `${o.cost}x`, num: o.cost },
    { node: 'sampler', label: 'Lowest LFU counter', value: lfu ? `${o.lowestCounter}` : 'not used', num: lfu ? o.lowestCounter! : undefined },
    { node: 'sampler', label: 'Keys tied at the lowest', value: lfu ? `${o.tiedAtLowest}` : 'not used', num: lfu ? o.tiedAtLowest! : undefined },
    { node: 'pool', label: 'Evicted as true LRU would', value: `${o.match}%`, num: o.match, tone: o.match >= 90 ? 'good' : o.match >= 75 ? 'neutral' : 'bad' },
    { node: 'pool', label: 'Recent keys evicted', value: `${o.recent}`, num: o.recent, tone: o.recent > 50 ? 'bad' : 'neutral' },
    { node: 'pool', label: 'New keys evicted', value: `${o.fresh}`, num: o.fresh, tone: o.fresh > 0 ? 'bad' : 'good', failure: o.fresh > 100 ? 'The burst evicts the keys it just wrote' : undefined },
    { node: 'pool', label: 'Pool candidates', value: o.pool ? `${o.pool}` : 'no pool', num: o.pool },
    { node: 'db', label: 'Hit rate after the burst', value: `${o.hitRate}%`, num: o.hitRate, tone: o.hitRate >= 90 ? 'good' : 'bad' },
    { node: 'db', label: 'Origin reads', value: `${o.originReads}`, num: o.originReads },
  ]
}

export function vksampConfig(ctx: SimContext): ConfigFile[] {
  const s = vksampParams(ctx.params)
  const o = vksampOutcome(s)
  return [
    {
      node: 'keyspace',
      path: '/etc/valkey/valkey.conf',
      text: [
        'maxmemory 100mb',
        `maxmemory-policy ${s.policy}`,
        `maxmemory-samples ${s.samples}${s.samples === 5 ? '   # the default' : ''}`,
        'lfu-log-factor 10',
        `lfu-decay-time ${s.decay}${s.decay === 1 ? '   # the default' : ''}`,
      ].join('\n'),
    },
    {
      node: 'pool',
      path: 'this example',
      text: [
        `${VKSAMP_KEYS} keys, key j last read at second j`,
        `burst of ${VKSAMP_BURST} new keys at second ${NOW}`,
        `true LRU evicts keys 1..${VKSAMP_BURST}`,
        `${s.policy}: ${o.trueLru} of those, ${o.recent} recent, ${o.fresh} new`,
        `keys sampled: ${o.sampled}, ghosts skipped: ${o.ghosts}`,
      ].join('\n'),
    },
  ]
}
