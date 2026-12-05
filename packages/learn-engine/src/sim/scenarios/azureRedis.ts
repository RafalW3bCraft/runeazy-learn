import type { Params } from '../../types'
import type { ConfigFile, SimContext, Stat } from '../types'
import { COLORS, p } from '../types'

// ── Memory reservations, the eviction policy and keys without a TTL in Azure Cache for Redis ──
//
// Microsoft Learn, Azure Cache for Redis. Memory management best practices and Configure Azure Cache for Redis:
// maxmemory is the cache size chosen at creation. maxmemory-reserved holds memory for noncache operations such as
// replication during failover, and maxfragmentationmemory-reserved holds memory for fragmentation; memory reserved
// this way is unavailable for cached data. Each defaults to 10% of maxmemory and may be set from 10% to 60%. A 53 GB
// cache with both at the 10% minimums has about 42 GB for data. The default maxmemory-policy is volatile-lru: only
// keys with a TTL (set with EXPIRE and similar commands) can be evicted, and if no keys have a TTL nothing is
// evicted; allkeys-lru lets any key be evicted; noeviction returns an error when you try to insert data. Microsoft
// recommends setting expirations so keys leave before memory pressure. The Redis eviction docs add that the
// volatile policies behave like noeviction when no key has an expiration, and redis.conf says that with any policy,
// when no suitable key is left, writes that need more memory return an error (Redis source: "OOM command not
// allowed when used memory > 'maxmemory'"). The Used Memory Percentage metric is used memory against maxmemory.
// Retirement FAQ: Basic, Standard and Premium caches retire on September 30, 2028, Enterprise and Enterprise Flash
// on March 31, 2027; Microsoft recommends moving to Azure Managed Redis now.
//
// This example's numbers: a 53 GB cache, the size in Microsoft's own example; the application wants to keep 50 GB
// in it, a share of it written with a TTL. Simplifications: the data limit is maxmemory minus both reservations, as
// in the memory management page's 53 GB example (the configure page's example subtracts only the one value it
// changes); maxfragmentationmemory-reserved stays at its 10% default; data is counted in GB, not keys, in steady
// state: whatever does not fit is either evicted (from the keys the policy may evict) or refused with an OOM error;
// with allkeys-lru the evicted data is split between TTL and no-TTL keys in proportion to their shares, as if every
// key were used equally often; fragmentation, replication buffers in use and expiry before eviction are not
// modelled; amounts are in hundredths of a GB, rounded at each step, so the readouts can be checked by hand.

export interface AzredisSetup { reserve: number; policy: string; ttl: number }

export const AZREDIS_MAXMEMORY = 53
export const AZREDIS_WANTED = 50
/** maxfragmentationmemory-reserved, held at its documented default of 10% of maxmemory. */
export const AZREDIS_FRAG = 10
export const AZREDIS_DEFAULT_RESERVE = 10

export function azredisParams(params: Params): AzredisSetup {
  return {
    reserve: Number(p(params, 'reserve', AZREDIS_DEFAULT_RESERVE)),
    policy: String(p(params, 'policy', 'volatile-lru')),
    ttl: Number(p(params, 'ttl', 10)),
  }
}

export function azredisOutcome(s: AzredisSetup) {
  // Hundredths of a GB, so every step is whole-number arithmetic.
  const maxmemory = AZREDIS_MAXMEMORY * 100
  const wanted = AZREDIS_WANTED * 100
  const reserve = Math.min(60, Math.max(10, s.reserve))
  const reserved = Math.round((maxmemory * reserve) / 100)
  const frag = Math.round((maxmemory * AZREDIS_FRAG) / 100)
  const limit = maxmemory - reserved - frag
  const stored = Math.min(wanted, limit)
  const excess = wanted - stored
  const withTtl = Math.round((wanted * s.ttl) / 100)
  const evictable = s.policy === 'allkeys-lru' ? wanted : s.policy === 'noeviction' ? 0 : withTtl
  const evicted = Math.min(excess, evictable)
  const refused = excess - evicted
  const noTtlEvicted = s.policy === 'allkeys-lru' ? Math.round((evicted * (100 - s.ttl)) / 100) : 0
  return {
    maxmemory: maxmemory / 100,
    reserved: reserved / 100,
    frag: frag / 100,
    limit: limit / 100,
    stored: stored / 100,
    excess: excess / 100,
    evictable: evictable / 100,
    evicted: evicted / 100,
    refused: refused / 100,
    noTtlEvicted: noTtlEvicted / 100,
    oom: refused > 0,
    usedPct: Math.round((stored * 100) / maxmemory),
  }
}

/** "42.4", "12.74", and "5" for a whole number of GB. */
export function azredisGb(value: number) {
  return String(Math.round(value * 100) / 100)
}

