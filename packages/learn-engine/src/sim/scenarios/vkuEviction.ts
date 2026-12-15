import type { Params } from '../../types'
import type { ConfigFile, SimContext, Stat } from '../types'
import { COLORS, p } from '../types'

// ── maxmemory-policy on a full Valkey node: which keys a policy may evict, and what happens when there are none ──
//
// Key eviction (valkey.io/topics/lru-cache): at maxmemory, Valkey either returns errors for commands that could use
// more memory or evicts keys by maxmemory-policy. noeviction saves no new values; allkeys-lru, allkeys-lfu and
// allkeys-random may remove any key; volatile-lru, volatile-lfu, volatile-random and volatile-ttl remove only keys
// with a TTL set, and "behave like noeviction if there are no keys to evict matching the prerequisites". The
// volatile policies are "mainly useful when you want to use a single instance for both caching and to have a set of
// persistent keys", though two instances are usually better.
// valkey.conf (9.2.2): maxmemory-policy noeviction is the default; maxmemory-samples 5; with no suitable keys the
// server returns an error on write operations that require more memory (SET, INCR, HSET, LPUSH, ...) and keeps
// answering read-only commands like GET. src/evict.c (9.2.2): performEvictions returns EVICT_FAIL at once under
// noeviction; LRU, LFU and volatile-ttl fill the eviction pool from db->keys under an allkeys policy and from
// db->expires otherwise, and with no keys there the loop ends and the result is EVICT_FAIL. src/server.c (9.2.2):
// processCommand rejects a DENYOOM command with "-OOM command not allowed when used memory > 'maxmemory'." when
// performEvictions fails. src/commands/*.json: SET, HSET and LPUSH are DENYOOM; GET, DEL and EXPIRE are not.
// Amazon ElastiCache's default parameter groups set maxmemory-policy volatile-lru, unlike Valkey's own default.
//
// The story: one node at maxmemory holds 100000 keys of a shop app: page cache entries written with SET ... EX 3600
// (they have a TTL) and shopping carts written with HSET (no TTL). The app keeps writing new keys, the same share of
// them with a TTL. You choose the policy, the share of keys with a TTL and the rate of new keys; the stage counts one
// minute.
// Simplifications, all this example's: every key is the same size, so each new key needs exactly one key evicted, and
// every write creates a new key (no overwrites); no key expires inside the minute (the TTLs are an hour); the old keys
// are all equally cold, so an allkeys policy takes pages and carts in proportion to their share; sampling, the
// eviction pool and the time limit on one eviction run (maxmemory-eviction-tenacity) are not modelled, only which keys
// are eligible; volatile-ttl and volatile-lru differ only in which eligible key goes first, so they give the same counts.

export type VkevictPolicy = 'noeviction' | 'allkeys-lru' | 'volatile-lru' | 'volatile-ttl'
export interface VkevictSetup { policy: VkevictPolicy; ttlPct: number; rate: number }

/** This example's: keys resident at maxmemory. */
export const VKEVICT_KEYS = 100000
/** This example's: the window counted, in seconds. */
export const VKEVICT_WINDOW = 60

const POLICIES: VkevictPolicy[] = ['noeviction', 'allkeys-lru', 'volatile-lru', 'volatile-ttl']

export function vkevictParams(params: Params): VkevictSetup {
  const pol = String(p(params, 'policy', 'volatile-lru')) as VkevictPolicy
  return {
    policy: POLICIES.includes(pol) ? pol : 'volatile-lru',
    ttlPct: Number(p(params, 'ttl', 20)),
    rate: Number(p(params, 'rate', 1000)),
  }
}

