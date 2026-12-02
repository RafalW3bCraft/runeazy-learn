import type { Params } from '../../types'
import type { ConfigFile, SimContext, Stat } from '../types'
import { COLORS, p } from '../types'

// ── MicroVMs: where a guest's work crosses the virtualization boundary, and why Lambda keeps a pool ──
//
// A teaching model of one host running Firecracker microVMs on KVM. Guest code runs directly on the CPU until it
// touches a device; a virtio notification is an MMIO access that KVM turns into a VM exit, KVM_RUN returns to the
// Firecracker process in host user space, and that jailed process does the I/O with a few allowed syscalls.
// Separately, new sandboxes come from a pool of pre-booted microVMs that takes 125 ms to refill per microVM.

export type GuestAction = 'compute' | 'disk' | 'net' | 'exploit'
export type Isolation = 'microvm' | 'container'
/** Firecracker paper (NSDI 2020): boots to application code in under 125 ms with its minimal guest kernel. */
export const BOOT_MS = 125
/** The paper's jailer seccomp-bpf profile (2020): 24 syscalls with argument filters and 30 ioctls. */
export const VMM_SYSCALLS = 24
export const VMM_IOCTLS = 30
/** How long the pool experiment runs, in ms. */
export const POOL_WINDOW_MS = 2000

export interface Crossing { from: string; to: string; label: string; tone: 'ok' | 'warn' | 'err' | 'info'; note: string }

/** The path one guest request takes, hop by hop, for an action and an isolation choice. */
export function crossings(action: GuestAction, isolation: Isolation): Crossing[] {
  if (action === 'compute') return [{ from: 'guest', to: 'guest', label: 'runs on the CPU', tone: 'ok', note: 'arithmetic and memory access run natively: no exit, no syscall' }]
  if (isolation === 'container') {
    if (action === 'exploit') return [
      { from: 'guest', to: 'kernel', label: 'crafted syscall', tone: 'err', note: 'container code calls the shared host kernel directly; seccomp lets this syscall through' },
      { from: 'kernel', to: 'others', label: 'kernel bug: all exposed', tone: 'err', note: 'a bug in the shared kernel is reachable by every container on the host' },
    ]
    const what = action === 'disk' ? 'write() on overlay fs' : 'sendto() on veth'
    return [
      { from: 'guest', to: 'kernel', label: what, tone: 'info', note: 'the host kernel does the work for the container: one syscall, no VM exit' },
      { from: 'kernel', to: 'host', label: action === 'disk' ? 'ext4 write' : 'packet out', tone: 'ok', note: 'shared host kernel, shared page cache and network stack' },
    ]
  }
  if (action === 'exploit') return [
    { from: 'guest', to: 'kernel', label: 'malformed virtio MMIO', tone: 'warn', note: 'the guest can only reach KVM through its virtual CPU and devices' },
    { from: 'kernel', to: 'vmm', label: 'KVM_RUN: KVM_EXIT_MMIO', tone: 'warn', note: 'KVM hands the access to the Firecracker process, which treats guest input as untrusted' },
    { from: 'vmm', to: 'host', label: 'execve: not allowed', tone: 'err', note: `suppose a VMM bug lets the guest run code there: seccomp allows only ${VMM_SYSCALLS} syscalls, so execve kills the process` },
  ]
  const device = action === 'disk' ? 'virtio-block' : 'virtio-net'
  return [
    { from: 'guest', to: 'kernel', label: `${device} notify`, tone: 'info', note: 'the guest driver writes the queue notify register: an MMIO access that exits the VM' },
    { from: 'kernel', to: 'vmm', label: 'KVM_RUN: KVM_EXIT_MMIO', tone: 'info', note: 'KVM_RUN returns to Firecracker in host user space with the exit reason' },
    { from: 'vmm', to: 'host', label: action === 'disk' ? 'pwrite on image file' : 'write on tap device', tone: 'ok', note: 'the jailed VMM does the I/O with an allowed syscall, through its rate limiter' },
    { from: 'vmm', to: 'kernel', label: 'inject interrupt', tone: 'ok', note: 'Firecracker signals completion; KVM delivers the virtual interrupt and the guest resumes' },
  ]
}

/** Isolation facts the lesson reports for one choice. */
export function isolationOf(action: GuestAction, isolation: Isolation) {
  const path = crossings(action, isolation)
  return {
    exits: isolation === 'microvm' && action !== 'compute' ? 1 : 0,
    sharedKernels: isolation === 'container' ? 1 : 0,
    // Layers between guest code and the host: container = seccomp-filtered host kernel; microVM = guest kernel,
    // the KVM boundary, and the jailed VMM process.
    layers: isolation === 'container' ? 1 : 3,
    othersExposed: action === 'exploit' ? (isolation === 'container' ? 1 : 0) : 0,
    contained: action === 'exploit' && isolation === 'microvm',
    path,
  }
}

/**
 * Sandboxes are requested evenly at `rate` a second for two seconds. `pool` pre-booted microVMs are ready at the
 * start. A request takes a ready one if there is one, and a replacement starts booting at once, ready BOOT_MS later.
 * If none is ready, the request boots its own microVM and waits BOOT_MS for it; the pool is not touched.
 */