/** Each cycle: the application's writes, then replication and metrics, then a pause. */
export function azredisCycle(round: number, ctx: SimContext) {
  const s = azredisParams(ctx.params)
  const o = azredisOutcome(s)
  const turn = round % 3
  if (turn === 2) return 1.4
  if (turn === 0) {
    ctx.emit({ hops: ['app', 'cache'], color: COLORS.request, tag: `SET, ${AZREDIS_WANTED} GB wanted`, back: !o.oom, backColor: COLORS.hit, backTag: 'OK' })
    if (o.evicted) ctx.emit({ hops: ['cache', 'app'], color: COLORS.miss, tag: `${azredisGb(o.evicted)} GB evicted`, reply: true, delay: 0.8 })
    if (o.oom) ctx.emit({ hops: ['cache', 'app'], color: COLORS.error, tag: `OOM, ${azredisGb(o.refused)} GB refused`, reply: true, delay: 1.1 })
    ctx.log('cache', `data limit ${azredisGb(o.limit)} GB of ${o.maxmemory} GB: ${azredisGb(o.stored)} GB stored, ${azredisGb(o.excess)} GB more wanted; ${s.policy} may evict ${azredisGb(o.evictable)} GB`, o.excess ? 'warn' : 'ok')
    if (o.oom) ctx.log('app', `(error) OOM command not allowed when used memory > 'maxmemory': ${azredisGb(o.refused)} GB of writes refused`, 'err')
    else if (o.noTtlEvicted) ctx.log('app', `no write errors, but ${azredisGb(o.noTtlEvicted)} GB of keys without a TTL were evicted`, 'warn')
  } else {
    ctx.emit({ hops: ['cache', 'replica'], color: COLORS.sync, tag: `replicate, ${azredisGb(o.reserved)} GB held` })
    ctx.emit({ hops: ['cache', 'monitor'], color: o.oom ? COLORS.error : COLORS.sync, tag: `used memory ${o.usedPct}%`, delay: 0.4 })
    ctx.log('monitor', `Used Memory Percentage ${o.usedPct}% (of maxmemory ${o.maxmemory} GB); evicted ${azredisGb(o.evicted)} GB${o.oom ? '; clients see OOM errors' : ''}`, o.oom ? 'err' : 'info')
  }
  return 1.3
}

export function azredisStats(ctx: SimContext): Stat[] {
  const s = azredisParams(ctx.params)
  const o = azredisOutcome(s)
  return [
    { node: 'app', label: 'Data refused', value: `${azredisGb(o.refused)} GB`, num: o.refused, tone: o.oom ? 'bad' : 'good' },
    { node: 'app', label: 'Writes', value: o.oom ? 'OOM errors' : 'accepted', tone: o.oom ? 'bad' : 'good' },
    { node: 'app', label: 'No-TTL data evicted', value: `${azredisGb(o.noTtlEvicted)} GB`, num: o.noTtlEvicted, tone: o.noTtlEvicted ? 'bad' : 'neutral' },
    { node: 'cache', label: 'Data limit', value: `${azredisGb(o.limit)} GB`, num: o.limit },
    { node: 'cache', label: 'Evictable data', value: `${azredisGb(o.evictable)} GB`, num: o.evictable },
    { node: 'cache', label: 'Fragmentation reserve', value: `${azredisGb(o.frag)} GB`, num: o.frag },
    { node: 'replica', label: 'Reserved for replication', value: `${azredisGb(o.reserved)} GB`, num: o.reserved },
    { node: 'monitor', label: 'Evicted', value: `${azredisGb(o.evicted)} GB`, num: o.evicted, tone: o.evicted ? 'neutral' : 'good' },
    { node: 'monitor', label: 'Used Memory Percentage', value: `${o.usedPct}%`, num: o.usedPct },
  ]
}

export function azredisConfig(ctx: SimContext): ConfigFile[] {
  const s = azredisParams(ctx.params)
  const o = azredisOutcome(s)
  return [
    { node: 'cache', path: 'Advanced settings', text: `maxmemory-policy                  ${s.policy}${s.policy === 'volatile-lru' ? '  (default)' : ''}\nmaxmemory-reserved                ${s.reserve}%  = ${azredisGb(o.reserved)} GB${s.reserve === AZREDIS_DEFAULT_RESERVE ? '  (default)' : ''}\nmaxfragmentationmemory-reserved   ${AZREDIS_FRAG}%  = ${azredisGb(o.frag)} GB  (default)\ndata limit = ${o.maxmemory} - ${azredisGb(o.reserved)} - ${azredisGb(o.frag)} = ${azredisGb(o.limit)} GB` },
    { node: 'app', path: 'this example', text: `wanted ${AZREDIS_WANTED} GB, ${s.ttl}% written with a TTL\nstored ${azredisGb(o.stored)} GB, over the limit ${azredisGb(o.excess)} GB\n${s.policy} may evict ${azredisGb(o.evictable)} GB\nevicted ${azredisGb(o.evicted)} GB, refused (OOM) ${azredisGb(o.refused)} GB` },
  ]
}
