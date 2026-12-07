import type { Params } from '../../types'
import type { ConfigFile, SimContext, Stat } from '../types'
import { COLORS, p } from '../types'

// ── Cluster API MachineHealthCheck: replace a broken Machine, but stop when too many are unhealthy at once ──
//
// The Cluster API Book, "Configure a MachineHealthCheck" (cluster-api.sigs.k8s.io, API cluster.x-k8s.io/v1beta2):
// a MachineHealthCheck, defined on the management cluster, lists node conditions with a timeout each; a Machine whose
// Node matches one for the duration of its timeout is remediated, by default by its owner (a MachineSet or a
// KubeadmControlPlane) deleting it and creating a new one. A Machine whose Node is deleted is remediated at once; one
// whose Node does not join within nodeStartupTimeoutSeconds (default 600) too. Short-circuiting:
// remediation.triggerIf.unhealthyLessThanOrEqualTo (a number or a percentage of the Machines checked, default 100%,
// "the short circuiting mechanism is disabled by default") stops all remediation when more Machines are unhealthy than
// it allows; a percentage that is not a whole number is rounded down (40% of 25 Machines = 10, 40% of 6 = 2).
// unhealthyInRange "[3-5]" takes precedence. Source, kubernetes-sigs/cluster-api release-1.14,
// core/reconcilers/machinehealthcheck/machinehealthcheck_controller.go: isAllowedRemediation compares
// expectedMachines - currentHealthy with intstr.GetScaledValueFromIntOrPercent(value, expectedMachines, false); when it
// is exceeded, status.remediationsAllowed = 0, condition RemediationAllowed False with reason TooManyUnhealthy, event
// RemediationRestricted, and no Machine is marked for remediation; otherwise remediationsAllowed = limit - unhealthy.
// Kubernetes kube-controller-manager reference: --node-monitor-grace-period default 50s, after which a Node that
// stopped posting status is marked unhealthy (Ready Unknown).
// Giant Swarm's cluster chart (giantswarm/cluster, helm/cluster/templates/clusterapi/_helpers_machinehealthcheck.tpl):
// one MachineHealthCheck per node pool, unhealthyLessThanOrEqualTo 20% for workers and 40% for control planes,
// Ready Unknown and Ready False for 10m0s, nodeStartupTimeout 8m0s.
//
// The story: one node pool of worker Machines in a customer's workload cluster, checked by one MachineHealthCheck
// with Giant Swarm's timeouts. The fault is one VM's kubelet stopping, a hypervisor host failing with 3 of the VMs, or
// the workload cluster's API server becoming unreachable to every kubelet (its load balancer fails): every Node goes
// Ready Unknown while its pods keep running.
// Simplifications, all this example's: every affected Node turns Unknown exactly 50 s after the fault and is flagged
// exactly 10 min later, together; boot time of a replacement is not counted and a replacement joins as soon as the
// fault allows it; in the API server outage the replacements cannot join until the API server is back, and the
// further rounds of remediation that nodeStartupTimeout would then cause are described, not counted; replacements that
// are booting also count as not healthy in the real controller, which this example does not show; maxInFlight on the
// MachineDeployment and the KubeadmControlPlane rules are described, not modelled.

export type CapiFault = 'one' | 'host' | 'api'
export interface CapiSetup { fault: CapiFault; max: number; machines: number }

/** kube-controller-manager --node-monitor-grace-period default, seconds. */
export const CAPI_GRACE_S = 50
/** Giant Swarm's cluster chart: Ready Unknown / False timeout, 10m0s. */
export const CAPI_TIMEOUT_S = 600
/** This example's: VMs on the host that fails. */
export const CAPI_HOST_VMS = 3

export function k8scapiParams(params: Params): CapiSetup {
  const f = String(p(params, 'fault', 'one'))
  return {
    fault: (f === 'host' || f === 'api' ? f : 'one') as CapiFault,
    max: Number(p(params, 'max', 100)),
    machines: Number(p(params, 'machines', 10)),
  }
}

export function k8scapiOutcome(s: CapiSetup) {
  const unhealthy = s.fault === 'one' ? 1 : s.fault === 'host' ? Math.min(CAPI_HOST_VMS, s.machines) : s.machines
  /** unhealthyLessThanOrEqualTo as a percentage of the Machines checked, rounded down. */
  const limit = Math.floor((s.max * s.machines) / 100)
  const allowed = unhealthy <= limit
  const remediationsAllowed = allowed ? limit - unhealthy : 0
  const replaced = allowed ? unhealthy : 0
  /** In the API server outage the Machines were running pods; elsewhere they were already dead. */
  const runningDeleted = s.fault === 'api' ? replaced : 0
  const readyDuring = s.machines - unhealthy
  const servingAfter = s.fault === 'api' ? s.machines : allowed ? s.machines : s.machines - unhealthy
  return {
    ...s,
    unhealthy,
    limit,
    allowed,
    remediationsAllowed,
    replaced,
    runningDeleted,
    readyDuring,
    servingAfter,
    unknownAt: CAPI_GRACE_S,
    flaggedAt: CAPI_GRACE_S + CAPI_TIMEOUT_S,
    restarted: s.fault === 'api' && allowed,
  }
}

