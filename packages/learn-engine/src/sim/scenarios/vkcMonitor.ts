import type { Params } from '../../types'
import type { ConfigFile, SimContext, Stat } from '../types'
import { COLORS, p } from '../types'

// ── A cache hit rate from INFO counters: since start, or from per-minute deltas ──
//
// Valkey docs, INFO (read 2026-12-07): the stats section reports keyspace_hits and keyspace_misses ("Number of
// successful / failed lookup of keys in the main dictionary"), evicted_keys ("Number of evicted keys due to maxmemory
// limit") and expired_keys ("Total number of key expiration events"). Valkey docs, CONFIG RESETSTAT: resets the
// statistics INFO reports, including keyspace hits and misses and expired keys. Valkey source, src/server.c (branch
// 8.1): resetServerStats() sets stat_keyspace_hits, stat_keyspace_misses, stat_evictedkeys and stat_expiredkeys to 0
// and is called both by CONFIG RESETSTAT and from initServer() at startup, so every counter counts from the start of
// the process. src/db.c (8.1): a lookup adds to the hits or misses only when it is not a write lookup
// (LOOKUP_WRITE) and not flagged LOOKUP_NOSTATS, so GET counts and SET does not.
// Amazon ElastiCache User Guide (read 2026-12-07), Metrics for Valkey and Redis OSS: these metrics are derived from
// INFO and calculated per cache node; CacheHits and CacheMisses come from keyspace_hits and keyspace_misses, Evictions
// from evicted_keys, Reclaimed from expired_keys, and CacheHitRate = 100 * cache_hits / (cache_hits + cache_misses);
// "If the hit rate is lower than about 80 percent, it means that a significant amount of keys are evicted, expired,
// or don't exist." Choosing Metric Statistics and Periods: every ElastiCache sample covers 60 seconds for one node.
// Prometheus docs, Query functions: rate() and increase() work on counters and adjust for breaks in monotonicity
// such as counter resets after a target restarts.
//
// The story: a provider runs a customer's Valkey primary with one replica, and a collector reads INFO from whichever
// node is the primary every 60 seconds. For `uptime` hours the app (10000 GETs a second) has hit 95% of the time. At
// minute 0 the data outgrows maxmemory and the real hit rate falls to 60%; the alarm fires below 80%. The collector
// either divides the counters as they are (since the process started) or divides the increase of each counter over
// the last minute, treating a counter that went down as reset (as Prometheus does).
// Simplifications, all this example's: the workload numbers, the 95% and the 60%; each miss is refilled with one SET
// that evicts exactly one key, so evicted_keys rises by the misses; expirations are a steady 30000 a minute; the
// replica served no reads, so after a failover the promoted replica's keyspace_hits and keyspace_misses count only
// lookups made after the failover (its own counters also started at its own startup); the readouts are taken 10
// minutes after the drop; the alarm fires on the first 60-second reading below 80, with no evaluation periods.

export type VkmonMethod = 'since' | 'delta'
export interface VkmonSetup { method: VkmonMethod; uptime: number; failover: boolean }

export const VKMON_GETS_PER_MIN = 600_000
export const VKMON_HIT_BEFORE = 95
export const VKMON_HIT_AFTER = 60
export const VKMON_THRESHOLD = 80
/** Minutes after the drop at which the readouts are taken. */
export const VKMON_NOW = 10
export const VKMON_EXPIRED_PER_MIN = 30_000

export function vkmonParams(params: Params): VkmonSetup {
  return {
    method: p(params, 'method', 'since') as VkmonMethod,
    uptime: Number(p(params, 'uptime', 24)),
    failover: Boolean(p(params, 'failover', false)),
  }
}

const round1 = (n: number) => Math.round(n * 10) / 10

