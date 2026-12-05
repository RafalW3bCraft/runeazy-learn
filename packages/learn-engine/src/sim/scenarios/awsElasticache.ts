import type { Params } from '../../types'
import type { ConfigFile, SimContext, Stat } from '../types'
import { COLORS, p } from '../types'

// ── Reserved memory on an ElastiCache node ──
//
// Amazon ElastiCache User Guide, node-based clusters running Valkey or Redis OSS: each node type has an amount of
// memory for the engine (Supported node types: cache.m7g.large 6.38 GiB, cache.r7g.large 13.07 GiB,
// cache.r7g.xlarge 26.32 GiB). The parameter reserved-memory-percent, specific to ElastiCache and 25 by default,
// sets part of it aside for nondata uses: client output buffers on replicas, memory lost to fragmentation, and the
// copy-on-write memory of a forked background save. maxmemory equals the node's memory minus the reserve, and when
// the data reaches it the engine evicts keys under maxmemory-policy, volatile-lru by default (only keys with a
// TTL). A background save runs for a snapshot, to synchronise a replica and when a replica is promoted. During a
// forked save, writes go to memory apart from the data; in the worst case, all data rewritten, the node needs
// twice the memory of the data. If FreeableMemory is insufficient for a forked save, ElastiCache switches to a
// forkless save, which uses much less memory but can add client latency. AWS says not to reduce the reserve
// below 25%: a lower reserve can cause data loss, especially during upgrades or other changes to the cluster.
//
// This example's numbers: the application wants to keep 6 GiB of items cached, all with a TTL, and rewrites a
// share of the stored data while a save runs. Simplifications: the save runs on the primary (AWS recommends taking
// backups from a read replica, which has the same node type and the same arithmetic); copy-on-write memory is
// stored data x share rewritten; a save stays forked when that fits in the node's memory not holding data, since
// AWS does not publish its exact test; replica output buffers and fragmentation are not counted; amounts are in
// hundredths of a GiB, rounded at each step so the readouts can be checked by hand.

export interface EcacheSetup { node: string; reserve: number; rewrite: number }

export const ECACHE_NODES: Record<string, number> = {
  'cache.m7g.large': 6.38,
  'cache.r7g.large': 13.07,
  'cache.r7g.xlarge': 26.32,
}
export const ECACHE_WANTED = 6
export const ECACHE_DEFAULT_RESERVE = 25

export function ecacheParams(params: Params): EcacheSetup {
  return {
    node: String(p(params, 'node', 'cache.m7g.large')),
    reserve: Number(p(params, 'reserve', ECACHE_DEFAULT_RESERVE)),
    rewrite: Number(p(params, 'rewrite', 20)),
  }
}

export function ecacheOutcome(s: EcacheSetup) {
  // Hundredths of a GiB, so every step is whole-number arithmetic.
  const memory = Math.round((ECACHE_NODES[s.node] ?? ECACHE_NODES['cache.m7g.large']) * 100)
  const wanted = ECACHE_WANTED * 100
  const maxmemory = Math.round((memory * (100 - s.reserve)) / 100)
  const stored = Math.min(wanted, maxmemory)
  const free = memory - stored
  const cow = Math.round((stored * s.rewrite) / 100)
  const forked = cow <= free
  return {
    memory: memory / 100,
    reserved: (memory - maxmemory) / 100,
    maxmemory: maxmemory / 100,
    stored: stored / 100,
    evicted: (wanted - stored) / 100,
    free: free / 100,
    cow: cow / 100,
    forked,
    save: forked ? 'forked' : 'forkless',
    usage: Math.round((stored * 100) / maxmemory),
    lowReserve: s.reserve < ECACHE_DEFAULT_RESERVE,
  }
}

/** "4.79", "9.80", and "6" for a whole number of GiB. */
export function ecacheGib(value: number) {
  return Number.isInteger(value) ? String(value) : value.toFixed(2)
}