export function vkevictOutcome(s: VkevictSetup) {
  const t = Math.min(1, Math.max(0, s.ttlPct / 100))
  const writes = s.rate * VKEVICT_WINDOW
  const ttlKeys = Math.round(t * VKEVICT_KEYS)
  const volatile = s.policy === 'volatile-lru' || s.policy === 'volatile-ttl'
  let accepted: number
  let oomAt: number | null
  let poolLeft: number
  let cartsLost = 0
  let drainSeconds: number | null = null
  if (s.policy === 'noeviction') {
    accepted = 0
    oomAt = 0
    poolLeft = 0
  } else if (s.policy === 'allkeys-lru') {
    // Any key is eligible; the old keys go in proportion to their share.
    accepted = writes
    oomAt = null
    poolLeft = VKEVICT_KEYS
    cartsLost = Math.round((1 - t) * writes)
  } else {
    // Only keys with a TTL are eligible. A new page key replaces an evicted page key: the pool stays. A new cart
    // takes a page key's place: the pool shrinks by one. So the pool drains at rate x (1 - share).
    const drain = s.rate * (1 - t)
    drainSeconds = drain > 0 ? ttlKeys / drain : Infinity
    if (drainSeconds >= VKEVICT_WINDOW) {
      accepted = writes
      oomAt = null
      poolLeft = Math.round(ttlKeys - drain * VKEVICT_WINDOW)
    } else {
      accepted = Math.round(s.rate * drainSeconds)
      oomAt = Math.round(drainSeconds * 10) / 10
      poolLeft = 0
    }
  }
  const oom = writes - accepted
  const evicted = s.policy === 'noeviction' ? 0 : accepted
  return {
    ...s,
    volatile,
    writes,
    accepted,
    oom,
    oomAt,
    evicted,
    cartsLost,
    pagesEvicted: evicted - cartsLost,
    ttlKeys,
    eligibleAtStart: s.policy === 'noeviction' ? 0 : volatile ? ttlKeys : VKEVICT_KEYS,
    poolLeft,
    drainSeconds,
  }
}

type Step = (ctx: SimContext) => void

function vkevictSteps(s: VkevictSetup): Step[] {
  const o = vkevictOutcome(s)
  const start: Step = (ctx) => {
    ctx.emit({ hops: ['app', 'node'], color: COLORS.request, tag: 'GET page:/shoes', back: true, backColor: COLORS.hit, backTag: 'cached page' })
    ctx.log('node', `used_memory at maxmemory; maxmemory-policy ${s.policy}`, 'info')
    ctx.log('node', `db0:keys=${VKEVICT_KEYS},expires=${o.ttlKeys}`, 'info')
  }
  const write: Step = (ctx) => {
    if (s.policy === 'noeviction') {
      ctx.emit({ hops: ['app', 'node'], color: COLORS.request, tag: 'HSET cart:7 sku:42 1', back: true, backColor: COLORS.error, backTag: 'OOM command not allowed' })
      ctx.log('node', 'noeviction: no key may go, so every DENYOOM write is refused', 'err')
      return
    }
    if (s.policy === 'allkeys-lru') {
      ctx.emit({ hops: ['app', 'node'], color: COLORS.request, tag: 'HSET cart:7 sku:42 1', back: true, backColor: COLORS.hit, backTag: '(integer) 1' })
      ctx.emit({ hops: ['node', 'carts'], color: COLORS.error, tag: 'evict cart:3 (no TTL)', delay: 0.4 })
      ctx.log('node', 'allkeys-lru: the least recently used key goes, whether it has a TTL or not', 'warn')
      return
    }
    ctx.emit({ hops: ['app', 'node'], color: COLORS.request, tag: 'HSET cart:7 sku:42 1', back: true, backColor: COLORS.hit, backTag: '(integer) 1' })
    if (o.ttlKeys > 0) ctx.emit({ hops: ['node', 'pages'], color: COLORS.miss, tag: 'evict a page:* key', delay: 0.4 })
    ctx.log('node', `${s.policy}: victims come only from the ${o.ttlKeys} keys with a TTL`, 'info')
  }
  const drain: Step = (ctx) => {
    if (o.volatile) {
      ctx.emit({ hops: ['node', 'pages'], color: COLORS.miss, tag: 'evict a page:* key' })
      ctx.emit({ hops: ['node', 'carts'], color: COLORS.sync, tag: 'carts kept: not eligible', delay: 0.3 })
      ctx.log('pages', `each new cart takes a page key's place: the pool shrinks by ${Math.round(s.rate * (1 - s.ttlPct / 100))} a second`, 'info')
    } else if (s.policy === 'allkeys-lru') {
      ctx.emit({ hops: ['node', 'pages'], color: COLORS.miss, tag: 'evict a page:* key' })
      ctx.emit({ hops: ['node', 'carts'], color: COLORS.error, tag: 'evict a cart:* key', delay: 0.3 })
      ctx.log('carts', `${o.cartsLost} carts evicted in the minute`, 'err')
    } else {
      ctx.emit({ hops: ['app', 'node'], color: COLORS.request, tag: 'GET page:/shoes', back: true, backColor: COLORS.hit, backTag: 'reads still work' })
      ctx.log('node', 'GET, DEL and EXPIRE are not DENYOOM: they still run', 'info')
    }
  }
  const end: Step = (ctx) => {
    if (o.oom > 0) {
      ctx.emit({ hops: ['app', 'node'], color: COLORS.request, tag: 'SET page:/hats EX 3600', back: true, backColor: COLORS.error, backTag: 'OOM command not allowed' })
      ctx.log('app', `from ${o.oomAt} s every write fails: ${o.oom} OOM errors in the minute`, 'err')
      if (o.volatile) ctx.log('node', 'no key with a TTL left: volatile behaves like noeviction', 'err')
    } else {
      ctx.emit({ hops: ['app', 'node'], color: COLORS.request, tag: 'SET page:/hats EX 3600', back: true, backColor: COLORS.hit, backTag: 'OK' })
      ctx.log('app', `all ${o.writes} writes accepted; ${o.evicted} keys evicted`, o.cartsLost ? 'warn' : 'ok')
    }
  }
  return [start, write, drain, end, () => {}]
}

