import type { Params } from '../../types'
import type { ConfigFile, SimContext, Stat } from '../types'
import { COLORS, p } from '../types'

// ── Azure Cosmos DB: request units, physical partitions and a hot tenant ──
//
// Microsoft Learn, Azure Cosmos DB (Partitioning and horizontal scaling; Service quotas and default limits; Best
// practices for scaling provisioned throughput; Troubleshoot request rate too large exceptions; Monitor normalized
// request units; Request units; Create a synthetic partition key): items with the same partition key value form a
// logical partition; Azure Cosmos DB hashes the value and maps each logical partition to exactly one physical
// partition. Each physical partition provides up to 10,000 RU/s, so a logical partition is also limited to 10,000
// RU/s, and a logical partition stores up to 20 GB. Provisioned throughput is divided evenly among physical
// partitions. Raising RU/s past (physical partitions x 10,000) splits partitions until there are
// ROUNDUP(RU/s / 10,000) of them. A request that would take a partition past its share is rate limited with status
// 429 (Request rate is large); the SDKs retry 429s, typically up to nine times. Normalized RU consumption, per
// PartitionKeyRangeId, shows one partition at 100% while others idle. A synthetic key that concatenates properties
// spreads the load over many logical partitions. A point read of a 1 KB item costs 1 RU.
//
// This example's numbers, not Microsoft's: an orders container takes 2,000 writes a second at 10 RU each (the
// write charge the scaling guide assumes in its 1 KB ingestion example), 20,000 RU/s in all; Contoso, the largest
// tenant, sends the share you set and the other tenants are many and small; the container holds 30 GB, split
// between tenants in the same proportion; Contoso has 2,000 users. Simplifications: the physical partition count
// is exactly ROUNDUP(RU/s / 10,000), as after a scale-up (a container created at that RU/s, or holding more data,
// can start with more); small tenants and synthetic keys spread perfectly evenly; every RU over a partition's share
// in a second is a rejected write, with no SDK retries or throughput redistribution (preview) counted. Burst
// capacity does not apply: it only serves physical partitions with less than 3,000 RU/s, and every setting here
// gives at least 7,500.

export interface CosmosSetup { key: string; ru: number; hot: number }

export const COSMOS_PARTITION_RU = 10000
export const COSMOS_LOGICAL_GB = 20
export const COSMOS_WRITE_RU = 10
export const COSMOS_WRITES = 2000
export const COSMOS_DATA_GB = 30
export const COSMOS_CONTOSO_USERS = 2000

export function cosmosParams(params: Params): CosmosSetup {
  return { key: String(p(params, 'key', 'tenant')), ru: Number(p(params, 'ru', 30000)), hot: Number(p(params, 'hot', 60)) }
}

export function cosmosOutcome(s: CosmosSetup) {
  const demand = COSMOS_WRITES * COSMOS_WRITE_RU
  const partitions = Math.max(1, Math.ceil(s.ru / COSMOS_PARTITION_RU))
  const budget = Math.round(s.ru / partitions)
  const contoso = Math.round((demand * s.hot) / 100)
  const spread = s.key !== 'tenant'
  // Partition 1 holds Contoso's logical partition when the key is /tenantId; the rest spreads evenly.
  const otherLoad = Math.round(spread ? demand / partitions : (demand - contoso) / partitions)
  const p1Load = spread ? otherLoad : contoso + otherLoad
  const over = (load: number) => Math.max(0, load - budget)
  const limitedRu = over(p1Load) + (partitions - 1) * over(otherLoad)
  const limited = Math.round(limitedRu / COSMOS_WRITE_RU)
  const served = demand - limitedRu
  const contosoGb = (COSMOS_DATA_GB * s.hot) / 100
  const largestGb = spread ? Math.round((contosoGb / COSMOS_CONTOSO_USERS) * 1000) / 1000 : Math.round(contosoGb * 10) / 10
  return {
    demand, partitions, budget, contoso, p1Load, otherLoad, limitedRu, limited,
    limitedShare: Math.round((limited * 100) / COSMOS_WRITES),
    p1Normalized: Math.min(100, Math.round((p1Load * 100) / budget)),
    otherNormalized: Math.min(100, Math.round((otherLoad * 100) / budget)),
    used: Math.round((served * 100) / s.ru),
    // Even with unlimited RU/s, one logical partition gets at most 10,000 RU/s.
    neverFits: !spread && contoso > COSMOS_PARTITION_RU,
    largestGb,
    overStorage: largestGb > COSMOS_LOGICAL_GB,
  }
}

