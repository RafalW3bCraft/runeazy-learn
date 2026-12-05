import type { Params } from '../../types'
import type { ConfigFile, SimContext, Stat } from '../types'
import { COLORS, p } from '../types'

// ── Azure managed disks: striped Premium SSDs against the VM's uncached limit ──
//
// Microsoft Learn, Virtual machine and disk performance: VMs have IOPS and throughput limits by type and size, and
// managed disks have their own. I/O on the uncached path (host caching None) runs "based on disk-level provisioning
// and then VM network-level provisioning". When the disks cannot serve what is asked, the application is capped by
// the disks (disk-level capping); when the VM size cannot, it is capped by the VM (VM I/O capping: a Standard_D8s_v3
// handles 12,800 uncached IOPS however fast its P30 disks are). Host caching adds a separate cached limit (16,000
// IOPS on a Standard_D8s_v3): cache-hit reads count only toward it, so cached and uncached disks together can exceed
// the uncached limit. Azure managed disk types: a Premium SSD's IOPS are fixed by its size: P10 500, P15 1,100,
// P20 2,300, P30 5,000, P40 7,500, P50 7,500 (P40 and P50 differ in capacity, not IOPS). Designing for high
// performance with premium storage: stripe several disks for a combined limit (two P30 = 10,000 IOPS), and keep the
// disks' total within the VM size's limits. Dsv3 sizes table: uncached Premium SSD IOPS and maximum remote storage
// disks are 3,200 and 4 (Standard_D2s_v3), 6,400 and 8 (D4s_v3), 12,800 and 16 (D8s_v3), 25,600 and 32 (D16s_v3);
// cached random read IOPS 4,000 / 8,000 / 16,000 / 32,000. Azure Monitor reports VM Uncached IOPS Consumed Percentage
// and Data Disk IOPS Consumed Percentage; either at 100% means the application is capped by that limit.
//
// Simplifications: every data disk is the same Premium SSD size with host caching None, striped so the database's
// I/O spreads evenly; the OS disk carries none of it; the database's 18,000 IOPS of 8 KiB I/O is this example's
// (at that size no throughput limit of these sizes binds, so throughput is not modelled); a disk the size cannot
// take is refused at attach and adds nothing; performance is steady state: disk bursting (credit-based up to 3,500
// IOPS for P20 and smaller, for up to 30 minutes) and VM-level bursting are described, not simulated; the cached
// limit is shown but not used. Dsv3 is the series Microsoft's performance article uses; it retires on November 15,
// 2029, and the Dsv5 sizes D4s_v5 to D16s_v5 list the same uncached IOPS.

export interface AzdiskSetup { vm: string; size: string; disks: number }

export const AZDISK_TARGET = 18000
export const AZDISK_IO_KIB = 8
export const AZDISK_SIZES: Record<string, { gib: number; iops: number; mbps: number }> = {
  P10: { gib: 128, iops: 500, mbps: 100 },
  P15: { gib: 256, iops: 1100, mbps: 125 },
  P20: { gib: 512, iops: 2300, mbps: 150 },
  P30: { gib: 1024, iops: 5000, mbps: 200 },
  P40: { gib: 2048, iops: 7500, mbps: 250 },
  P50: { gib: 4096, iops: 7500, mbps: 250 },
}
export const AZDISK_VMS: Record<string, { name: string; uncached: number; cached: number; maxDisks: number; mbps: number }> = {
  D2s_v3: { name: 'Standard_D2s_v3', uncached: 3200, cached: 4000, maxDisks: 4, mbps: 48 },
  D4s_v3: { name: 'Standard_D4s_v3', uncached: 6400, cached: 8000, maxDisks: 8, mbps: 96 },
  D8s_v3: { name: 'Standard_D8s_v3', uncached: 12800, cached: 16000, maxDisks: 16, mbps: 192 },
  D16s_v3: { name: 'Standard_D16s_v3', uncached: 25600, cached: 32000, maxDisks: 32, mbps: 384 },
}

export function azdiskParams(params: Params): AzdiskSetup {
  return { vm: String(p(params, 'vm', 'D4s_v3')), size: String(p(params, 'size', 'P30')), disks: Number(p(params, 'disks', 4)) }
}

export function azdiskOutcome(s: AzdiskSetup) {
  const vm = AZDISK_VMS[s.vm] ?? AZDISK_VMS.D4s_v3
  const disk = AZDISK_SIZES[s.size] ?? AZDISK_SIZES.P30
  const attached = Math.min(s.disks, vm.maxDisks)
  const refused = s.disks - attached
  const diskTotal = attached * disk.iops
  const delivered = Math.min(AZDISK_TARGET, diskTotal, vm.uncached)
  const met = delivered === AZDISK_TARGET
  const cappedBy = met ? 'target met' : vm.uncached < diskTotal ? 'VM limit' : diskTotal < vm.uncached ? 'disk limits' : 'both limits'
  return {
    vmName: vm.name, vmLimit: vm.uncached, cachedLimit: vm.cached, maxDisks: vm.maxDisks,
    perDisk: disk.iops, gib: attached * disk.gib,
    attached, refused, diskTotal, delivered, cappedBy,
    perDiskDelivered: attached ? Math.round(delivered / attached) : 0,
    short: AZDISK_TARGET - delivered,
    aboveVm: Math.max(0, diskTotal - vm.uncached), // disk IOPS the VM size can never pass on
    vmPct: Math.round((delivered * 100) / vm.uncached),
    diskPct: diskTotal ? Math.round((delivered * 100) / diskTotal) : 0,
    mbps: Math.round((delivered * AZDISK_IO_KIB * 1024) / 1e6),
  }
}

