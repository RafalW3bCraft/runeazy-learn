import type { Params } from '../../types'
import type { ConfigFile, SimContext, Stat } from '../types'
import { COLORS, p } from '../types'

// ── Persistent Disk performance: the disk's limit and the VM's limit ──
//
// Compute Engine docs, Persistent Disk performance overview: "Actual Performance = MIN (disk performance limit, VM
// machine type limit)". The disk's limit grows with its size: each GiB includes a fixed amount of IOPS and
// throughput, and Balanced and SSD Persistent Disk add a baseline that does not depend on size. Zonal figures:
// pd-standard 0.75 read IOPS and 0.12 MiB/s per GiB, no baseline, at most 7,500 read IOPS per instance; pd-balanced
// 3,000 + 6 per GiB, 140 + 0.28 MiB/s per GiB, at most 80,000 IOPS; pd-ssd 6,000 + 30 per GiB, 240 + 0.48 MiB/s per
// GiB, at most 100,000 IOPS; read throughput at most 1,200 MiB/s for each. The VM's limit depends on the machine
// series and its vCPU count. For N2 instances the read limits are, for 2-7, 8-15, 16-31, 32-63 and 64 or more
// vCPUs: pd-balanced 15,000 / 15,000 / 20,000 / 50,000 / 80,000 IOPS, pd-ssd 15,000 / 15,000 / 25,000 / 60,000 /
// 100,000 IOPS, pd-standard 3,000 / 5,000 / 7,500 read IOPS from 16 vCPUs up; read throughput 240 / 800 / 1,200
// MiB/s for all three. To raise a Persistent Disk volume's limit you grow it, and a disk can never be made smaller.
// Hyperdisk, which Google recommends where the machine series supports it, lets you provision IOPS and throughput
// independently of size, but it too is held to the limit of the instance it is attached to.
//
// Simplifications: one zonal data disk is the only disk of its type on an N2 VM (the docs apply the formula to the
// combined size of all attached disks of one type, and share the baseline between them); the model uses the READ
// limits (for pd-standard the write limits differ: 1.5 IOPS per GiB, 15,000 per instance, 400 MiB/s); IOPS and
// throughput are each checked against their own pair of limits and the I/O size that links them is not modelled;
// the database that wants 20,000 read IOPS at peak is this example's number, and what it cannot get is shown as a
// shortfall (an orange packet, since the reads are held back, not failed), not as a queue or latency.

export interface GpdSetup { type: string; size: number; machine: string }

export const GPD_TARGET = 20000
export const GPD_TYPES: Record<string, { name: string; perGib: number; base: number; max: number; tpPerGib: number; tpBase: number; tpMax: number }> = {
  'pd-standard': { name: 'Standard', perGib: 0.75, base: 0, max: 7500, tpPerGib: 0.12, tpBase: 0, tpMax: 1200 },
  'pd-balanced': { name: 'Balanced', perGib: 6, base: 3000, max: 80000, tpPerGib: 0.28, tpBase: 140, tpMax: 1200 },
  'pd-ssd': { name: 'SSD', perGib: 30, base: 6000, max: 100000, tpPerGib: 0.48, tpBase: 240, tpMax: 1200 },
}
export const GPD_MACHINES: Record<string, number> = { 'n2-standard-4': 4, 'n2-standard-8': 8, 'n2-standard-16': 16, 'n2-standard-32': 32, 'n2-standard-64': 64 }
/** N2 read limits per instance, by vCPU band: 2-7, 8-15, 16-31, 32-63, 64 or more. */
const N2_IOPS: Record<string, number[]> = {
  'pd-standard': [3000, 5000, 7500, 7500, 7500],
  'pd-balanced': [15000, 15000, 20000, 50000, 80000],
  'pd-ssd': [15000, 15000, 25000, 60000, 100000],
}
const N2_THROUGHPUT = [240, 800, 1200, 1200, 1200]

export function gpdParams(params: Params): GpdSetup {
  return { type: String(p(params, 'type', 'pd-balanced')), size: Number(p(params, 'size', 500)), machine: String(p(params, 'machine', 'n2-standard-4')) }
}

/** The N2 instance's own read limits for a disk type at a vCPU count. */
export function gpdVmLimit(type: string, vcpus: number) {
  const band = vcpus >= 64 ? 4 : vcpus >= 32 ? 3 : vcpus >= 16 ? 2 : vcpus >= 8 ? 1 : 0
  return { iops: (N2_IOPS[type] ?? N2_IOPS['pd-balanced'])[band], throughput: N2_THROUGHPUT[band] }
}

const tenth = (n: number) => Math.round(n * 10) / 10
const holder = (disk: number, vm: number, scaled: number, max: number) =>
  vm < disk ? 'VM limit' : scaled > max ? 'type maximum' : vm === disk ? 'both limits' : 'disk size'

