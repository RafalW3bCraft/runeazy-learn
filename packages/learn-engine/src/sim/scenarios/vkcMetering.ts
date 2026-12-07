import type { Params } from '../../types'
import type { ConfigFile, SimContext, Stat } from '../types'
import { COLORS, p } from '../types'

// ── Metering a serverless Valkey cache: ECPUs, GB-hours and the node-based alternative ──
//
// Amazon ElastiCache pricing page, read 2026-12-07 (Serverless key terms, pricing examples 1, 2 and 7, FAQ):
// - Data stored is billed in GB-hours. ElastiCache Serverless samples the data stored several times a minute and
//   takes an hourly average. Each cache is metered for at least 100 MB with ElastiCache Serverless for Valkey (1 GB
//   for Redis OSS and Memcached). Each search index adds 30% of the text or numeric data it covers.
// - Requests are billed in ElastiCache Processing Units (ECPUs), which cover vCPU time and data transferred. A
//   simple read or write such as GET or SET takes 1 ECPU per KB transferred: a GET that transfers 3.2 KB takes 3.2
//   ECPUs, and a cache request under 1 KB takes 1 ECPU. A command that takes more vCPU time than a GET or SET is
//   charged by that multiple, and when both dimensions are above the baseline the higher one counts: SORT with 3x
//   the vCPU time transferring 2 KiB takes 3 ECPUs; ZADD with 2x the vCPU time transferring 3 KiB takes 3 ECPUs.
// - Rates in US East (N. Virginia) for Valkey, as used in the page's own examples: 0.084 USD a GB-hour and 0.0023
//   USD per million ECPUs. On-demand nodes are billed per node-hour from launch to termination, a partial hour as a
//   full hour; example 7 prices cache.r7g.large at 0.1752 USD an hour.
// ElastiCache User Guide: cache.r7g.large has 13.07 GiB of memory (Supported node types); reserved-memory-percent
// defaults to 25% and maxmemory is the memory minus the reserve (Managing reserved memory). ElastiCache Serverless
// stores data redundantly across three Availability Zones (Choosing between deployment options).
//
// The story: one application's Valkey cache, run either as an ElastiCache Serverless cache or as a node-based
// cluster of cache.r7g.large shards, each a primary and one replica. You choose the request type, the request rate
// and the data stored. Simplifications, all this example's: the rate and data stored are steady for the hour, so the
// hourly average equals the value; one request type at a time; the node cluster is assumed to keep up with every
// rate offered here (node throughput is not modelled) and needs one shard per 9.80 GiB (13.07 GiB less 25%);
// rates are the ones read on 2026-12-07 for one Region and change over time; data transfer, backups, search
// indexes, usage limits and reserved nodes are not counted. Money is rounded to 4 decimals and shown with 3.

export type VkmeterCmd = 'get' | 'get32' | 'zadd' | 'sort'
export interface VkmeterSetup { cmd: VkmeterCmd; rate: number; data: number }

export const VKMETER_CMDS: Record<VkmeterCmd, { name: string; kb: number; vcpu: number }> = {
  get: { name: 'GET, 500 bytes', kb: 0.5, vcpu: 1 },
  get32: { name: 'GET, 3.2 KB', kb: 3.2, vcpu: 1 },
  zadd: { name: 'ZADD, 3 KiB, 2x vCPU', kb: 3, vcpu: 2 },
  sort: { name: 'SORT, 2 KiB, 3x vCPU', kb: 2, vcpu: 3 },
}
/** USD per GB-hour of data stored, ElastiCache Serverless for Valkey, US East (N. Virginia), read 2026-12-07. */
export const VKMETER_GB_HOUR = 0.084
/** USD per million ECPUs, same source. */
export const VKMETER_PER_M_ECPU = 0.0023
/** Minimum metered data storage per Valkey serverless cache, in GB. */
export const VKMETER_MIN_GB = 0.1
/** USD per node-hour, cache.r7g.large on demand (pricing example 7). */
export const VKMETER_NODE_HOUR = 0.1752
export const VKMETER_NODE_GIB = 13.07
export const VKMETER_RESERVE = 0.25
/** A primary and one replica per shard. */
export const VKMETER_NODES_PER_SHARD = 2

export function vkmeterParams(params: Params): VkmeterSetup {
  const cmd = String(p(params, 'cmd', 'get')) as VkmeterCmd
  return {
    cmd: cmd in VKMETER_CMDS ? cmd : 'get',
    rate: Number(p(params, 'rate', 15)),
    data: Number(p(params, 'data', '1')),
  }
}

const r4 = (n: number) => Math.round(n * 10000) / 10000
const r2 = (n: number) => Math.round(n * 100) / 100
const usd = (n: number) => `${n.toFixed(3)} USD/h`

