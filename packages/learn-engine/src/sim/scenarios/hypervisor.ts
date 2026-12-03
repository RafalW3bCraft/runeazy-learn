import type { Params } from '../../types'
import type { ConfigFile, SimContext, Stat } from '../types'
import { COLORS, p } from '../types'

// ── Hypervisors: sharing one host's CPU threads and memory among virtual machines ──
//
// The host is the size of an AWS c5.metal: 96 vCPUs (48 cores, 2 threads each) and 192 GiB. Each VM is a
// c5.4xlarge: 16 vCPUs and 32 GiB, so six fill the host exactly. With pinned resources (EC2's fixed-performance
// instances on Nitro) every vCPU has its own hardware thread and every GiB is dedicated, and a seventh VM is turned
// away. With overcommit (EC2's burstable instances, Compute Engine's sole-tenant CPU overcommit, Firecracker's soft
// allocation) more vCPUs and memory are promised than exist. vCPUs that want to run when every thread is busy wait:
// KVM reports that waiting to the guest as steal time. This model shares the threads fairly, so steal = 1 - threads
// / runnable vCPUs. Memory the guests actually touch beyond the host's must be reclaimed or swapped; the model only
// counts the shortfall. Hypervisor overhead is ignored (Nitro moves most of it onto separate cards).

export const HOST_VCPUS = 96
export const HOST_GIB = 192
export const VM_VCPUS = 16
export const VM_GIB = 32
export type HvMode = 'pinned' | 'overcommit'
export interface HvSetup { mode: HvMode; vms: number; busy: number; touch: number }

export function hvParams(params: Params): HvSetup {
  return {
    mode: p(params, 'mode', 'pinned') as HvMode,
    vms: Number(p(params, 'vms', 6)),
    busy: Number(p(params, 'busy', 20)),
    touch: Number(p(params, 'touch', 50)),
  }
}

const r1 = (x: number) => Math.round(x * 10) / 10

export function hvOutcome(s: HvSetup) {
  const fitPinned = Math.min(Math.floor(HOST_VCPUS / VM_VCPUS), Math.floor(HOST_GIB / VM_GIB))
  const running = s.mode === 'pinned' ? Math.min(s.vms, fitPinned) : s.vms
  const turnedAway = s.vms - running
  const vcpus = running * VM_VCPUS
  const ratio = vcpus / HOST_VCPUS
  const demand = vcpus * (s.busy / 100)
  const steal = demand > HOST_VCPUS ? 1 - HOST_VCPUS / demand : 0
  const committed = running * VM_GIB
  const used = committed * (s.touch / 100)
  const short = Math.max(0, used - HOST_GIB)
  return {
    fitPinned, running, turnedAway, vcpus,
    ratio: r1(ratio),
    demand: r1(demand),
    cpuBusyPct: Math.round(Math.min(1, demand / HOST_VCPUS) * 100),
    stealPct: Math.round(steal * 100),
    committed, used: r1(used), short: r1(short),
    memRatio: r1(committed / HOST_GIB),
  }
}

/** Guests ask for CPU and memory; the hypervisor gives each its share of the host. */
export function hvCycle(_round: number, ctx: SimContext) {
  const s = hvParams(ctx.params)
  const o = hvOutcome(s)
  ctx.emit({ hops: ['vms', 'hypervisor', 'cpus'], color: COLORS.request, tag: `${o.demand} vCPUs runnable` })
  ctx.emit({ hops: ['vms', 'hypervisor', 'memory'], color: COLORS.sync, tag: `${o.used} GiB touched`, delay: 0.4 })
  if (o.turnedAway > 0) {
    ctx.emit({ hops: ['control', 'hypervisor'], color: COLORS.error, tag: `${o.turnedAway} more VMs`, dropAt: 1, dropTag: 'no free threads' })
    ctx.log('hypervisor', `pinned: ${o.fitPinned} VMs fill ${HOST_VCPUS} threads and ${HOST_GIB} GiB; ${o.turnedAway} turned away`, 'warn')
  }
  if (o.stealPct > 0) ctx.log('cpus', `${o.demand} vCPUs want to run on ${HOST_VCPUS} threads: each waits ${o.stealPct}% of the time (steal)`, 'warn')
  else ctx.log('cpus', `${o.demand} of ${HOST_VCPUS} threads busy: no vCPU waits`, 'ok')
  if (o.short > 0) ctx.log('memory', `guests touch ${o.used} GiB of ${HOST_GIB}: ${o.short} GiB must be reclaimed or swapped`, 'err')
  return 2.4
}

export function hvStats(ctx: SimContext): Stat[] {
  const s = hvParams(ctx.params)
  const o = hvOutcome(s)
  return [
    { node: 'vms', label: 'VMs running', value: String(o.running), num: o.running },
    { node: 'control', label: 'Turned away', value: String(o.turnedAway), num: o.turnedAway, tone: o.turnedAway > 0 ? 'bad' : 'good' },
    { node: 'hypervisor', label: 'vCPUs per thread', value: `${o.ratio}`, num: o.ratio },
    { node: 'cpus', label: 'Runnable vCPUs', value: `${o.demand}`, num: o.demand },
    { node: 'cpus', label: 'Steal time', value: `${o.stealPct}%`, num: o.stealPct, tone: o.stealPct > 0 ? 'bad' : 'good', ...(o.stealPct > 0 ? { failure: `vCPUs wait ${o.stealPct}% of the time for a thread` } : {}) },
    { node: 'memory', label: 'Memory promised', value: `${o.committed} GiB`, num: o.committed },
    { node: 'memory', label: 'Memory touched', value: `${o.used} GiB`, num: o.used },
    { node: 'memory', label: 'Memory short', value: `${o.short} GiB`, num: o.short, tone: o.short > 0 ? 'bad' : 'good' },
  ]
}

export function hvConfig(ctx: SimContext): ConfigFile[] {
  const s = hvParams(ctx.params)
  const o = hvOutcome(s)
  return [
    { node: 'hypervisor', path: 'host', text: `host: ${HOST_VCPUS} vCPUs (48 cores x 2 threads), ${HOST_GIB} GiB\neach VM: ${VM_VCPUS} vCPUs, ${VM_GIB} GiB\nmode: ${s.mode === 'pinned' ? `pinned, at most ${o.fitPinned} VMs` : 'overcommit, every VM admitted'}` },
    { node: 'cpus', path: 'cpu', text: `${o.running} VMs x ${VM_VCPUS} = ${o.vcpus} vCPUs on ${HOST_VCPUS} threads (${o.ratio} per thread)\n${s.busy}% busy: ${o.demand} vCPUs want to run\nsteal = 1 - ${HOST_VCPUS} / ${o.demand} = ${o.stealPct}%` },
    { node: 'memory', path: 'memory', text: `promised: ${o.running} x ${VM_GIB} = ${o.committed} GiB (${o.memRatio}x the host)\ntouched: ${s.touch}% = ${o.used} GiB\nshort: ${o.short} GiB` },
  ]
}