export function vkmonOutcome(s: VkmonSetup) {
  const hitsBefore = (VKMON_GETS_PER_MIN * VKMON_HIT_BEFORE) / 100
  const missesBefore = VKMON_GETS_PER_MIN - hitsBefore
  const hitsAfter = (VKMON_GETS_PER_MIN * VKMON_HIT_AFTER) / 100
  const missesAfter = VKMON_GETS_PER_MIN - hitsAfter
  /** Minutes the counters of the node behind the primary endpoint had been counting before the drop. */
  const before = s.failover ? 0 : s.uptime * 60
  const hits = hitsBefore * before + hitsAfter * VKMON_NOW
  const misses = missesBefore * before + missesAfter * VKMON_NOW
  const sinceRate = round1((100 * hits) / (hits + misses))
  const deltaRate = round1((100 * hitsAfter) / (hitsAfter + missesAfter))
  const shown = s.method === 'since' ? sinceRate : deltaRate
  // Since start, minute t after the drop: (0.95 A + 0.6 t) / (A + t) < 0.8  <=>  t > 0.75 A.
  const alarmAfter = s.method === 'delta' || before === 0 ? 1 : Math.floor((before * (VKMON_HIT_BEFORE - VKMON_THRESHOLD)) / (VKMON_THRESHOLD - VKMON_HIT_AFTER)) + 1
  return {
    hits,
    misses,
    sinceRate,
    deltaRate,
    shown,
    real: deltaRate,
    alarmAfter,
    alarmNow: shown < VKMON_THRESHOLD,
    evictedPerMin: missesAfter,
    expiredPerMin: VKMON_EXPIRED_PER_MIN,
    evictedTotal: missesAfter * VKMON_NOW,
    resets: s.failover ? 1 : 0,
    countedSince: s.method === 'delta' ? 'the last 60 s' : s.failover ? 'failover, 10 min ago' : `start, ${s.uptime} h 10 min ago`,
  }
}

type Step = (ctx: SimContext) => void

function vkmonSteps(s: VkmonSetup): Step[] {
  const o = vkmonOutcome(s)
  const traffic: Step = (ctx) => {
    ctx.emit({ hops: ['app', 'primary'], color: COLORS.request, tag: 'GET user:42', back: true, backColor: COLORS.hit, backTag: 'hit' })
    ctx.emit({ hops: ['app', 'primary'], color: COLORS.request, tag: 'GET user:7', back: true, backColor: COLORS.miss, backTag: 'miss: nil', delay: 0.3 })
    ctx.emit({ hops: ['primary', 'replica'], color: COLORS.sync, tag: 'replication stream', delay: 0.6 })
    ctx.log('app', `before the drop: ${VKMON_HIT_BEFORE}% of 10000 GETs a second hit`, 'info')
    ctx.log('primary', `keyspace_hits and keyspace_misses have counted since start, ${s.uptime} h ago`, 'info')
  }
  const drop: Step = (ctx) => {
    ctx.emit({ hops: ['app', 'primary'], color: COLORS.request, tag: 'GET user:9', back: true, backColor: COLORS.miss, backTag: 'miss: evicted' })
    ctx.emit({ hops: ['app', 'primary'], color: COLORS.request, tag: 'SET user:9', back: true, backColor: COLORS.hit, backTag: 'OK, evicts a key', delay: 0.3 })
    ctx.log('primary', 'minute 0: used_memory reached maxmemory, evictions begin', 'warn')
    ctx.log('primary', `evicted_keys +${o.evictedPerMin} a minute, expired_keys +${o.expiredPerMin} as before`, 'warn')
    ctx.log('app', `real hit rate now ${VKMON_HIT_AFTER}%`, 'err')
  }
  const fail: Step = (ctx) => {
    if (s.failover) {
      ctx.emit({ hops: ['app', 'primary'], color: COLORS.request, tag: 'GET', dropAt: 1, dropTag: 'primary lost' })
      ctx.emit({ hops: ['app', 'replica'], color: COLORS.request, tag: 'GET user:42', back: true, backColor: COLORS.hit, delay: 0.4 })
      ctx.log('replica', 'minute 0: promoted; it served no reads, so its keyspace_hits counts from here', 'warn')
    } else {
      ctx.emit({ hops: ['app', 'primary'], color: COLORS.request, tag: 'GET user:3', back: true, backColor: COLORS.miss, backTag: 'miss' })
      ctx.log('primary', 'no failover: the same process and the same counters', 'info')
    }
  }
  const scrape: Step = (ctx) => {
    const from = s.failover ? 'replica' : 'primary'
    ctx.emit({ hops: ['collector', from], color: COLORS.request, tag: 'INFO stats', back: true, backColor: COLORS.sync, backTag: `keyspace_hits:${o.hits}` })
    ctx.log(from, `keyspace_hits:${o.hits}  keyspace_misses:${o.misses}`, 'info')
    if (s.method === 'delta') {
      ctx.log('collector', `increase over 60 s: 360000 hits, 240000 misses = ${o.deltaRate}%`, 'info')
      if (s.failover) ctx.log('collector', 'keyspace_hits went down: counter reset, counted from 0', 'warn')
    } else {
      ctx.log('collector', `${o.hits} / (${o.hits} + ${o.misses}) = ${o.sinceRate}%`, o.sinceRate < VKMON_THRESHOLD ? 'warn' : 'info')
    }
  }
  const alarm: Step = (ctx) => {
    if (o.alarmNow) {
      ctx.emit({ hops: ['collector', 'alarm'], color: COLORS.error, tag: `hit rate ${o.shown}%`, back: true, backColor: COLORS.error, backTag: 'ALARM' })
      ctx.log('alarm', `ALARM: hit rate ${o.shown}% < ${VKMON_THRESHOLD}%, ${o.alarmAfter} min after the drop`, 'err')
    } else {
      ctx.emit({ hops: ['collector', 'alarm'], color: COLORS.hit, tag: `hit rate ${o.shown}%`, back: true, backColor: COLORS.hit, backTag: 'OK' })
      ctx.log('alarm', `OK: ${o.shown}% looks healthy; it would fire after ${o.alarmAfter} min`, 'warn')
    }
  }
  return [traffic, drop, fail, scrape, alarm, () => {}]
}