export function poolRun(rate: number, pool: number) {
  const count = Math.round((rate * POOL_WINDOW_MS) / 1000)
  const ready = Array.from({ length: pool }, () => 0)
  const waits: number[] = []
  for (let k = 0; k < count; k++) {
    const t = (k * 1000) / rate
    const i = ready.findIndex((at) => at <= t + 1e-9)
    if (i < 0) { waits.push(BOOT_MS); continue }
    waits.push(0)
    ready[i] = t + BOOT_MS
  }
  const round = (x: number) => Math.round(x * 10) / 10
  return {
    count,
    needed: round((rate * BOOT_MS) / 1000),
    waited: waits.filter((w) => w > 0.0001).length,
    worst: round(Math.max(...waits)),
    mean: round(waits.reduce((a, b) => a + b, 0) / waits.length),
  }
}

export function microvmParams(params: Params) {
  return {
    action: p(params, 'action', 'disk') as GuestAction,
    isolation: p(params, 'isolation', 'microvm') as Isolation,
    rate: Number(p(params, 'rate', 40)),
    pool: Number(p(params, 'pool', 5)),
  }
}

export function microvmCycle(round: number, ctx: SimContext) {
  const { action, isolation, rate, pool } = microvmParams(ctx.params)
  const path = crossings(action, isolation)
  const run = poolRun(rate, pool)
  const tone = { ok: COLORS.hit, info: COLORS.request, warn: COLORS.miss, err: COLORS.error }
  // Every third cycle shows a new sandbox being handed out from the pool; the others show the guest at work.
  if (round % 3 === 2) {
    const waited = run.waited > 0
    ctx.emit({ hops: ['invoke', 'pool', 'guest'], color: waited ? COLORS.miss : COLORS.hit, tag: waited ? `${run.waited} of ${run.count} boot on demand` : 'pre-booted: ready' })
    ctx.log('pool', `${rate}/s new sandboxes, pool ${pool}: needed ${run.needed} by Little's law; ${run.waited} of ${run.count} waited, worst ${run.worst} ms`, waited ? 'warn' : 'ok')
    return 2.4
  }
  let delay = 0
  if (action === 'compute') {
    ctx.emit({ hops: ['invoke', 'pool', 'guest'], color: COLORS.request, tag: 'invoke' })
    ctx.log('guest', 'function computes: no VM exits, no host syscalls', 'ok')
    return 2.4
  }
  for (const hop of path) {
    if (hop.from === hop.to) continue
    const last = hop === path[path.length - 1]
    const dropped = hop.tone === 'err' && isolation === 'microvm'
    ctx.emit({ hops: [hop.from, hop.to], color: tone[hop.tone], tag: hop.label, delay, ...(dropped ? { dropAt: 1, dropTag: 'SIGSYS: VMM killed' } : {}) })
    ctx.log(hop.from === 'guest' ? 'guest' : hop.from, `${hop.label}: ${hop.note}`, hop.tone)
    delay += 1.1
    if (last && action === 'exploit' && isolation === 'microvm') {
      ctx.emit({ hops: ['kernel', 'others'], color: COLORS.hit, tag: 'other microVMs untouched', delay })
      ctx.log('others', 'only this microVM stops; each other tenant has its own guest kernel and its own jailed VMM', 'ok')
    }
  }
  return delay + 1.6
}

export function microvmStats(ctx: SimContext): Stat[] {
  const { action, isolation, rate, pool } = microvmParams(ctx.params)
  const iso = isolationOf(action, isolation)
  const run = poolRun(rate, pool)
  return [
    { node: 'kernel', label: 'VM exits per request', value: String(iso.exits), num: iso.exits },
    { node: 'guest', label: 'Layers to the host', value: String(iso.layers), num: iso.layers },
    { node: 'others', label: 'Kernels shared', value: String(iso.sharedKernels), num: iso.sharedKernels, tone: iso.sharedKernels ? 'bad' : 'good' },
    { node: 'others', label: 'Other tenants exposed', value: iso.othersExposed ? 'all' : 'none', num: iso.othersExposed, tone: iso.othersExposed ? 'bad' : 'good' },
    { node: 'pool', label: 'Pool needed', value: String(run.needed), num: run.needed },
    { node: 'pool', label: 'Requests that waited', value: `${run.waited} of ${run.count}`, num: run.waited, tone: run.waited ? 'bad' : 'good' },
    { node: 'pool', label: 'Mean wait', value: `${run.mean} ms`, num: run.mean },
  ]
}

export function microvmConfig(ctx: SimContext): ConfigFile[] {
  const { action, isolation, rate, pool } = microvmParams(ctx.params)
  const run = poolRun(rate, pool)
  return [
    { node: 'vmm', path: 'jailer (Firecracker paper, 2020)', text: `chroot: firecracker binary, /dev/net/tun, cgroup files, the VM's image\nnamespaces: pid, network\nprivileges: dropped\nseccomp-bpf: ${VMM_SYSCALLS} syscalls (argument-filtered), ${VMM_IOCTLS} ioctls\none Firecracker process per microVM` },
    { node: 'kernel', path: `path of one ${action} request (${isolation})`, text: crossings(action, isolation).map((c) => `${c.from.padEnd(7)} -> ${c.to.padEnd(7)} ${c.label}`).join('\n') },
    { node: 'pool', path: "pool sizing (Little's law)", text: `requests: ${rate} a second for ${POOL_WINDOW_MS / 1000} s (${run.count})\nboot: ${BOOT_MS} ms\npool needed = rate x boot = ${rate} x 0.125 = ${run.needed}\npool: ${pool}  waited: ${run.waited}  worst wait: ${run.worst} ms` },
  ]
}
