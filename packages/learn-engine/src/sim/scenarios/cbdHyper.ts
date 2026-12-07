import type { Params } from '../../types'
import type { ConfigFile, SimContext, Stat } from '../types'
import { COLORS, p } from '../types'

// ── Hypervisors: KVM and QEMU on a Proxmox VE host: vCPU threads, steal time and auto-ballooning ──
//
// What the sources say (read 2026-12-07):
// Proxmox VE 9.3.1 admin guide, Virtual Machines (qm), CPU: "for each virtual cpu you add, QEMU will create a new
// thread of execution on the host system"; it is "perfectly safe" for the VMs' cores to add up to more than the
// server's, the host "will balance the QEMU execution threads between your server cores", but a single VM may not
// have more vCPUs than the host has cores. Memory: with fixed memory (minimum = memory) the VM simply gets what is
// set; with a lower minimum, Proxmox VE keeps the minimum available and, while host RAM use is below a target that
// defaults to 80% (node option ballooning-target), adds memory up to the maximum; when the host runs low the guest
// releases memory "swapping running processes if needed and starting the oom killer in last resort", through the
// balloon driver inside the guest. Free memory above the minimums is shared by Shares (default 1000).
// pve-manager source (git.proxmox.com, master): pvestatd runs every 10 s ($updatetime = 10); auto_ballooning computes
// goal = memtotal * target / 100 - memused and calls PVE::AutoBalloon::compute_alg1 with $maxchange = 100 MiB, which
// moves each VM's balloon at most 100 MiB per run, between balloon_min and maxmem, and skips VMs with no minimum set;
// the new size is sent with the QMP command balloon. QEMU QMP reference: balloon "just issues a request to the
// guest". Installer guide: the swap volume defaults to the size of installed memory, minimum 4 GB, maximum 8 GB
// (ext4 or xfs on LVM). Linux kernel docs: MSR_KVM_STEAL_TIME, steal is "the amount of time in which this vCPU did
// not run", idle time not counted; /proc/stat column steal is "involuntary wait"; the OOM killer's badness score is
// roughly the share of allowed memory a process uses, so on a VM host the biggest QEMU process is the likely pick.
//
// This example's host and guests: 16 CPU threads, 64 GiB of RAM, 4 GiB used by the host itself, 8 GiB swap; every
// VM has 4 vCPUs, 8 GiB maximum memory and a working set of 3.5 GiB, the rest page cache.
// Simplifications, all this example's: each guest has touched all the memory it is given (a Linux guest fills spare
// RAM with page cache), so the host holds it; the balloons settle exactly at the 80% target with equal Shares, and the
// guests give pages back as fast as asked; the time to settle counts only the 100 MiB per 10 s step; the host swaps
// until swap is full and then the OOM killer stops whole VMs, one 8 GiB QEMU process at a time, with the swap left
// full; KSM page sharing and the host's own page cache are not modelled. CPU: every vCPU that wants to run gets an
// equal share of the 16 threads, with no hyper-threading or cache effects; steal is the share of the time a vCPU
// wants to run that it waits, and below 16 runnable vCPUs it is taken as 0.

export type CbhyperBalloon = 'fixed' | 'auto4' | 'auto2'
export interface CbhyperSetup { guests: number; busy: number; balloon: CbhyperBalloon }

export const CBHYPER_THREADS = 16
export const CBHYPER_RAM = 64
export const CBHYPER_HOST_OS = 4
export const CBHYPER_SWAP = 8
export const CBHYPER_TARGET = 80
export const CBHYPER_VCPUS = 4
export const CBHYPER_MAX = 8
export const CBHYPER_WORKING = 3.5
/** pve-manager: $maxchange = 100 MiB per VM per pvestatd run, every 10 s. */
export const CBHYPER_STEP_MIB = 100
export const CBHYPER_PERIOD_S = 10
export const CBHYPER_MIN: Record<CbhyperBalloon, number> = { fixed: 8, auto4: 4, auto2: 2 }

const r1 = (x: number) => Math.round(x * 10) / 10

export function cbhyperParams(params: Params): CbhyperSetup {
  const b = String(p(params, 'balloon', 'auto4'))
  return {
    guests: Number(p(params, 'guests', 5)),
    busy: Number(p(params, 'busy', 40)),
    balloon: (b === 'fixed' || b === 'auto2' ? b : 'auto4') as CbhyperBalloon,
  }
}

