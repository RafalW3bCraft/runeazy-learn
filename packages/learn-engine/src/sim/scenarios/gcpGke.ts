import type { Params } from '../../types'
import type { ConfigFile, SimContext, Stat } from '../types'
import { COLORS, p } from '../types'

// ── GKE Standard or Autopilot: what is billed ──
//
// Google Kubernetes Engine pricing: in Standard mode you are billed for the nodes' Compute Engine instances until the
// nodes are deleted. In Autopilot mode general-purpose Pods use Pod-based billing: you are charged per second for the
// CPU, memory and ephemeral storage that running Pods request; the node size or quantity does not matter, and system
// DaemonSet Pods, operating system overhead, unallocated space and unscheduled Pods are not charged. Iowa
// (us-central1) list prices read on 2026-12-05: Autopilot $0.0445 per vCPU hour and $0.0049225 per GiB hour; an
// e2-standard-4 (4 vCPUs, 16 GiB) $0.13402284 per hour.
// Resource requests in Autopilot: a container with no requests gets the defaults, 0.5 vCPU and 2 GiB; requests below
// the minimum are raised to it, 50m CPU and 52 MiB on clusters that support bursting (250m and 512 MiB, in 0.25 vCPU
// steps, on clusters that do not); the CPU to memory ratio must be between 1:1 and 1:6.5 (vCPU:GiB) and Autopilot
// raises the smaller resource (the docs' example: 4 vCPU with 1 GiB becomes 4 GiB).
// About GKE node sizing: GKE reserves 6% of the first core, 1% of the next, 0.5% of the next two and 0.25% of
// the rest, so a 4-vCPU node has 3920m allocatable; memory reserved in earlier versions is 25% of the first 4 GiB,
// 20% of the next 4, 10% of the next 8, plus 100 MiB for eviction. Standard allows 110 Pods a node by default.
//
// Simplifications, this example's: a Standard pool fixed at 3 e2-standard-4 nodes with no cluster autoscaler; one
// Deployment of single-container Pods; system Pods, boot disks, ephemeral storage and the $0.10 an hour cluster
// management fee (the same in both modes) are left out; Autopilot always has room. Only the 1:1 side of the ratio
// is modelled: the three Pod sizes here stay inside 1:6.5, and the docs' own 30m with 0.5 GiB example shows only the
// CPU minimum applied. Newer GKE versions reserve less memory (15 MiB x max Pods + 500 MiB if lower).

export interface GkeSetup { autopilot: boolean; pod: string; replicas: number }

export const GKE_NODES = 3
export const GKE_NODE = { type: 'e2-standard-4', vcpus: 4, memory: 16384, price: 0.13402284 }
export const GKE_MAX_PODS = 110
export const GKE_CPU_PRICE = 0.0445
export const GKE_MEM_PRICE = 0.0049225
/** Requests in the manifest: CPU in millicores, memory in MiB. Zero means the manifest sets none. */
export const GKE_PODS: Record<string, { cpu: number; mem: number }> = {
  small: { cpu: 250, mem: 512 },
  tiny: { cpu: 20, mem: 32 },
  none: { cpu: 0, mem: 0 },
}

export function gkeParams(params: Params): GkeSetup {
  return { autopilot: Boolean(p(params, 'autopilot', false)), pod: String(p(params, 'pod', 'small')), replicas: Number(p(params, 'replicas', 20)) }
}

/** What Autopilot makes of a single-container Pod's requests on a cluster that supports bursting. */
export function gkeAutopilotRequest(cpu: number, mem: number) {
  if (!cpu && !mem) return { cpu: 500, mem: 2048 }
  const raisedCpu = Math.max(cpu, 50)
  const raisedMem = Math.max(mem, 52, Math.ceil((raisedCpu * 1024) / 1000))
  return { cpu: raisedCpu, mem: raisedMem }
}

/** CPU millicores GKE reserves on a Standard node with this many vCPUs. */
export function gkeReservedCpu(vcpus: number) {
  const total = vcpus * 1000
  const ranges = [0, 1000, 2000, 4000, total]
  const rate = [600, 100, 50, 25]
  let reserved = 0
  rate.forEach((r, i) => {
    if (total > ranges[i]) reserved += Math.floor(((Math.min(total, ranges[i + 1]) - ranges[i]) * r) / 10000)
  })
  return reserved
}

