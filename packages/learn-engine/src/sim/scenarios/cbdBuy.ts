import type { Params } from '../../types'
import type { ConfigFile, SimContext, Stat } from '../types'
import { COLORS, p } from '../types'

// ── What customers buy: fixed flavors packed onto hosts by VCPU and MEMORY_MB capacity ──
//
// OpenStack Nova 2025.2 (Flamingo) docs: a flavor sets VCPUs ("Number of virtual CPUs to use") and Memory MB
// ("Amount of RAM to use (in megabytes)"). Each compute node reports VCPU and MEMORY_MB inventory to Placement;
// cpu_allocation_ratio is the "virtual CPU to physical CPU allocation ratio" and allows overcommit; since 27.0.0
// Antelope the initial ratios default to 4.0 for VCPU and 1.0 for MEMORY_MB (16.0 and 1.5 before 19.0.0 Stein).
// reserved_host_memory_mb defaults to 512 and reserved_host_cpus to 0. Placement source (stable/2025.2,
// placement/objects/allocation.py, _check_capacity_exceeded): capacity = (total - reserved) * allocation_ratio, and an
// allocation is refused when used + amount needed would exceed it. The Placement API reference's example:
// allocation_ratio 16.0 and total 8 give 128 vCPUs.
// Wikimedia Cloud VPS (operations/puppet, modules/openstack/templates/flamingo/nova/common/nova.conf.erb):
// cpu_allocation_ratio=3.0, ram_allocation_ratio=1.0, disk_allocation_ratio=1.0. Its flavors (wikitech Help:Cloud VPS
// instances, June 2024): g4.cores1.ram2, cores2.ram4, cores4.ram8, cores8.ram16 (2 GB per vCPU) and cores16.ram16;
// g3.cores8.ram36.disk20 is one of the g3 examples on the admin VM flavors page.
//
// The story: one compute host is filled with copies of one flavor until either VCPU or MEMORY_MB runs out. Whatever
// is left of the other resource is sold to nobody: stranded.
// Simplifications, all this example's: the host has 64 host CPUs (logical CPUs as the hypervisor counts them) and
// the memory chosen; a flavor's "ram4" is taken as 4096 MB; only VCPU and MEMORY_MB are counted (disk, NUMA, PCI
// devices, max_unit and the hypervisor's own per-VM overhead beyond the 512 MB reserve are not); one flavor fills the
// host, where real hosts carry a mix; the scheduler's choice between hosts (weighers, host_subset_size) is described,
// not modelled; "Hosts for 200 VMs" assumes every host is like this one.

export interface CbbuyFlavor { label: string; vcpus: number; ram: number }
export const CBBUY_FLAVORS: Record<string, CbbuyFlavor> = {
  c2r4: { label: 'g4.cores2.ram4.disk20', vcpus: 2, ram: 4096 },
  c16r16: { label: 'g4.cores16.ram16.disk20', vcpus: 16, ram: 16384 },
  c8r36: { label: 'g3.cores8.ram36.disk20', vcpus: 8, ram: 36864 },
}
/** This example's host: 64 host CPUs. */
export const CBBUY_HOST_CPUS = 64
/** Nova's default reserved_host_memory_mb. */
export const CBBUY_RESERVED_MB = 512
/** This example's order, to turn VMs per host into hosts. */
export const CBBUY_ORDER = 200

export interface CbbuySetup { flavor: string; ratio: number; memory: number }

export function cbbuyParams(params: Params): CbbuySetup {
  const f = String(p(params, 'flavor', 'c2r4'))
  return {
    flavor: f in CBBUY_FLAVORS ? f : 'c2r4',
    ratio: Number(p(params, 'ratio', 3)),
    memory: Number(p(params, 'memory', 256)),
  }
}

export function cbbuyOutcome(s: CbbuySetup) {
  const f = CBBUY_FLAVORS[s.flavor] ?? CBBUY_FLAVORS.c2r4
  // Placement: capacity = (total - reserved) * allocation_ratio, per resource class.
  const vcpuCap = CBBUY_HOST_CPUS * s.ratio
  const memCap = s.memory * 1024 - CBBUY_RESERVED_MB
  const byCpu = Math.floor(vcpuCap / f.vcpus)
  const byMem = Math.floor(memCap / f.ram)
  const placed = Math.min(byCpu, byMem)
  const limit: 'VCPU' | 'MEMORY_MB' | 'both' = byCpu < byMem ? 'VCPU' : byMem < byCpu ? 'MEMORY_MB' : 'both'
  const vcpuSold = placed * f.vcpus
  const memSold = placed * f.ram
  const vcpuLeft = vcpuCap - vcpuSold
  const memLeftMb = memCap - memSold
  return {
    ...s,
    flavorInfo: f,
    gibPerVcpu: f.ram / 1024 / f.vcpus,
    vcpuCap,
    memCap,
    byCpu,
    byMem,
    placed,
    limit,
    vcpuSold,
    vcpuLeft,
    memLeftMb,
    memLeftGib: Math.round((memLeftMb / 1024) * 10) / 10,
    perHostCpu: Math.round((vcpuSold / CBBUY_HOST_CPUS) * 100) / 100,
    hostsForOrder: placed > 0 ? Math.ceil(CBBUY_ORDER / placed) : Infinity,
    /** Host memory that would match this flavor at this ratio: host CPUs x ratio x GiB per vCPU, plus the reserve. */
    matchGib: CBBUY_HOST_CPUS * s.ratio * (f.ram / 1024 / f.vcpus),
  }
}