/** One step of the minute per cycle, then a pause before it repeats. */
export function vkevictCycle(round: number, ctx: SimContext) {
  const steps = vkevictSteps(vkevictParams(ctx.params))
  const i = round % steps.length
  steps[i](ctx)
  return i === steps.length - 1 ? 2 : 1.6
}

export function vkevictStats(ctx: SimContext): Stat[] {
  const o = vkevictOutcome(vkevictParams(ctx.params))
  return [
    { node: 'app', label: 'OOM errors', value: String(o.oom), num: o.oom, tone: o.oom ? 'bad' : 'good', failure: o.oom ? 'Writes refused: OOM command not allowed' : undefined },
    { node: 'app', label: 'Writes accepted', value: String(o.accepted), num: o.accepted },
    { node: 'node', label: 'Eviction policy', value: o.policy },
    { node: 'node', label: 'Keys evicted', value: String(o.evicted), num: o.evicted },
    o.oomAt === null
      ? { node: 'node', label: 'First OOM error at', value: 'never', tone: 'good' }
      : { node: 'node', label: 'First OOM error at', value: `${o.oomAt} s`, num: o.oomAt, tone: 'bad' },
    { node: 'pages', label: 'Keys with a TTL', value: String(o.ttlKeys), num: o.ttlKeys },
    { node: 'pages', label: 'Evictable keys left', value: String(o.poolLeft), num: o.poolLeft, tone: o.poolLeft ? 'neutral' : 'bad' },
    { node: 'carts', label: 'Carts evicted', value: String(o.cartsLost), num: o.cartsLost, tone: o.cartsLost ? 'bad' : 'good' },
    { node: 'carts', label: 'Keys without a TTL', value: String(VKEVICT_KEYS - o.ttlKeys), num: VKEVICT_KEYS - o.ttlKeys },
  ]
}

export function vkevictConfig(ctx: SimContext): ConfigFile[] {
  const s = vkevictParams(ctx.params)
  const o = vkevictOutcome(s)
  return [{
    node: 'node',
    path: 'valkey.conf',
    text: [
      'maxmemory 100mb',
      `maxmemory-policy ${s.policy}`,
      'maxmemory-samples 5',
      '# the default in valkey.conf is noeviction',
    ].join('\n'),
  }, {
    node: 'app',
    path: 'this example',
    text: [
      `keys at maxmemory: ${VKEVICT_KEYS}, all the same size`,
      `keys with a TTL: ${s.ttlPct}% (page:* with EX 3600); carts have none`,
      `new keys: ${s.rate} a second, for ${VKEVICT_WINDOW} s`,
      o.drainSeconds !== null && Number.isFinite(o.drainSeconds)
        ? `keys with a TTL run out after ${Math.round(o.drainSeconds * 10) / 10} s`
        : `eligible keys at the start: ${o.eligibleAtStart}`,
    ].join('\n'),
  }]
}