/** Memory in MiB GKE reserves on a Standard node (earlier-version formula), eviction threshold included. */
export function gkeReservedMemory(mib: number) {
  const bands: [number, number, number][] = [[0, 4096, 0.25], [4096, 8192, 0.2], [8192, 16384, 0.1], [16384, 131072, 0.06], [131072, Infinity, 0.02]]
  const reserved = bands.reduce((sum, [lo, hi, r]) => (mib > lo ? sum + (Math.min(mib, hi) - lo) * r : sum), 0)
  return Math.ceil(reserved) + 100
}

const fmtMem = (mib: number) => (mib % 1024 === 0 ? `${mib / 1024} GiB` : `${mib} MiB`)
const fmtCpu = (m: number) => (m % 1000 === 0 ? `${m / 1000} vCPU` : `${m}m`)
const round3 = (n: number) => Math.round(n * 1000) / 1000
const round2 = (n: number) => Math.round(n * 100) / 100

function standard(pod: { cpu: number; mem: number }, replicas: number) {
  const cpu = GKE_NODE.vcpus * 1000 - gkeReservedCpu(GKE_NODE.vcpus)
  const mem = GKE_NODE.memory - gkeReservedMemory(GKE_NODE.memory)
  const perNode = Math.min(GKE_MAX_PODS, pod.cpu ? Math.floor(cpu / pod.cpu) : GKE_MAX_PODS, pod.mem ? Math.floor(mem / pod.mem) : GKE_MAX_PODS)
  const running = Math.min(replicas, perNode * GKE_NODES)
  return { allocatable: cpu, perNode, holds: perNode * GKE_NODES, running, pending: replicas - running, billedCpu: GKE_NODES * GKE_NODE.vcpus, billedMem: (GKE_NODES * GKE_NODE.memory) / 1024, cost: round3(GKE_NODES * GKE_NODE.price) }
}

function autopilot(pod: { cpu: number; mem: number }, replicas: number) {
  const billed = gkeAutopilotRequest(pod.cpu, pod.mem)
  const billedCpu = (replicas * billed.cpu) / 1000
  const billedMem = (replicas * billed.mem) / 1024
  return { billed, running: replicas, pending: 0, billedCpu, billedMem, cost: round3(billedCpu * GKE_CPU_PRICE + billedMem * GKE_MEM_PRICE) }
}

export function gkeOutcome(s: GkeSetup) {
  const pod = GKE_PODS[s.pod] ?? GKE_PODS.small
  const std = standard(pod, s.replicas)
  const ap = autopilot(pod, s.replicas)
  const mode = s.autopilot ? ap : std
  const requestedCpu = round2((mode.running * pod.cpu) / 1000)
  const billedCpu = round2(mode.billedCpu)
  return {
    perNode: std.perNode, holds: std.holds, allocatable: std.allocatable,
    billedPerPod: `${fmtCpu(ap.billed.cpu)}, ${fmtMem(ap.billed.mem)}`,
    podCpu: ap.billed.cpu, podMem: ap.billed.mem,
    raised: ap.billed.cpu !== pod.cpu || ap.billed.mem !== pod.mem,
    unset: !pod.cpu && !pod.mem,
    running: mode.running, pending: mode.pending,
    requestedCpu, billedCpu, billedMem: round2(mode.billedMem),
    unrequested: billedCpu ? Math.round(((billedCpu - requestedCpu) * 100) / billedCpu) : 0,
    cost: mode.cost,
    other: s.autopilot ? std.cost : ap.cost,
    otherPending: s.autopilot ? std.pending : 0,
    standardCost: std.cost, autopilotCost: ap.cost,
  }
}

const usd = (n: number) => `$${n.toFixed(3)}`
const manifest = (pod: { cpu: number; mem: number }) => (pod.cpu ? `requests: {cpu: ${pod.cpu}m, memory: ${pod.mem}Mi}` : '# no resource requests set')