/** One server create per round: Nova asks Placement, which claims VCPU and MEMORY_MB on the host; the last round finds it full. */
export function cbbuyCycle(round: number, ctx: SimContext) {
  const s = cbbuyParams(ctx.params)
  const o = cbbuyOutcome(s)
  const f = o.flavorInfo
  const full = round % 4 === 3
  ctx.emit({ hops: ['customer', 'nova'], color: COLORS.request, tag: `server create, ${f.label}` })
  ctx.emit({ hops: ['nova', 'placement'], color: COLORS.request, tag: `VCPU:${f.vcpus}, MEMORY_MB:${f.ram}`, delay: 0.4 })
  if (!full) {
    ctx.emit({ hops: ['placement', 'cpu'], color: COLORS.hit, tag: `VCPU +${f.vcpus}`, delay: 0.9 })
    ctx.emit({ hops: ['placement', 'mem'], color: COLORS.hit, tag: `MEMORY_MB +${f.ram}`, delay: 0.9 })
    if (round % 4 === 0) ctx.log('placement', `capacity VCPU ${CBBUY_HOST_CPUS} x ${s.ratio} = ${o.vcpuCap}; MEMORY_MB ${s.memory * 1024} - ${CBBUY_RESERVED_MB} = ${o.memCap}`, 'info')
  } else {
    ctx.emit({ hops: ['placement', 'nova'], color: COLORS.miss, tag: 'no allocation candidates', delay: 0.9 })
    ctx.emit({ hops: ['nova', 'customer'], color: COLORS.error, tag: 'No valid host was found', delay: 1.4 })
    ctx.log('nova', `host full at ${o.placed} VMs: ${o.limit === 'both' ? 'VCPU and MEMORY_MB' : o.limit} ran out first`, 'warn')
    if (o.vcpuLeft >= f.vcpus) ctx.log('cpu', `${o.vcpuLeft} vCPUs left unsold: no memory to go with them`, 'warn')
    if (o.memLeftMb >= f.ram) ctx.log('mem', `${o.memLeftGib} GiB left unsold: no vCPUs to go with it`, 'warn')
  }
  return 2.4
}

export function cbbuyStats(ctx: SimContext): Stat[] {
  const s = cbbuyParams(ctx.params)
  const o = cbbuyOutcome(s)
  const f = o.flavorInfo
  return [
    { node: 'nova', label: 'VMs per host', value: String(o.placed), num: o.placed },
    { node: 'nova', label: `Hosts for ${CBBUY_ORDER} VMs`, value: String(o.hostsForOrder), num: o.hostsForOrder },
    { node: 'customer', label: 'Flavor', value: `${f.vcpus} vCPU, ${f.ram} MB` },
    { node: 'customer', label: 'GiB per vCPU', value: String(o.gibPerVcpu), num: o.gibPerVcpu },
    { node: 'placement', label: 'Runs out first', value: o.limit === 'both' ? 'both at once' : o.limit },
    { node: 'placement', label: 'VCPU capacity', value: String(o.vcpuCap), num: o.vcpuCap },
    { node: 'cpu', label: 'vCPUs left unsold', value: String(o.vcpuLeft), num: o.vcpuLeft, tone: o.vcpuLeft >= f.vcpus ? 'bad' : 'good' },
    { node: 'cpu', label: 'vCPUs per host CPU', value: String(o.perHostCpu), num: o.perHostCpu, tone: o.perHostCpu > 4 ? 'bad' : 'neutral' },
    { node: 'mem', label: 'Memory left unsold (GiB)', value: String(o.memLeftGib), num: o.memLeftGib, tone: o.memLeftMb >= f.ram ? 'bad' : 'good' },
    { node: 'mem', label: 'MEMORY_MB for VMs', value: String(o.memCap), num: o.memCap },
  ]
}

export function cbbuyConfig(ctx: SimContext): ConfigFile[] {
  const s = cbbuyParams(ctx.params)
  const o = cbbuyOutcome(s)
  const f = o.flavorInfo
  return [{
    node: 'placement',
    path: 'nova.conf (compute host)',
    text: [
      '[DEFAULT]',
      `cpu_allocation_ratio = ${s.ratio.toFixed(1)}`,
      'ram_allocation_ratio = 1.0',
      `reserved_host_memory_mb = ${CBBUY_RESERVED_MB}`,
      'reserved_host_cpus = 0',
    ].join('\n'),
  }, {
    node: 'nova',
    path: 'this example',
    text: [
      `host: ${CBBUY_HOST_CPUS} host CPUs, ${s.memory} GiB`,
      `flavor ${f.label}: ${f.vcpus} vCPU, ${f.ram} MB`,
      `VCPU fits ${o.byCpu}, MEMORY_MB fits ${o.byMem}: ${o.placed} VMs`,
      `unsold: ${o.vcpuLeft} vCPUs, ${o.memLeftGib} GiB`,
      `matching host memory at this ratio: ${o.matchGib} GiB + reserve`,
    ].join('\n'),
  }]
}
