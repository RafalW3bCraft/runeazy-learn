import type { Params } from '../../types'
import type { ConfigFile, SimContext, Stat } from '../types'
import { COLORS, p } from '../types'

// ── Network block storage: a disk across the network, limited by IOPS, throughput and latency ──
//
// A volume is provisioned with an IOPS limit and a throughput limit: gp3's baseline is 3,000 IOPS and 125 MiB/s, and
// gp3 can be provisioned higher (16,000 IOPS and 1,000 MiB/s here, within its 80,000 and 2,000 maximums). Every I/O
// crosses the network to storage servers and back; the model assumes 1 ms for a general-purpose volume (AWS says
// single-digit milliseconds) and 0.5 ms for a low-latency one (io2a: an average under 500 microseconds for 16 KiB).
// With a queue depth of q I/Os in flight and latency L, at most q / L complete per second (Little's law), so
// achieved IOPS = min(q / L, IOPS limit, throughput limit / I/O size), and latency grows to q / IOPS when the volume
// is the limit. Each volume's data is chain-replicated from a primary to a replica storage server (Physalia). If the
// primary fails, I/O waits until the configuration store names a new primary; if that store is overloaded too, as
// in April 2011, I/O stays blocked.

export interface Vol { label: string; iops: number; mibs: number }
export const VOLUMES: Record<string, Vol> = {
  base: { label: 'gp3 baseline', iops: 3000, mibs: 125 },
  prov: { label: 'gp3 provisioned', iops: 16000, mibs: 1000 },
}
export interface BlockSetup { volume: string; latency: number; size: number; depth: number; primary: string; store: string }

export function blockParams(params: Params): BlockSetup {
  return {
    volume: String(p(params, 'volume', 'base')),
    latency: Number(p(params, 'latency', 1)),
    size: Number(p(params, 'size', 16)),
    depth: Number(p(params, 'depth', 1)),
    primary: String(p(params, 'primary', 'ok')),
    store: String(p(params, 'store', 'ok')),
  }
}

const r1 = (x: number) => Math.round(x * 10) / 10

export function blockOutcome(s: BlockSetup) {
  const v = VOLUMES[s.volume] ?? VOLUMES.base
  const offered = (s.depth / s.latency) * 1000
  const tputIops = (v.mibs * 1024) / s.size
  const blocked = s.primary === 'failed' && s.store === 'overloaded'
  const failover = s.primary === 'failed' && !blocked
  const iops = blocked ? 0 : Math.min(offered, v.iops, tputIops)
  const bound = blocked ? 'blocked' : iops === offered ? 'latency' : iops === v.iops ? 'IOPS limit' : 'throughput limit'
  return {
    v, offered: Math.round(offered), tputIops: Math.round(tputIops), blocked, failover,
    iops: Math.round(iops),
    mibs: r1((iops * s.size) / 1024),
    latency: iops > 0 ? Math.round((s.depth / iops) * 1000 * 100) / 100 : Infinity,
    bound,
    depthNeeded: Math.ceil((v.iops * s.latency) / 1000),
  }
}

/** I/Os travel from the instance to the primary, down the chain to the replica, and back. */
export function blockCycle(_round: number, ctx: SimContext) {
  const s = blockParams(ctx.params)
  const o = blockOutcome(s)
  if (o.blocked) {
    ctx.emit({ hops: ['instance', 'primary'], color: COLORS.error, tag: 'write', dropAt: 1, dropTag: 'no primary' })
    ctx.emit({ hops: ['primary', 'config'], color: COLORS.error, tag: 'who is primary?', delay: 0.4, dropAt: 1, dropTag: 'store overloaded' })
    ctx.log('instance', 'primary lost and the configuration store cannot answer: every I/O waits', 'err')
    return 2.6
  }
  if (o.failover) {
    ctx.emit({ hops: ['replica', 'config'], color: COLORS.sync, tag: 'become primary' })
    ctx.emit({ hops: ['instance', 'replica'], color: COLORS.request, tag: 'I/O to new primary', delay: 0.6 })
    ctx.log('config', 'primary lost: the configuration store names the replica as primary; I/O resumes with one copy until re-mirrored', 'warn')
    return 2.6
  }
  ctx.emit({ hops: ['instance', 'primary', 'replica'], color: COLORS.write, tag: `${s.depth} x ${s.size} KiB in flight` })
  ctx.emit({ hops: ['replica', 'primary', 'instance'], color: COLORS.hit, tag: `ack, ${o.latency} ms`, delay: 0.7 })
  ctx.log('instance', `${o.iops.toLocaleString('en-GB')} IOPS, ${o.mibs} MiB/s, limited by ${o.bound}`, o.bound === 'latency' ? 'warn' : 'info')
  return 2.6
}

export function blockStats(ctx: SimContext): Stat[] {
  const s = blockParams(ctx.params)
  const o = blockOutcome(s)
  const lat = Number.isFinite(o.latency) ? `${o.latency} ms` : 'blocked'
  return [
    { node: 'instance', label: 'IOPS', value: o.iops.toLocaleString('en-GB'), num: o.iops, tone: o.blocked ? 'bad' : 'neutral', ...(o.blocked ? { failure: 'volume I/O blocked: no primary and no configuration' } : {}) },
    { node: 'instance', label: 'Throughput', value: `${o.mibs} MiB/s`, num: o.mibs },
    { node: 'primary', label: 'I/O latency', value: lat, num: Number.isFinite(o.latency) ? o.latency : 999, tone: Number.isFinite(o.latency) && o.latency > s.latency * 2 ? 'bad' : 'neutral' },
    { node: 'primary', label: 'Limited by', value: o.bound, num: 0 },
    { node: 'instance', label: 'Queue depth to fill', value: String(o.depthNeeded), num: o.depthNeeded },
    { node: 'replica', label: 'Copies of new writes', value: o.blocked ? 'none' : o.failover ? '1' : '2', num: o.blocked ? 0 : o.failover ? 1 : 2, tone: o.failover || o.blocked ? 'bad' : 'good' },
  ]
}

export function blockConfig(ctx: SimContext): ConfigFile[] {
  const s = blockParams(ctx.params)
  const o = blockOutcome(s)
  return [
    { node: 'instance', path: 'volume', text: `${o.v.label}: ${o.v.iops.toLocaleString('en-GB')} IOPS, ${o.v.mibs} MiB/s\nI/O size ${s.size} KiB: throughput allows ${o.tputIops.toLocaleString('en-GB')} IOPS\nlatency ${s.latency} ms, queue depth ${s.depth}: ${s.depth} / ${s.latency} ms = ${o.offered.toLocaleString('en-GB')} IOPS offered` },
    { node: 'primary', path: 'result', text: o.blocked ? 'blocked: no primary' : `IOPS = min(${o.offered.toLocaleString('en-GB')}, ${o.v.iops.toLocaleString('en-GB')}, ${o.tputIops.toLocaleString('en-GB')}) = ${o.iops.toLocaleString('en-GB')} (${o.bound})\nlatency = ${s.depth} / ${o.iops.toLocaleString('en-GB')} = ${o.latency} ms\nqueue depth to reach the limit: ${o.depthNeeded}` },
    { node: 'config', path: 'replication', text: `chain: instance -> primary -> replica\nprimary: ${s.primary}, configuration store: ${s.store}\n${o.blocked ? 'no new primary can be named: I/O blocked' : o.failover ? 'replica promoted; one copy until re-mirrored' : 'two copies of every write'}` },
  ]
}