/** Each cycle: a second of writes, the metrics, then a pause. */
export function cosmosCycle(round: number, ctx: SimContext) {
  const s = cosmosParams(ctx.params)
  const o = cosmosOutcome(s)
  const turn = round % 3
  if (turn === 2) return 1.4
  if (turn === 1) {
    ctx.emit({ hops: ['cosmos', 'monitor'], color: COLORS.sync, tag: `normalized ${o.p1Normalized}% / ${o.otherNormalized}%` })
    ctx.log('monitor', `Normalized RU Consumption by PartitionKeyRangeId: partition 1 ${o.p1Normalized}%, others ${o.otherNormalized}%; 429s ${o.limited}/s (${o.limitedShare}%)`, o.limited ? 'warn' : 'ok')
    return 1.3
  }
  const p1Hot = o.p1Load > o.budget
  ctx.emit({ hops: ['app', 'cosmos'], color: COLORS.request, tag: `${COSMOS_WRITES} writes/s x ${COSMOS_WRITE_RU} RU` })
  ctx.emit({ hops: ['cosmos', 'p1'], color: p1Hot ? COLORS.miss : COLORS.request, tag: `${o.p1Load} of ${o.budget} RU/s`, back: true, backColor: COLORS.hit, delay: 0.4 })
  if (o.partitions > 1) ctx.emit({ hops: ['cosmos', 'rest'], color: COLORS.request, tag: `${o.otherLoad} RU/s x ${o.partitions - 1}`, back: true, backColor: COLORS.hit, delay: 0.4 })
  if (o.limited) ctx.emit({ hops: ['cosmos', 'app'], color: COLORS.error, tag: `${o.limited}/s 429`, reply: true, delay: 1 })
  ctx.log('cosmos', `${o.demand} RU/s on ${o.partitions} physical partition${o.partitions > 1 ? 's' : ''} of ${o.budget} RU/s${o.limited ? `: ${o.limited} writes/s get 429 Request rate is large` : ''}`, o.limited ? 'err' : 'ok')
  ctx.log('p1', s.key === 'tenant' ? `holds Contoso's logical partition: ${o.contoso} RU/s of it${o.neverFits ? `, over the ${COSMOS_PARTITION_RU} RU/s any logical partition can get` : ''}` : 'Contoso is spread over many tenantId-userId values', o.neverFits ? 'err' : 'info')
  return 1.3
}

export function cosmosStats(ctx: SimContext): Stat[] {
  const s = cosmosParams(ctx.params)
  const o = cosmosOutcome(s)
  return [
    { node: 'cosmos', label: 'Writes rate limited (429)', value: `${o.limited}/s`, num: o.limited, tone: o.limited ? 'bad' : 'good' },
    { node: 'cosmos', label: 'Share rate limited', value: `${o.limitedShare}%`, num: o.limitedShare, tone: o.limitedShare ? 'bad' : 'good' },
    { node: 'p1', label: 'Partition 1 load', value: `${o.p1Load} RU/s`, num: o.p1Load, tone: o.p1Load > o.budget ? 'bad' : 'good' },
    { node: 'p1', label: 'Partition 1 normalized RU', value: `${o.p1Normalized}%`, num: o.p1Normalized, tone: o.p1Load > o.budget ? 'bad' : 'good' },
    { node: 'rest', label: 'Load per other partition', value: `${o.otherLoad} RU/s`, num: o.otherLoad },
    { node: 'rest', label: 'Other partitions', value: String(o.partitions - 1), num: o.partitions - 1 },
    { node: 'monitor', label: 'Physical partitions', value: String(o.partitions), num: o.partitions },
    { node: 'monitor', label: 'RU/s per partition', value: `${o.budget} RU/s`, num: o.budget },
    { node: 'monitor', label: 'Provisioned RU/s used', value: `${o.used}%`, num: o.used },
    { node: 'app', label: 'Contoso demand', value: `${o.contoso} RU/s`, num: o.contoso, tone: o.neverFits ? 'bad' : undefined },
    { node: 'app', label: 'Largest logical partition', value: `${o.largestGb} GB`, num: o.largestGb, tone: o.overStorage ? 'bad' : 'good' },
  ]
}

export function cosmosConfig(ctx: SimContext): ConfigFile[] {
  const s = cosmosParams(ctx.params)
  const o = cosmosOutcome(s)
  return [
    { node: 'cosmos', path: 'orders container (this example)', text: `partition key: ${s.key === 'tenant' ? '/tenantId          ("Contoso")' : '/tenantUserId      ("Contoso-u1042")'}\nthroughput:    ${s.ru} RU/s, manual\nphysical:      ROUNDUP(${s.ru} / ${COSMOS_PARTITION_RU}) = ${o.partitions} partitions\neach gets:     ${s.ru} / ${o.partitions} = ${o.budget} RU/s` },
    { node: 'app', path: 'demand (this example)', text: `${COSMOS_WRITES} writes/s x ${COSMOS_WRITE_RU} RU = ${o.demand} RU/s\nContoso: ${s.hot}% = ${o.contoso} RU/s\nother tenants: ${o.demand - o.contoso} RU/s, many small keys\nlargest logical partition: ${o.largestGb} GB of ${COSMOS_LOGICAL_GB} GB` },
    { node: 'p1', path: 'partition 1', text: `load:   ${o.p1Load} of ${o.budget} RU/s\nover:   ${Math.max(0, o.p1Load - o.budget)} RU/s -> 429\nnormalized RU consumption: ${o.p1Normalized}%${o.neverFits ? `\nContoso alone needs ${o.contoso} RU/s: one logical partition\ngets at most ${COSMOS_PARTITION_RU} RU/s, whatever is provisioned` : ''}` },
  ]
}