export function gpdOutcome(s: GpdSetup) {
  const t = GPD_TYPES[s.type] ?? GPD_TYPES['pd-balanced']
  const vcpus = GPD_MACHINES[s.machine] ?? 4
  const vm = gpdVmLimit(s.type in GPD_TYPES ? s.type : 'pd-balanced', vcpus)
  const scaled = tenth(t.base + t.perGib * s.size)
  const diskIops = Math.min(t.max, scaled)
  const iops = Math.min(diskIops, vm.iops)
  const tpScaled = tenth(t.tpBase + t.tpPerGib * s.size)
  const diskThroughput = Math.min(t.tpMax, tpScaled)
  const throughput = Math.min(diskThroughput, vm.throughput)
  return {
    vcpus, scaled, diskIops, vmIops: vm.iops, iops,
    heldBy: holder(diskIops, vm.iops, scaled, t.max),
    outOfReach: tenth(diskIops - iops),
    delivered: Math.min(GPD_TARGET, iops),
    short: Math.max(0, tenth(GPD_TARGET - iops)),
    diskThroughput, vmThroughput: vm.throughput, throughput,
    throughputHeldBy: holder(diskThroughput, vm.throughput, tpScaled, t.tpMax),
  }
}

/** Each cycle: one second of the database's peak reads, then the metrics, then a pause. */
export function gpdCycle(round: number, ctx: SimContext) {
  const s = gpdParams(ctx.params)
  const o = gpdOutcome(s)
  const turn = round % 3
  if (turn === 2) return 1.4
  if (turn === 0) {
    ctx.emit({ hops: ['app', 'vm'], color: COLORS.request, tag: `${GPD_TARGET} reads/s wanted` })
    ctx.emit({ hops: ['vm', 'disk'], color: COLORS.request, tag: `${o.delivered} IOPS`, back: true, backColor: COLORS.hit, delay: 0.4 })
    if (o.short) ctx.emit({ hops: ['vm', 'app'], color: COLORS.miss, tag: `${o.short} IOPS held back`, reply: true, delay: 1 })
    ctx.log('vm', `${s.machine} with ${s.size} GiB ${s.type}: min(disk ${o.diskIops}, VM ${o.vmIops}) = ${o.iops} IOPS, held back by ${o.heldBy}`, o.short ? 'warn' : 'ok')
  } else {
    ctx.emit({ hops: ['vm', 'monitoring'], color: COLORS.sync, tag: `peak ${o.delivered} read ops/s` })
    ctx.log('disk', `throughput: min(disk ${o.diskThroughput}, VM ${o.vmThroughput}) = ${o.throughput} MiB/s, held back by ${o.throughputHeldBy}`, 'info')
  }
  return 1.3
}

export function gpdStats(ctx: SimContext): Stat[] {
  const s = gpdParams(ctx.params)
  const o = gpdOutcome(s)
  return [
    { node: 'vm', label: 'Usable IOPS', value: String(o.iops), num: o.iops, tone: o.short ? 'bad' : 'good' },
    { node: 'vm', label: 'IOPS held back by', value: o.heldBy },
    { node: 'vm', label: 'VM IOPS limit', value: String(o.vmIops), num: o.vmIops },
    { node: 'vm', label: 'Usable throughput', value: `${o.throughput} MiB/s`, num: o.throughput },
    { node: 'disk', label: 'Disk IOPS limit', value: String(o.diskIops), num: o.diskIops },
    { node: 'disk', label: 'Disk IOPS out of reach', value: String(o.outOfReach), num: o.outOfReach, tone: o.outOfReach ? 'bad' : 'good' },
    { node: 'disk', label: 'Disk throughput limit', value: `${o.diskThroughput} MiB/s`, num: o.diskThroughput },
    { node: 'app', label: 'Short of target', value: String(o.short), num: o.short, tone: o.short ? 'bad' : 'good' },
    { node: 'monitoring', label: 'Peak read ops', value: `${o.delivered}/s`, num: o.delivered },
  ]
}

export function gpdConfig(ctx: SimContext): ConfigFile[] {
  const s = gpdParams(ctx.params)
  const o = gpdOutcome(s)
  const t = GPD_TYPES[s.type] ?? GPD_TYPES['pd-balanced']
  return [
    { node: 'disk', path: 'disk limit (zonal, read)', text: `${s.type}, ${s.size} GiB\nIOPS: min(${t.max}, ${t.base} + ${t.perGib} x ${s.size}) = ${o.diskIops}\nMiB/s: min(${t.tpMax}, ${t.tpBase} + ${t.tpPerGib} x ${s.size}) = ${o.diskThroughput}` },
    { node: 'vm', path: 'VM limit (N2, read)', text: `${s.machine}: ${o.vcpus} vCPUs\n${s.type}: ${o.vmIops} IOPS, ${o.vmThroughput} MiB/s\nusable: min(${o.diskIops}, ${o.vmIops}) = ${o.iops} IOPS\n        min(${o.diskThroughput}, ${o.vmThroughput}) = ${o.throughput} MiB/s` },
    { node: 'app', path: 'this example', text: `the database wants ${GPD_TARGET} read IOPS at peak\nusable ${o.iops}: ${o.short ? `${o.short} short` : 'target met'}` },
  ]
}