/** Each cycle: one second of the database's I/O, then the metrics, then a pause. */
export function azdiskCycle(round: number, ctx: SimContext) {
  const s = azdiskParams(ctx.params)
  const o = azdiskOutcome(s)
  const turn = round % 3
  if (turn === 2) return 1.4
  if (turn === 0) {
    ctx.emit({ hops: ['app', 'vm'], color: COLORS.request, tag: `${AZDISK_TARGET} IOPS wanted` })
    ctx.emit({ hops: ['vm', 'disks'], color: COLORS.request, tag: `${o.perDiskDelivered} IOPS x ${o.attached}`, back: true, backColor: COLORS.hit, delay: 0.4 })
    if (o.short) ctx.emit({ hops: ['vm', 'app'], color: COLORS.miss, tag: `${o.short} IOPS held back`, reply: true, delay: 1 })
    ctx.log('vm', `${o.vmName}, ${o.attached} x ${s.size}: min(disks ${o.diskTotal}, VM ${o.vmLimit}) = ${Math.min(o.diskTotal, o.vmLimit)} IOPS; ${o.delivered} delivered (${o.cappedBy})`, o.short ? 'warn' : 'ok')
    if (o.refused) ctx.log('disks', `${o.vmName} takes at most ${o.maxDisks} data disks: ${o.refused} refused at attach`, 'err')
  } else {
    ctx.emit({ hops: ['vm', 'monitor'], color: COLORS.sync, tag: `uncached ${o.vmPct}%, disks ${o.diskPct}%` })
    ctx.log('monitor', `VM Uncached IOPS Consumed Percentage ${o.vmPct}%  Data Disk IOPS Consumed Percentage ${o.diskPct}%`, o.vmPct >= 100 || o.diskPct >= 100 ? 'warn' : 'info')
  }
  return 1.3
}

export function azdiskStats(ctx: SimContext): Stat[] {
  const s = azdiskParams(ctx.params)
  const o = azdiskOutcome(s)
  return [
    { node: 'vm', label: 'Delivered IOPS', value: String(o.delivered), num: o.delivered, tone: o.short ? 'bad' : 'good' },
    { node: 'vm', label: 'Capped by', value: o.cappedBy, tone: o.short ? 'bad' : 'good' },
    { node: 'vm', label: 'VM uncached limit', value: String(o.vmLimit), num: o.vmLimit },
    { node: 'vm', label: 'Disks refused', value: String(o.refused), num: o.refused, tone: o.refused ? 'bad' : 'good' },
    { node: 'disks', label: 'Disk IOPS total', value: String(o.diskTotal), num: o.diskTotal },
    { node: 'disks', label: 'Each disk IOPS', value: String(o.perDisk), num: o.perDisk },
    { node: 'disks', label: 'Disks attached', value: String(o.attached), num: o.attached },
    { node: 'disks', label: 'Disk IOPS above VM cap', value: String(o.aboveVm), num: o.aboveVm, tone: o.aboveVm ? 'bad' : 'good' },
    { node: 'app', label: 'IOPS short', value: String(o.short), num: o.short, tone: o.short ? 'bad' : 'good' },
    { node: 'app', label: 'Workload', value: `${AZDISK_TARGET} IOPS`, num: AZDISK_TARGET },
    { node: 'monitor', label: 'VM uncached consumed', value: `${o.vmPct}%`, num: o.vmPct, tone: o.vmPct >= 100 ? 'bad' : 'good' },
    { node: 'monitor', label: 'Data disk consumed', value: `${o.diskPct}%`, num: o.diskPct, tone: o.diskPct >= 100 ? 'bad' : 'good' },
  ]
}

export function azdiskConfig(ctx: SimContext): ConfigFile[] {
  const s = azdiskParams(ctx.params)
  const o = azdiskOutcome(s)
  return [
    { node: 'disks', path: 'data disks (Premium SSD)', text: `${s.disks} x ${s.size}, host caching None${o.refused ? `\n${o.refused} refused: ${o.vmName} takes ${o.maxDisks}` : ''}\n${o.attached} x ${o.perDisk} IOPS = ${o.diskTotal} IOPS\n${o.gib} GiB striped` },
    { node: 'vm', path: `VM size (${o.vmName})`, text: `uncached Premium SSD IOPS: ${o.vmLimit}\ncached read IOPS: ${o.cachedLimit} (host caching, not used)\nmax data disks: ${o.maxDisks}\ndelivered: min(${AZDISK_TARGET}, ${o.diskTotal}, ${o.vmLimit}) = ${o.delivered}` },
    { node: 'app', path: 'this example', text: `the database wants ${AZDISK_TARGET} IOPS of ${AZDISK_IO_KIB} KiB I/O\ndelivered ${o.delivered} (${o.mbps} MB/s): ${o.short ? `${o.short} short` : 'target met'}` },
  ]
}