export function vkmeterOutcome(s: VkmeterSetup) {
  const c = VKMETER_CMDS[s.cmd]
  const ecpuPerReq = Math.max(1, c.kb, c.vcpu)
  const reqPerSec = s.rate * 1000
  const ecpuPerSec = Math.round(reqPerSec * ecpuPerReq)
  const ecpuPerHour = ecpuPerSec * 3600
  const mEcpuPerHour = r2(ecpuPerHour / 1e6)
  const ecpuUsd = r4((ecpuPerHour / 1e6) * VKMETER_PER_M_ECPU)
  const billedGb = Math.max(s.data, VKMETER_MIN_GB)
  const storageUsd = r4(billedGb * VKMETER_GB_HOUR)
  const serverlessUsd = r4(ecpuUsd + storageUsd)
  const maxmemoryGib = r2(VKMETER_NODE_GIB * (1 - VKMETER_RESERVE))
  const dataGib = (s.data * 1e9) / 2 ** 30
  const shards = Math.max(1, Math.ceil(dataGib / (VKMETER_NODE_GIB * (1 - VKMETER_RESERVE))))
  const nodes = shards * VKMETER_NODES_PER_SHARD
  const nodeUsd = r4(nodes * VKMETER_NODE_HOUR)
  // Requests a second at which the serverless bill equals the node-hours, at this request type and data stored.
  const usdPerReqPerSecHour = (ecpuPerReq * 3600 * VKMETER_PER_M_ECPU) / 1e6
  const breakEvenRaw = (nodeUsd - storageUsd) / usdPerReqPerSecHour
  const breakEven = breakEvenRaw > 0 ? Math.round(breakEvenRaw) : null
  const cheaper = serverlessUsd < nodeUsd ? 'serverless' : serverlessUsd > nodeUsd ? 'nodes' : 'equal'
  const larger: 'data' | 'vcpu' | 'floor' = ecpuPerReq === 1 ? 'floor' : c.kb >= c.vcpu ? 'data' : 'vcpu'
  return {
    name: c.name, kb: c.kb, vcpu: c.vcpu, ecpuPerReq, reqPerSec, ecpuPerSec, mEcpuPerHour, ecpuUsd,
    data: s.data, billedGb, storageUsd, serverlessUsd, maxmemoryGib, dataGib: r2(dataGib), shards, nodes, nodeUsd,
    breakEven, cheaper, larger, floored: s.data < VKMETER_MIN_GB,
  }
}

const gb = (n: number) => (n < 1 ? `${Math.round(n * 1000)} MB` : `${n} GB`)

type Step = (ctx: SimContext) => void

function vkmeterSteps(s: VkmeterSetup): Step[] {
  const o = vkmeterOutcome(s)
  const cmdWord = o.name.split(',')[0]
  const requests: Step = (ctx) => {
    for (let i = 0; i < 3; i++) ctx.emit({ hops: ['app', 'endpoint'], color: COLORS.request, tag: i === 0 ? o.name : undefined, back: true, backColor: COLORS.hit, delay: i * 0.3 })
    ctx.emit({ hops: ['endpoint', 'shards'], color: COLORS.request, tag: cmdWord, back: true, backColor: COLORS.hit, delay: 0.5 })
    ctx.log('app', `${o.reqPerSec} requests/s of ${o.name}, all day`, 'info')
    ctx.log('endpoint', 'one endpoint; ElastiCache scales the shards behind it', 'info')
  }
  const ecpu: Step = (ctx) => {
    ctx.emit({ hops: ['endpoint', 'meter'], color: COLORS.sync, tag: `${o.ecpuPerReq} ECPU per request` })
    if (o.larger === 'floor') ctx.log('endpoint', `${o.kb} KB transferred, baseline vCPU: under 1 KB still takes 1 ECPU`, 'info')
    else if (o.larger === 'data') ctx.log('endpoint', `${o.kb} KB transferred, ${o.vcpu}x vCPU: the data dimension wins, ${o.ecpuPerReq} ECPUs`, 'warn')
    else ctx.log('endpoint', `${o.vcpu}x the vCPU time of a GET, ${o.kb} KiB: the vCPU dimension wins, ${o.ecpuPerReq} ECPUs`, 'warn')
    ctx.log('meter', `ElastiCacheProcessingUnits: ${o.ecpuPerSec} a second, ${o.mEcpuPerHour} million an hour`, 'info')
  }
  const storage: Step = (ctx) => {
    ctx.emit({ hops: ['shards', 'meter'], color: COLORS.sync, tag: `BytesUsedForCache ${gb(o.data)}` })
    ctx.log('shards', `data stored ${gb(o.data)}, copied across three Availability Zones`, 'info')
    if (o.floored) ctx.log('meter', `hourly average ${gb(o.data)} is under the 100 MB minimum: metered as 0.1 GB-hours`, 'warn')
    else ctx.log('meter', `sampled several times a minute; hourly average ${o.billedGb} GB = ${o.billedGb} GB-hours`, 'info')
  }
  const bill: Step = (ctx) => {
    ctx.log('meter', `${o.mEcpuPerHour} M ECPUs x 0.0023 = ${o.ecpuUsd.toFixed(4)} USD; ${o.billedGb} GB-h x 0.084 = ${o.storageUsd.toFixed(4)} USD`, 'info')
    ctx.log('meter', `serverless: ${usd(o.serverlessUsd)} (us-east-1 rates read 2026-12-07)`, o.cheaper === 'nodes' ? 'warn' : 'ok')
  }
  const nodes: Step = (ctx) => {
    ctx.emit({ hops: ['app', 'nodes'], color: COLORS.request, tag: 'same load, own cluster', back: true, backColor: COLORS.hit })
    ctx.log('nodes', `${o.dataGib} GiB of data / 9.80 GiB maxmemory per cache.r7g.large = ${o.shards} shard${o.shards > 1 ? 's' : ''}, ${o.nodes} nodes`, 'info')
    ctx.log('nodes', `${o.nodes} x 0.1752 = ${usd(o.nodeUsd)}, the same at any request rate`, 'info')
    if (o.breakEven === null) ctx.log('meter', 'data stored alone costs more than the nodes: no break-even rate', 'err')
    else ctx.log('meter', `break-even: ${o.breakEven} requests/s of this type; cheaper now: ${o.cheaper}`, o.cheaper === 'nodes' ? 'warn' : 'ok')
  }
  return [requests, ecpu, storage, bill, nodes, () => {}]
}