const faultName: Record<CapiFault, string> = {
  one: "one VM's kubelet stops",
  host: `a host with ${CAPI_HOST_VMS} VMs fails`,
  api: 'the API server is unreachable to every kubelet',
}

type Step = (ctx: SimContext) => void

function k8scapiSteps(s: CapiSetup): Step[] {
  const o = k8scapiOutcome(s)
  const normal: Step = (ctx) => {
    ctx.emit({ hops: ['nodes', 'api'], color: COLORS.request, tag: 'node status: Ready', back: true, backColor: COLORS.hit, backTag: 'OK' })
    ctx.emit({ hops: ['mhc', 'api'], color: COLORS.sync, tag: 'watch Nodes', back: true, backColor: COLORS.sync, backTag: `${s.machines} Ready`, delay: 0.4 })
    ctx.log('mhc', `expectedMachines ${s.machines}, currentHealthy ${s.machines}`, 'info')
    ctx.log('ms', `node pool: ${s.machines} replicas`, 'info')
  }
  const fault: Step = (ctx) => {
    if (s.fault === 'api') {
      ctx.emit({ hops: ['nodes', 'api'], color: COLORS.request, tag: 'node status: Ready', dropAt: 1, dropTag: 'API server unreachable' })
      ctx.log('api', 't=0  the load balancer in front of the API server fails', 'err')
      ctx.log('nodes', 'pods keep running; kubelets cannot post status', 'warn')
    } else {
      ctx.emit({ hops: ['nodes', 'api'], color: COLORS.request, tag: `${o.unhealthy} nodes silent`, dropAt: 0.5, dropTag: 'no status' })
      ctx.log('nodes', `t=0  ${faultName[s.fault]}`, 'err')
    }
  }
  const unknown: Step = (ctx) => {
    ctx.emit({ hops: ['mhc', 'api'], color: COLORS.sync, tag: 'watch Nodes', back: true, backColor: COLORS.error, backTag: `${o.unhealthy} Ready Unknown` })
    ctx.log('api', `t=${CAPI_GRACE_S}s  no status for node-monitor-grace-period: Ready Unknown on ${o.unhealthy}`, 'warn')
    ctx.log('mhc', `${o.unhealthy} Nodes match Ready Unknown; timeout ${CAPI_TIMEOUT_S}s`, 'warn')
  }
  const decide: Step = (ctx) => {
    ctx.log('mhc', `t=${o.flaggedAt}s  unhealthy ${o.unhealthy} of ${s.machines}, limit ${s.max}% = ${o.limit}`, 'warn')
    if (o.allowed) {
      ctx.emit({ hops: ['mhc', 'ms'], color: COLORS.request, tag: `OwnerRemediated=False x${o.unhealthy}` })
      ctx.log('mhc', `RemediationAllowed True; remediationsAllowed ${o.remediationsAllowed}`, 'ok')
    } else {
      ctx.emit({ hops: ['mhc', 'ms'], color: COLORS.request, tag: 'no Machine marked', dropAt: 0.5, dropTag: 'TooManyUnhealthy' })
      ctx.log('mhc', 'Remediation is not allowed, the number of not started or unhealthy machines exceeds maxUnhealthy', 'err')
      ctx.log('mhc', 'RemediationAllowed False, reason TooManyUnhealthy', 'err')
    }
  }
  const act: Step = (ctx) => {
    if (o.allowed) {
      ctx.emit({ hops: ['ms', 'infra'], color: COLORS.request, tag: `delete ${o.replaced}, create ${o.replaced}`, back: true, backColor: COLORS.hit, backTag: 'instances' })
      if (s.fault === 'api') {
        ctx.emit({ hops: ['infra', 'nodes'], color: COLORS.error, tag: `${o.runningDeleted} running VMs deleted`, delay: 0.4 })
        ctx.log('ms', `${o.runningDeleted} Machines deleted with their pods still running`, 'err')
        ctx.log('nodes', 'new VMs cannot join either while the API server is down', 'err')
      } else {
        ctx.emit({ hops: ['infra', 'nodes'], color: COLORS.hit, tag: `${o.replaced} new VMs boot`, delay: 0.4 })
        ctx.log('ms', `${o.replaced} Machines deleted and ${o.replaced} created`, 'ok')
      }
    } else {
      ctx.emit({ hops: ['ms', 'infra'], color: COLORS.request, tag: 'nothing to do', dropAt: 0.5, dropTag: 'waits' })
      ctx.log('ms', s.fault === 'api' ? 'no Machine deleted: pods keep running' : `${o.unhealthy} broken Machines stay until someone acts`, s.fault === 'api' ? 'ok' : 'warn')
    }
  }
  const after: Step = (ctx) => {
    if (s.fault === 'api') {
      ctx.emit({ hops: ['nodes', 'api'], color: COLORS.request, tag: 'node status: Ready', back: true, backColor: COLORS.hit, backTag: 'OK' })
      ctx.log('api', 'the load balancer is fixed; kubelets post status again', 'ok')
      ctx.log('nodes', o.restarted ? `all ${s.machines} nodes are new: every pod was restarted` : `the same ${s.machines} nodes, pods untouched`, o.restarted ? 'err' : 'ok')
    } else {
      ctx.emit({ hops: ['nodes', 'api'], color: COLORS.request, tag: `${o.servingAfter} nodes Ready`, back: true, backColor: COLORS.hit, backTag: 'OK' })
      ctx.log('nodes', `${o.servingAfter} of ${s.machines} workers serving`, o.servingAfter === s.machines ? 'ok' : 'warn')
    }
  }
  return [normal, fault, unknown, decide, act, after, () => {}]
}