export function cbhyperOutcome(s: CbhyperSetup) {
  const n = s.guests
  const fixed = s.balloon === 'fixed'
  const min = CBHYPER_MIN[s.balloon]
  const targetGiB = (CBHYPER_RAM * CBHYPER_TARGET) / 100
  // Auto-ballooning shares what is left under the target equally, between each VM's minimum and maximum.
  const exact = fixed ? CBHYPER_MAX : Math.min(CBHYPER_MAX, Math.max(min, (targetGiB - CBHYPER_HOST_OS) / n))
  const perGuest = Math.round(exact * 100) / 100
  const wantedExact = CBHYPER_HOST_OS + n * exact
  const wanted = r1(wantedExact)
  const ramUsed = r1(Math.min(wantedExact, CBHYPER_RAM))
  const overExact = Math.max(0, wantedExact - CBHYPER_RAM)
  const over = r1(overExact)
  const swap = r1(Math.min(overExact, CBHYPER_SWAP))
  const killed = overExact > CBHYPER_SWAP + 1e-9 ? Math.min(n, Math.ceil((overExact - CBHYPER_SWAP) / exact - 1e-9)) : 0
  const running = n - killed
  const guestSwap = r1(Math.max(0, CBHYPER_WORKING - exact))
  const ballooned = r1(n * (CBHYPER_MAX - exact))
  const settle = fixed || exact >= CBHYPER_MAX ? 0 : Math.ceil(((CBHYPER_MAX - exact) * 1024) / CBHYPER_STEP_MIB - 1e-9) * CBHYPER_PERIOD_S
  const vcpus = n * CBHYPER_VCPUS
  const runnable = r1((running * CBHYPER_VCPUS * s.busy) / 100)
  const steal = runnable > CBHYPER_THREADS ? Math.round(100 * (1 - CBHYPER_THREADS / runnable)) : 0
  return {
    ...s,
    fixed,
    min,
    targetGiB,
    perGuest,
    wanted,
    ramUsed,
    ramPct: Math.round((100 * ramUsed) / CBHYPER_RAM),
    over,
    swap,
    killed,
    running,
    guestSwap,
    ballooned,
    settle,
    vcpus,
    ratio: vcpus / CBHYPER_THREADS,
    runnable,
    steal,
    workDone: 100 - steal,
  }
}

const modeName: Record<CbhyperBalloon, string> = { fixed: 'fixed 8 GiB', auto4: 'auto, minimum 4 GiB', auto2: 'auto, minimum 2 GiB' }

/** One pvestatd round: guests run on the CPU threads and touch memory; pvestatd reads host memory and sets balloons. */
export function cbhyperCycle(round: number, ctx: SimContext) {
  const s = cbhyperParams(ctx.params)
  const o = cbhyperOutcome(s)
  ctx.emit({ hops: ['vms', 'cpu'], color: o.steal ? COLORS.miss : COLORS.hit, tag: o.steal ? `${o.steal}% steal` : 'vCPU threads run' })
  ctx.emit({ hops: ['vms', 'ram'], color: COLORS.request, tag: `${o.perGuest} GiB per guest`, delay: 0.3 })
  ctx.emit({ hops: ['pvestatd', 'ram'], color: COLORS.sync, tag: 'read meminfo', back: true, backColor: o.ramPct > CBHYPER_TARGET ? COLORS.miss : COLORS.hit, backTag: `${o.ramPct}% used`, delay: 0.5 })
  if (!o.fixed) ctx.emit({ hops: ['pvestatd', 'vms'], color: COLORS.sync, tag: o.perGuest < CBHYPER_MAX ? 'balloon: shrink 100 MiB' : 'balloon: full size', delay: 1 })
  if (o.swap) ctx.emit({ hops: ['ram', 'swap'], color: o.killed ? COLORS.error : COLORS.miss, tag: o.killed ? 'swap full: OOM kill' : `${o.swap} GiB to swap`, delay: 1.2 })
  if (round % 2 === 0) {
    ctx.log('pvestatd', `${s.guests} VMs, ${modeName[s.balloon]}: host wants ${o.wanted} GiB of ${CBHYPER_RAM}, target ${o.targetGiB}`, o.over ? 'warn' : 'info')
    if (o.killed) ctx.log('swap', `Out of memory: killed ${o.killed} QEMU process${o.killed > 1 ? 'es' : ''}; ${o.running} VMs left`, 'err')
    else if (o.swap) ctx.log('swap', `host swapping ${o.swap} GiB of guest memory`, 'warn')
    if (o.guestSwap) ctx.log('vms', `each guest has ${o.perGuest} GiB for a ${CBHYPER_WORKING} GiB working set: swapping inside`, 'warn')
    if (o.steal) ctx.log('cpu', `${o.runnable} runnable vCPUs on ${CBHYPER_THREADS} threads: each waits ${o.steal}% of the time`, 'warn')
  }
  return 2.4
}