/** One step of the story per cycle, then a pause before it repeats. */
export function vkmonCycle(round: number, ctx: SimContext) {
  const steps = vkmonSteps(vkmonParams(ctx.params))
  const i = round % steps.length
  steps[i](ctx)
  return i === steps.length - 1 ? 2 : 1.6
}

export function vkmonStats(ctx: SimContext): Stat[] {
  const s = vkmonParams(ctx.params)
  const o = vkmonOutcome(s)
  return [
    { node: 'app', label: 'Real hit rate, last minute', value: `${o.real}%`, num: o.real, tone: 'bad' },
    { node: 'app', label: 'GETs a second', value: '10000', num: 10000 },
    { node: 'primary', label: 'keyspace_hits', value: String(o.hits), num: o.hits },
    { node: 'primary', label: 'keyspace_misses', value: String(o.misses), num: o.misses },
    { node: 'primary', label: 'evicted_keys, last minute', value: String(o.evictedPerMin), num: o.evictedPerMin, tone: 'bad' },
    { node: 'primary', label: 'expired_keys, last minute', value: String(o.expiredPerMin), num: o.expiredPerMin },
    { node: 'replica', label: 'Replica', value: s.failover ? 'promoted at minute 0' : 'standby, no reads', tone: s.failover ? 'bad' : 'neutral' },
    { node: 'collector', label: 'Hit rate shown', value: `${o.shown}%`, num: o.shown, tone: o.shown === o.real ? 'good' : 'bad' },
    { node: 'collector', label: 'Counted since', value: o.countedSince },
    { node: 'collector', label: 'Counter resets seen', value: String(o.resets), num: o.resets },
    { node: 'alarm', label: 'Alarm after', value: `${o.alarmAfter} min`, num: o.alarmAfter, tone: o.alarmAfter > VKMON_NOW ? 'bad' : 'good', failure: o.alarmAfter > VKMON_NOW ? 'Hit rate alarm silent while 40% of GETs miss' : undefined },
    { node: 'alarm', label: 'Alarm at minute 10', value: o.alarmNow ? 'ALARM' : 'OK', tone: o.alarmNow ? 'good' : 'bad' },
  ]
}

export function vkmonConfig(ctx: SimContext): ConfigFile[] {
  const s = vkmonParams(ctx.params)
  const o = vkmonOutcome(s)
  return [
    {
      node: 'primary',
      path: 'INFO stats (minute 10)',
      text: [
        '# Stats',
        `expired_keys:${VKMON_EXPIRED_PER_MIN * ((s.failover ? 0 : s.uptime * 60) + VKMON_NOW)}`,
        `evicted_keys:${o.evictedTotal}`,
        `keyspace_hits:${o.hits}`,
        `keyspace_misses:${o.misses}`,
        s.failover ? '# the promoted replica: it served no reads before minute 0' : `# counting since the process started, ${s.uptime} h before the drop`,
      ].join('\n'),
    },
    {
      node: 'collector',
      path: 'hit rate rule',
      text: s.method === 'since'
        ? ['hit_rate = 100 * keyspace_hits / (keyspace_hits + keyspace_misses)', '# the counters as they are: everything since the process started', `= ${o.sinceRate}%`].join('\n')
        : [
            'hits_1m   = increase(keyspace_hits, 60 s)',
            'misses_1m = increase(keyspace_misses, 60 s)',
            '# a counter that went down was reset: count from 0',
            'hit_rate  = 100 * hits_1m / (hits_1m + misses_1m)',
            `= 100 * 360000 / 600000 = ${o.deltaRate}%`,
          ].join('\n'),
    },
    { node: 'alarm', path: 'this example', text: [`alarm when hit_rate < ${VKMON_THRESHOLD}`, `fires ${o.alarmAfter} min after the drop`, 'workload: 10000 GETs a second, 95% hits, then 60%'].join('\n') },
  ]
}