/** Each cycle: the application's traffic, then a background save (a replica sync and a snapshot), then a pause. */
export function ecacheCycle(round: number, ctx: SimContext) {
  const s = ecacheParams(ctx.params)
  const o = ecacheOutcome(s)
  const turn = round % 3
  if (turn === 2) return 1.4
  if (turn === 0) {
    ctx.emit({ hops: ['app', 'primary'], color: COLORS.request, tag: `${ECACHE_WANTED} GiB of pages`, back: true, backColor: COLORS.hit })
    if (o.evicted) ctx.emit({ hops: ['primary', 'app'], color: COLORS.miss, tag: `${ecacheGib(o.evicted)} GiB evicted`, reply: true, delay: 1 })
    ctx.emit({ hops: ['primary', 'cloudwatch'], color: COLORS.sync, tag: `memory ${o.usage}%`, delay: 0.5 })
    ctx.log('primary', `maxmemory ${ecacheGib(o.maxmemory)} GiB of ${ecacheGib(o.memory)} GiB (reserved-memory-percent ${s.reserve}): ${ecacheGib(o.stored)} GiB stored${o.evicted ? `, ${ecacheGib(o.evicted)} GiB evicted by volatile-lru` : ', nothing evicted'}`, o.evicted ? 'warn' : 'ok')
  } else {
    const color = o.forked ? COLORS.sync : COLORS.miss
    ctx.emit({ hops: ['primary', 'replica'], color, tag: `full sync, ${o.save}` })
    ctx.emit({ hops: ['primary', 'backup'], color, tag: `snapshot, ${o.save}`, delay: 0.4 })
    ctx.log('primary', o.forked
      ? `background save: forked; writes copy ${ecacheGib(o.cow)} GiB, ${ecacheGib(o.free)} GiB free`
      : `background save: ${ecacheGib(o.cow)} GiB of writes will not fit in ${ecacheGib(o.free)} GiB free; switched to forkless save, clients may see added latency`, o.forked ? 'ok' : 'warn')
    if (o.lowReserve) ctx.log('primary', `reserved-memory-percent ${s.reserve} is below the default 25: AWS warns this can cause data loss during upgrades and other changes`, 'err')
  }
  return 1.3
}

export function ecacheStats(ctx: SimContext): Stat[] {
  const s = ecacheParams(ctx.params)
  const o = ecacheOutcome(s)
  return [
    { node: 'primary', label: 'Maxmemory', value: `${ecacheGib(o.maxmemory)} GiB`, num: o.maxmemory },
    { node: 'primary', label: 'Evicted', value: `${ecacheGib(o.evicted)} GiB`, num: o.evicted, tone: o.evicted ? 'bad' : 'good' },
    { node: 'primary', label: 'Free memory', value: `${ecacheGib(o.free)} GiB`, num: o.free, tone: o.lowReserve ? 'bad' : 'neutral' },
    { node: 'backup', label: 'Save method', value: o.save, tone: o.forked ? 'good' : 'bad' },
    { node: 'backup', label: 'Copy-on-write need', value: `${ecacheGib(o.cow)} GiB`, num: o.cow },
    { node: 'replica', label: 'Full sync size', value: `${ecacheGib(o.stored)} GiB`, num: o.stored },
    { node: 'cloudwatch', label: 'Memory usage', value: `${o.usage}%`, num: o.usage, tone: o.usage >= 100 ? 'bad' : 'good' },
    { node: 'app', label: 'Data wanted', value: `${ECACHE_WANTED} GiB`, num: ECACHE_WANTED },
  ]
}

export function ecacheConfig(ctx: SimContext): ConfigFile[] {
  const s = ecacheParams(ctx.params)
  const o = ecacheOutcome(s)
  return [
    { node: 'primary', path: 'parameter group', text: `reserved-memory-percent  ${s.reserve}${s.reserve === ECACHE_DEFAULT_RESERVE ? '  (default)' : ''}\nmaxmemory-policy         volatile-lru  (default)\n${s.node}: ${ecacheGib(o.memory)} GiB\nmaxmemory = ${ecacheGib(o.memory)} - ${ecacheGib(o.reserved)} = ${ecacheGib(o.maxmemory)} GiB` },
    { node: 'backup', path: 'this example', text: `wanted ${ECACHE_WANTED} GiB, stored ${ecacheGib(o.stored)} GiB, evicted ${ecacheGib(o.evicted)} GiB\nfree = ${ecacheGib(o.memory)} - ${ecacheGib(o.stored)} = ${ecacheGib(o.free)} GiB\ncopy-on-write = ${ecacheGib(o.stored)} x ${s.rewrite}% = ${ecacheGib(o.cow)} GiB\nsave: ${o.save}` },
  ]
}
