import type { Params } from '../../types'
import type { ConfigFile, SimContext, Stat } from '../types'
import { COLORS, p } from '../types'

// ── Pods per node on EKS: IP addresses versus CPU ──
//
// Amazon EKS User Guide: with the Amazon VPC CNI every Pod gets its own VPC IP address, so an instance type's network
// interfaces bound how many Pods it can run. By default maxPods = ENIs x (IPs per ENI - 1) + 2 (the + 2 is the VPC
// CNI and kube-proxy, which use the node's address). With prefix delegation the CNI assigns /28 prefixes, 16
// addresses each, to the same slots; managed node groups then calculate maxPods themselves and cap it at 110 for
// instances with fewer than 30 vCPUs. EC2 Instance Types Guide: t3.medium 3 interfaces x 6 addresses, m5.large
// 3 x 10, m5.xlarge 4 x 15. The EKS AMI (nodeadm) reserves CPU for the system, 6% of the first core, 1% of the
// second, 0.5% of cores 3-4 and 0.25% above, and memory of 11 MiB x maxPods + 255 MiB, plus a 100 MiB eviction
// threshold. Here a managed node group of 4 nodes runs one Deployment whose Pods each request 50m CPU and 64 MiB:
// this example's sizes. DaemonSet and system Pod requests are not counted.

export interface EksSetup { type: string; prefix: boolean; replicas: number }

export const EKS_NODES = 4
export const EKS_POD_CPU = 50
export const EKS_POD_MEM = 64
export const EKS_TYPES: Record<string, { enis: number; ips: number; vcpus: number; mem: number }> = {
  't3.medium': { enis: 3, ips: 6, vcpus: 2, mem: 4096 },
  'm5.large': { enis: 3, ips: 10, vcpus: 2, mem: 8192 },
  'm5.xlarge': { enis: 4, ips: 15, vcpus: 4, mem: 16384 },
}

export function eksParams(params: Params): EksSetup {
  return { type: String(p(params, 'type', 'm5.large')), prefix: Boolean(p(params, 'prefix', false)), replicas: Number(p(params, 'replicas', 150)) }
}

/** CPU millicores the EKS AMI reserves for the system on a node with this many vCPUs. */
export function eksReservedCpu(vcpus: number) {
  const total = vcpus * 1000
  const ranges = [0, 1000, 2000, 4000, total]
  const pct = [600, 100, 50, 25]
  let reserved = 0
  pct.forEach((rate, i) => {
    if (total > ranges[i]) reserved += Math.floor(((Math.min(total, ranges[i + 1]) - ranges[i]) * rate) / 10000)
  })
  return reserved
}

export function eksOutcome(s: EksSetup) {
  const t = EKS_TYPES[s.type] ?? EKS_TYPES['m5.large']
  const ipPods = t.enis * (t.ips - 1) + 2
  const prefixPods = t.enis * (t.ips - 1) * 16 + 2
  const cap = t.vcpus < 30 ? 110 : 250
  const maxPods = s.prefix ? Math.min(cap, prefixPods) : Math.min(cap, ipPods)
  const cpu = t.vcpus * 1000 - eksReservedCpu(t.vcpus)
  const mem = t.mem - (11 * maxPods + 255) - 100
  const byCpu = Math.floor(cpu / EKS_POD_CPU)
  const byMem = Math.floor(mem / EKS_POD_MEM)
  const perNode = Math.min(maxPods, byCpu, byMem)
  const limit = perNode === maxPods ? 'IP addresses' : perNode === byCpu ? 'CPU requests' : 'memory requests'
  const running = Math.min(s.replicas, perNode * EKS_NODES)
  return {
    ipPods, prefixPods, maxPods, cpu, byCpu, byMem, perNode, limit, running,
    pending: s.replicas - running,
    cpuUsed: Math.round((running * EKS_POD_CPU * 100) / (cpu * EKS_NODES)),
  }
}

/** Each cycle: the scheduler places a wave of the Deployment's Pods, then a pause. */
export function eksCycle(round: number, ctx: SimContext) {
  const s = eksParams(ctx.params)
  const o = eksOutcome(s)
  const turn = round % 3
  if (turn === 2) return 1.4
  if (turn === 0) {
    ctx.emit({ hops: ['kubectl', 'control'], color: COLORS.request, tag: `replicas: ${s.replicas}` })
    ctx.emit({ hops: ['control', 'nodes'], color: COLORS.request, tag: `${o.running} placed`, back: true, backColor: COLORS.hit, delay: 0.5 })
    if (o.pending) ctx.emit({ hops: ['control', 'kubectl'], color: COLORS.error, tag: `${o.pending} Pending`, reply: true, delay: 1 })
    ctx.log('control', `${o.running} of ${s.replicas} Pods scheduled${o.pending ? `; ${o.pending} Pending: limited by ${o.limit}` : ''}`, o.pending ? 'warn' : 'ok')
  } else {
    ctx.emit({ hops: ['nodes', 'cni'], color: COLORS.sync, tag: s.prefix ? '/28 prefixes' : 'secondary IPs' })
    ctx.emit({ hops: ['cni', 'subnet'], color: COLORS.sync, tag: `${o.running} Pod IPs`, delay: 0.5 })
    ctx.log('cni', `${s.type}: max ${o.maxPods} Pods a node (${s.prefix ? 'prefix delegation, capped at 110' : `${EKS_TYPES[s.type]?.enis ?? 3} ENIs x (IPs - 1) + 2`}); CPU allows ${o.byCpu}`, 'info')
  }
  return 1.3
}

export function eksStats(ctx: SimContext): Stat[] {
  const s = eksParams(ctx.params)
  const o = eksOutcome(s)
  return [
    { node: 'control', label: 'Pods pending', value: String(o.pending), num: o.pending, tone: o.pending ? 'bad' : 'good' },
    { node: 'cni', label: 'Max pods per node', value: String(o.maxPods), num: o.maxPods },
    { node: 'nodes', label: 'CPU requested', value: `${o.cpuUsed}%`, num: o.cpuUsed },
    { node: 'nodes', label: 'Limited by', value: o.limit },
    { node: 'subnet', label: 'Pod IPs in use', value: String(o.running), num: o.running },
    { node: 'kubectl', label: 'Replicas', value: String(s.replicas), num: s.replicas },
  ]
}

export function eksConfig(ctx: SimContext): ConfigFile[] {
  const s = eksParams(ctx.params)
  const o = eksOutcome(s)
  const t = EKS_TYPES[s.type] ?? EKS_TYPES['m5.large']
  return [
    { node: 'cni', path: 'max Pods per node', text: `${s.type}: ${t.enis} ENIs x ${t.ips} IPv4 addresses\nsecondary IPs: ${t.enis} x (${t.ips} - 1) + 2 = ${o.ipPods}\nprefix delegation: min(110, ${o.prefixPods}) = ${Math.min(110, o.prefixPods)}\nENABLE_PREFIX_DELEGATION=${s.prefix}` },
    { node: 'nodes', path: 'this example', text: `${EKS_NODES} nodes, Pods request ${EKS_POD_CPU}m CPU, ${EKS_POD_MEM}Mi\nallocatable CPU ${o.cpu}m a node -> ${o.byCpu} Pods\nper node: min(${o.maxPods}, ${o.byCpu}) = ${o.perNode}` },
  ]
}