/** One part of the hour's metering per cycle, then a pause before it repeats. */
export function vkmeterCycle(round: number, ctx: SimContext) {
  const steps = vkmeterSteps(vkmeterParams(ctx.params))
  const i = round % steps.length
  steps[i](ctx)
  return i === steps.length - 1 ? 2 : 1.6
}

export function vkmeterStats(ctx: SimContext): Stat[] {
  const o = vkmeterOutcome(vkmeterParams(ctx.params))
  return [
    { node: 'app', label: 'Requests per second', value: String(o.reqPerSec), num: o.reqPerSec },
    { node: 'endpoint', label: 'ECPUs per request', value: String(o.ecpuPerReq), num: o.ecpuPerReq, tone: o.ecpuPerReq > 1 ? 'bad' : 'neutral' },
    { node: 'endpoint', label: 'ECPUs per second', value: String(o.ecpuPerSec), num: o.ecpuPerSec },
    { node: 'shards', label: 'Data stored', value: gb(o.data), num: o.data },
    { node: 'shards', label: 'Billed GB-hours', value: `${o.billedGb} GB-h`, num: o.billedGb, tone: o.floored ? 'bad' : 'neutral' },
    { node: 'meter', label: 'ECPU charge', value: usd(o.ecpuUsd), num: o.ecpuUsd },
    { node: 'meter', label: 'Storage charge', value: usd(o.storageUsd), num: o.storageUsd },
    { node: 'meter', label: 'Serverless cost per hour', value: usd(o.serverlessUsd), num: o.serverlessUsd, tone: o.cheaper === 'nodes' ? 'bad' : 'good' },
    { node: 'nodes', label: 'Node shards needed', value: String(o.shards), num: o.shards },
    { node: 'nodes', label: 'Node cluster per hour', value: usd(o.nodeUsd), num: o.nodeUsd, tone: o.cheaper === 'nodes' ? 'good' : 'neutral' },
    o.breakEven === null
      ? { node: 'nodes', label: 'Break-even request rate', value: 'none: storage alone costs more', tone: 'bad' }
      : { node: 'nodes', label: 'Break-even request rate', value: `${o.breakEven} req/s`, num: o.breakEven },
    { node: 'nodes', label: 'Cheaper option', value: o.cheaper, tone: o.cheaper === 'serverless' ? 'good' : 'neutral' },
  ]
}

export function vkmeterConfig(ctx: SimContext): ConfigFile[] {
  const s = vkmeterParams(ctx.params)
  const o = vkmeterOutcome(s)
  return [
    {
      node: 'endpoint',
      path: 'aws elasticache create-serverless-cache',
      text: [
        'aws elasticache create-serverless-cache \\',
        '  --serverless-cache-name shop-cache \\',
        '  --engine valkey',
        '# no node type, no shard count: billed in ECPUs and GB-hours',
      ].join('\n'),
    },
    {
      node: 'meter',
      path: 'this hour, AWS/ElastiCache (dimension clusterId)',
      text: [
        `ElastiCacheProcessingUnits  ${o.ecpuPerSec * 3600}   (${o.ecpuPerReq} per request)`,
        `BytesUsedForCache           ${Math.round(o.data * 1e9)}   (${gb(o.data)})`,
        `ECPU charge     ${o.mEcpuPerHour} M x 0.0023 USD   = ${o.ecpuUsd.toFixed(4)} USD`,
        `storage charge  ${o.billedGb} GB-h x 0.084 USD = ${o.storageUsd.toFixed(4)} USD${o.floored ? '   # 100 MB minimum' : ''}`,
      ].join('\n'),
    },
    {
      node: 'nodes',
      path: 'node-based alternative, this example',
      text: [
        `cache.r7g.large: 13.07 GiB, less 25% reserved = ${o.maxmemoryGib} GiB maxmemory`,
        `data ${o.dataGib} GiB -> ${o.shards} shard(s) x (primary + replica) = ${o.nodes} nodes`,
        `${o.nodes} x 0.1752 USD = ${o.nodeUsd.toFixed(4)} USD every hour, busy or idle`,
      ].join('\n'),
    },
  ]
}