export function cbhyperStats(ctx: SimContext): Stat[] {
  const s = cbhyperParams(ctx.params)
  const o = cbhyperOutcome(s)
  return [
    { node: 'ram', label: 'Host memory used', value: `${o.ramUsed} GiB`, num: o.ramUsed, tone: o.over ? 'bad' : 'neutral' },
    { node: 'ram', label: 'Host RAM use', value: `${o.ramPct}%`, num: o.ramPct, tone: o.ramPct > CBHYPER_TARGET ? 'bad' : 'good' },
    { node: 'vms', label: 'Memory per guest', value: `${o.perGuest} GiB`, num: o.perGuest, tone: o.guestSwap ? 'bad' : 'neutral' },
    { node: 'vms', label: 'VMs running', value: String(o.running), num: o.running, tone: o.killed ? 'bad' : 'good', failure: o.killed ? `OOM killer stopped ${o.killed} VMs` : undefined },
    { node: 'vms', label: 'Guest swap, each', value: `${o.guestSwap} GiB`, num: o.guestSwap, tone: o.guestSwap ? 'bad' : 'good' },
    { node: 'cpu', label: 'Steal time', value: `${o.steal}%`, num: o.steal, tone: o.steal ? 'bad' : 'good' },
    { node: 'cpu', label: 'vCPUs per CPU thread', value: String(o.ratio), num: o.ratio },
    { node: 'pvestatd', label: 'Memory ballooned away', value: `${o.ballooned} GiB`, num: o.ballooned },
    { node: 'pvestatd', label: 'Balloon settle time', value: o.fixed ? 'no ballooning' : `${o.settle} s`, num: o.fixed ? undefined : o.settle },
    { node: 'swap', label: 'Host swap used', value: `${o.swap} GiB`, num: o.swap, tone: o.swap ? 'bad' : 'good' },
    { node: 'swap', label: 'VMs killed by OOM', value: String(o.killed), num: o.killed, tone: o.killed ? 'bad' : 'good' },
  ]
}

export function cbhyperConfig(ctx: SimContext): ConfigFile[] {
  const s = cbhyperParams(ctx.params)
  const o = cbhyperOutcome(s)
  return [{
    node: 'vms',
    path: '/etc/pve/qemu-server/101.conf (each VM)',
    text: [
      `cores: ${CBHYPER_VCPUS}`,
      `memory: ${CBHYPER_MAX * 1024}`,
      o.fixed ? '# no balloon: line, minimum = memory' : `balloon: ${o.min * 1024}`,
      'shares: 1000',
    ].join('\n'),
  }, {
    node: 'pvestatd',
    path: 'this example',
    text: [
      `host: ${CBHYPER_THREADS} CPU threads, ${CBHYPER_RAM} GiB RAM, ${CBHYPER_HOST_OS} GiB for the host, ${CBHYPER_SWAP} GiB swap`,
      `ballooning-target ${CBHYPER_TARGET}: ${o.targetGiB} GiB`,
      `${s.guests} VMs x ${CBHYPER_VCPUS} vCPUs = ${o.vcpus} vCPUs, ${s.busy}% busy`,
      `memory each: ${o.perGuest} GiB (${modeName[s.balloon]})`,
      `host wants ${o.wanted} GiB: ${o.over ? `${o.over} GiB over RAM` : 'fits'}`,
    ].join('\n'),
  }]
}