/** Each cycle: the Deployment is scheduled, then the hour is billed, then a pause. */
export function gkeCycle(round: number, ctx: SimContext) {
  const s = gkeParams(ctx.params)
  const o = gkeOutcome(s)
  const turn = round % 3
  if (turn === 2) return 1.4
  if (turn === 0) {
    ctx.emit({ hops: ['team', 'control'], color: COLORS.request, tag: `replicas: ${s.replicas}` })
    ctx.emit({ hops: ['control', 'pods'], color: s.autopilot && o.raised ? COLORS.miss : COLORS.request, tag: s.autopilot && o.raised ? (o.unset ? 'defaults added' : `raised to ${fmtCpu(o.podCpu)}`) : `${o.running} scheduled`, back: true, backColor: COLORS.hit, delay: 0.5 })
    if (o.pending) ctx.emit({ hops: ['control', 'team'], color: COLORS.error, tag: `${o.pending} Pending`, reply: true, delay: 1 })
    ctx.log('control', s.autopilot
      ? `Autopilot: ${o.running} Pods scheduled, each billed as ${o.billedPerPod}${o.unset ? ' (defaults, none were set)' : o.raised ? ' (requests raised)' : ''}`
      : `Standard: ${o.running} of ${s.replicas} Pods scheduled, ${o.perNode} fit a node${o.pending ? `; ${o.pending} Pending: Insufficient cpu` : ''}`, o.pending ? 'warn' : 'ok')
  } else {
    ctx.emit({ hops: ['pods', 'nodes'], color: COLORS.sync, tag: s.autopilot ? 'nodes sized by Google' : `${o.requestedCpu} of ${o.billedCpu} vCPU` })
    if (s.autopilot) ctx.emit({ hops: ['pods', 'billing'], color: COLORS.sync, tag: `${o.billedCpu} vCPU billed`, delay: 0.5 })
    else ctx.emit({ hops: ['nodes', 'billing'], color: COLORS.sync, tag: `${GKE_NODES} x ${GKE_NODE.type}`, delay: 0.5 })
    ctx.log('billing', s.autopilot
      ? `Pod-based billing: ${o.billedCpu} vCPU and ${o.billedMem} GiB of Pod requests: ${usd(o.cost)} an hour`
      : `node-based billing: ${GKE_NODES} x ${GKE_NODE.type} = ${usd(o.cost)} an hour, with ${o.unrequested}% of the vCPUs not requested`, 'info')
  }
  return 1.3
}

export function gkeStats(ctx: SimContext): Stat[] {
  const s = gkeParams(ctx.params)
  const o = gkeOutcome(s)
  return [
    { node: 'billing', label: 'vCPU billed', value: String(o.billedCpu), num: o.billedCpu },
    { node: 'billing', label: 'Cost per hour', value: usd(o.cost), num: o.cost },
    { node: 'billing', label: 'Billed but not requested', value: `${o.unrequested}%`, num: o.unrequested },
    { node: 'billing', label: 'Other mode would cost', value: `${usd(o.other)}${o.otherPending ? ` (${o.otherPending} Pending)` : ''}` },
    { node: 'pods', label: 'vCPU requested', value: String(o.requestedCpu), num: o.requestedCpu },
    { node: 'pods', label: 'Billed per Pod', value: s.autopilot ? o.billedPerPod : 'nothing: nodes are billed' },
    { node: 'control', label: 'Pods pending', value: String(o.pending), num: o.pending, tone: o.pending ? 'bad' : 'good' },
    { node: 'nodes', label: 'Pool holds', value: s.autopilot ? 'sized by Google' : `${o.holds} Pods`, num: s.autopilot ? undefined : o.holds },
    { node: 'team', label: 'Replicas', value: String(s.replicas), num: s.replicas },
  ]
}

export function gkeConfig(ctx: SimContext): ConfigFile[] {
  const s = gkeParams(ctx.params)
  const o = gkeOutcome(s)
  const pod = GKE_PODS[s.pod] ?? GKE_PODS.small
  return [
    { node: 'pods', path: 'deployment.yaml', text: `replicas: ${s.replicas}\nresources:\n  ${manifest(pod)}\n${s.autopilot ? `# Autopilot bills each Pod as ${o.billedPerPod}` : '# Standard: requests are used as written'}` },
    { node: 'nodes', path: 'node pool', text: s.autopilot ? 'Autopilot: Google creates, sizes and scales the nodes.\nNode size and quantity do not change the bill.' : `${GKE_NODES} x ${GKE_NODE.type}: ${GKE_NODE.vcpus} vCPUs, 16 GiB each\nallocatable CPU ${o.allocatable}m a node, at most ${GKE_MAX_PODS} Pods\n${o.perNode} of these Pods fit a node, ${o.holds} in the pool` },
    { node: 'billing', path: 'this example, Iowa list prices', text: `Standard: ${GKE_NODES} x $${GKE_NODE.price} = ${usd(o.standardCost)} an hour\nAutopilot: vCPU x $${GKE_CPU_PRICE} + GiB x $${GKE_MEM_PRICE}\n  = ${usd(o.autopilotCost)} an hour for ${s.replicas} Pods\nmode: ${s.autopilot ? 'Autopilot' : 'Standard'}` },
  ]
}