/** One step of the fault and the health check per cycle, then a pause before it repeats. */
export function k8scapiCycle(round: number, ctx: SimContext) {
  const steps = k8scapiSteps(k8scapiParams(ctx.params))
  const i = round % steps.length
  steps[i](ctx)
  return i === steps.length - 1 ? 2 : 1.6
}

export function k8scapiStats(ctx: SimContext): Stat[] {
  const s = k8scapiParams(ctx.params)
  const o = k8scapiOutcome(s)
  return [
    { node: 'nodes', label: 'Nodes Ready during fault', value: `${o.readyDuring} of ${s.machines}`, num: o.readyDuring, tone: o.readyDuring === 0 ? 'bad' : 'neutral' },
    { node: 'nodes', label: 'Node Ready status', value: `Unknown at ${o.unknownAt} s`, tone: 'bad' },
    { node: 'api', label: 'Cause', value: s.fault === 'api' ? 'API server unreachable' : 'VMs down', tone: 'bad' },
    { node: 'api', label: 'Node grace period', value: `${CAPI_GRACE_S} s`, num: CAPI_GRACE_S },
    { node: 'mhc', label: 'Unhealthy machines', value: String(o.unhealthy), num: o.unhealthy },
    { node: 'mhc', label: 'Unhealthy limit', value: `${s.max}% = ${o.limit}`, num: o.limit },
    { node: 'mhc', label: 'Remediation', value: o.allowed ? 'allowed' : 'TooManyUnhealthy', tone: o.allowed ? (o.restarted ? 'bad' : 'good') : s.fault === 'api' ? 'good' : 'bad', failure: o.allowed ? undefined : 'Remediation short-circuited: TooManyUnhealthy' },
    { node: 'mhc', label: 'Remediations allowed', value: String(o.remediationsAllowed), num: o.remediationsAllowed },
    { node: 'mhc', label: 'Flagged unhealthy at', value: `${o.flaggedAt} s`, num: o.flaggedAt },
    { node: 'ms', label: 'Machines replaced', value: String(o.replaced), num: o.replaced, tone: o.restarted ? 'bad' : o.replaced ? 'good' : 'neutral' },
    { node: 'ms', label: 'Running machines deleted', value: String(o.runningDeleted), num: o.runningDeleted, tone: o.runningDeleted ? 'bad' : 'good' },
    { node: 'infra', label: 'Workers serving after', value: `${o.servingAfter} of ${s.machines}`, num: o.servingAfter, tone: o.servingAfter === s.machines ? 'good' : 'bad' },
  ]
}

export function k8scapiConfig(ctx: SimContext): ConfigFile[] {
  const s = k8scapiParams(ctx.params)
  const o = k8scapiOutcome(s)
  return [{
    node: 'mhc',
    path: 'machinehealthcheck.yaml (management cluster)',
    text: [
      'apiVersion: cluster.x-k8s.io/v1beta2',
      'kind: MachineHealthCheck',
      'metadata:',
      '  name: mycluster-pool0',
      'spec:',
      '  clusterName: mycluster',
      '  selector:',
      '    matchLabels:',
      '      cluster.x-k8s.io/deployment-name: mycluster-pool0',
      '  checks:',
      '    nodeStartupTimeoutSeconds: 480',
      '    unhealthyNodeConditions:',
      '    - type: Ready',
      '      status: Unknown',
      `      timeoutSeconds: ${CAPI_TIMEOUT_S}`,
      '    - type: Ready',
      '      status: "False"',
      `      timeoutSeconds: ${CAPI_TIMEOUT_S}`,
      '  remediation:',
      '    triggerIf:',
      `      unhealthyLessThanOrEqualTo: "${s.max}%"`,
    ].join('\n'),
  }, {
    node: 'ms',
    path: 'this example',
    text: [
      `fault: ${faultName[s.fault]}`,
      `worker Machines checked: ${s.machines}`,
      `unhealthy: ${o.unhealthy}; limit ${s.max}% of ${s.machines}, rounded down: ${o.limit}`,
      o.allowed ? `remediated: ${o.replaced} deleted and recreated` : 'short-circuited: no Machine remediated',
    ].join('\n'),
  }]
}
