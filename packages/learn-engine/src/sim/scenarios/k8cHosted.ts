import type { Params } from '../../types'
import type { ConfigFile, SimContext, Stat } from '../types'
import { COLORS, p } from '../types'

// ── Hosted control planes in Gardener: shoot control planes as pods in a seed, and the failure tolerance type ──
//
// Gardener documentation and source, gardener/gardener master branch, as read 2026-12-07:
// - docs/concepts/architecture.md: a "seed" cluster hosts the control planes (API server, scheduler, controllers,
//   etcd and others) of many end-user "shoot" clusters as pods, one seed per IaaS and region; the shoot itself
//   consists only of worker nodes.
// - docs/usage/high-availability/shoot_high_availability.md: spec.controlPlane.highAvailability.failureTolerance.type
//   is node or zone. node: components spread across different nodes within a single availability zone, a
//   multi-node etcd (quorum size of 3) with each member on a different node. zone: components spread across
//   availability zones, at least one replica per zone, etcd members in different zones, and the Gardener scheduler
//   picks a seed with at least 3 zones. node to zone is not supported "because already existing volumes are bound to
//   the zone they were created in originally"; HA to non-HA is not supported either.
// - docs/usage/high-availability/shoot_high_availability_best_practices.md: with no failure tolerance, control plane
//   pods "will be recreated best-effort when resources are available"; with node, "a zone outage can still take
//   down your control plane, but individual node outages won't"; zone is recommended for productive clusters
//   "even though the resource consumption is significantly higher".
// - docs/development/high-availability-of-components.md: replica counts for control plane components, w/o HA,
//   node, zone: controllers 1, 2, 2; servers 2, 2, 2; etcd 3 even with node; kube-apiserver scaled horizontally,
//   so those are minimums. Topology spread over kubernetes.io/hostname, DoNotSchedule when a failure tolerance type
//   is set, plus a spread over topology.kubernetes.io/zone for zone. The shoot namespace is annotated with exactly
//   one seed zone (non-HA and node) or three seed zones (zone), and the pods get a node affinity for those zones so
//   that cross-zone traffic is avoided.
// - pkg/gardenlet/operation/botanist/kubeapiserver.go: kube-apiserver minReplicas 2, 3 with an HA control plane,
//   maxReplicas 6; requests 250m CPU and 500Mi memory.
// - example/20-componentconfig-gardenlet.yaml: resources.capacity.shoots: 200; docs/concepts/scheduler.md: the
//   scheduler filters out seeds whose allocatable capacity for shoots would be exceeded.
//
// The example: one seed in one region with zones A, B and C and four seed nodes per zone. Every shoot on it has
// the same failure tolerance. The fault is in zone C: one of its seed nodes fails, or the whole zone.
// Simplifications, all this example's: only four components are counted, etcd (main), kube-apiserver at its
// minimum replicas, kube-controller-manager and kube-scheduler (Gardener also runs etcd-events, a VPN, monitoring and
// more per shoot); shoots pinned to one zone are spread evenly over the three zones, and their pods evenly over the
// four nodes of their zone; zone-HA pods are spread evenly over the three zones; a shoot counts as down when it has
// lost its etcd quorum (one of one, or two of three members), as kube-apiserver cannot serve without etcd; a lost
// node's single etcd member comes back only when its pod runs again on another node of the same zone (its volume is
// zonal), and nothing in a lost zone comes back before the zone does. The times this takes, leader elections,
// load balancers and the seed's own components are not modelled.

export type K8shostTolerance = 'none' | 'node' | 'zone'
export type K8shostFault = 'none' | 'node' | 'zone'
export interface K8shostSetup { tolerance: K8shostTolerance; fault: K8shostFault; shoots: number }

export const K8SHOST_ZONES = 3
/** This example's: seed nodes in each zone. */
export const K8SHOST_NODES_PER_ZONE = 4
/** gardenlet example component config: resources.capacity.shoots. */
export const K8SHOST_CAPACITY = 200
/** Replicas per shoot: high-availability-of-components.md and kubeapiserver.go. */
export const K8SHOST_REPLICAS: Record<K8shostTolerance, { etcd: number; apiserver: number; controllerManager: number; scheduler: number }> = {
  none: { etcd: 1, apiserver: 2, controllerManager: 1, scheduler: 1 },
  node: { etcd: 3, apiserver: 3, controllerManager: 2, scheduler: 2 },
  zone: { etcd: 3, apiserver: 3, controllerManager: 2, scheduler: 2 },
}

export function k8shostParams(params: Params): K8shostSetup {
  const t = String(p(params, 'tolerance', 'node'))
  const f = String(p(params, 'fault', 'zone'))
  return {
    tolerance: (t === 'none' || t === 'zone' ? t : 'node') as K8shostTolerance,
    fault: (f === 'none' || f === 'node' ? f : 'zone') as K8shostFault,
    shoots: Number(p(params, 'shoots', 96)),
  }
}

export function k8shostOutcome(s: K8shostSetup) {
  const r = K8SHOST_REPLICAS[s.tolerance]
  const podsPerShoot = r.etcd + r.apiserver + r.controllerManager + r.scheduler
  const pinned = s.tolerance !== 'zone'
  /** Shoots whose control plane lives in zone C (all of it), or that have a share of it there (zone HA). */
  const shootsInZoneC = pinned ? s.shoots / K8SHOST_ZONES : s.shoots
  const podsTotal = s.shoots * podsPerShoot
  const podsPerZone = podsTotal / K8SHOST_ZONES
  const podsPerNode = podsPerZone / K8SHOST_NODES_PER_ZONE
  // etcd members a hit shoot loses, and the shoots hit.
  let etcdLost = 0
  let hit = 0
  if (s.fault === 'zone') {
    etcdLost = pinned ? r.etcd : 1
    hit = shootsInZoneC
  } else if (s.fault === 'node') {
    // One node of zone C holds a quarter of the zone's pods. node and zone spread etcd members over different nodes.
    etcdLost = 1
    hit = pinned ? shootsInZoneC / K8SHOST_NODES_PER_ZONE : s.shoots / (K8SHOST_ZONES * K8SHOST_NODES_PER_ZONE)
  }
  const quorum = Math.floor(r.etcd / 2) + 1
  const lostQuorum = etcdLost > 0 && r.etcd - etcdLost < quorum
  const down = lostQuorum ? hit : 0
  const downUntil = !lostQuorum ? 'nothing is down'
    : s.fault === 'zone' ? 'zone C is back'
    : 'etcd runs on another node'
  const podsLost = s.fault === 'zone' ? podsPerZone : s.fault === 'node' ? podsPerNode : 0
  return {
    ...s,
    replicas: r,
    podsPerShoot,
    podsTotal,
    podsPerZone,
    podsPerNode,
    podsLost,
    shootsInZoneC,
    hit: s.fault === 'none' ? 0 : hit,
    etcdLost,
    quorum,
    down,
    downUntil,
    zonesRequired: s.tolerance === 'zone' ? 3 : 1,
    zonesPerShoot: s.tolerance === 'zone' ? 3 : 1,
    capacityLeft: K8SHOST_CAPACITY - s.shoots,
    survives: s.tolerance === 'zone' ? 'a seed zone' : s.tolerance === 'node' ? 'a seed node' : 'best-effort only',
  }
}

const tolName: Record<K8shostTolerance, string> = { none: 'none (non-HA)', node: 'node', zone: 'zone' }
const faultName: Record<K8shostFault, string> = { none: 'no fault', node: 'one seed node in zone C fails', zone: 'seed zone C fails' }

type Step = (ctx: SimContext) => void

function k8shostSteps(s: K8shostSetup): Step[] {
  const o = k8shostOutcome(s)
  const zones = ['za', 'zb', 'zc']
  const normal: Step = (ctx) => {
    zones.forEach((z, i) => ctx.emit({ hops: ['users', z], color: COLORS.request, tag: 'kubectl get pods', back: true, backColor: COLORS.hit, backTag: '200 OK', delay: i * 0.3 }))
    ctx.log('users', `${s.shoots} shoot clusters; each kube-apiserver runs as pods in the seed`, 'info')
    ctx.log('garden', `failure tolerance ${tolName[s.tolerance]}: ${o.podsPerShoot} control-plane pods per shoot`, 'info')
  }
  const place: Step = (ctx) => {
    if (s.tolerance === 'zone') {
      ctx.emit({ hops: ['garden', 'za'], color: COLORS.sync, tag: 'etcd member 1', delay: 0 })
      ctx.emit({ hops: ['garden', 'zb'], color: COLORS.sync, tag: 'etcd member 2', delay: 0.2 })
      ctx.emit({ hops: ['garden', 'zc'], color: COLORS.sync, tag: 'etcd member 3', delay: 0.4 })
      ctx.emit({ hops: ['za', 'zc'], color: COLORS.sync, tag: 'etcd peer traffic', delay: 0.8 })
      ctx.log('garden', 'zone: every shoot gets three seed zones, one etcd member in each', 'info')
    } else {
      ctx.emit({ hops: ['garden', 'zc'], color: COLORS.sync, tag: s.tolerance === 'node' ? '3 etcd members, 3 nodes' : '1 etcd member', delay: 0 })
      ctx.emit({ hops: ['garden', 'za'], color: COLORS.sync, tag: 'a third of the shoots', delay: 0.3 })
      ctx.log('garden', `${tolName[s.tolerance]}: each shoot is pinned to one seed zone; ${o.shootsInZoneC} live in zone C`, 'info')
    }
    ctx.log('zc', `${o.podsPerZone} control-plane pods in zone C, about ${o.podsPerNode} per node`, 'info')
  }
  const fault: Step = (ctx) => {
    if (s.fault === 'none') {
      ctx.emit({ hops: ['users', 'zc'], color: COLORS.request, tag: 'kubectl apply', back: true, backColor: COLORS.hit, backTag: '200 OK' })
      ctx.log('zc', 'every seed node is Ready', 'ok')
      return
    }
    ctx.emit({ hops: ['garden', 'zc'], color: COLORS.request, tag: 'probe', dropAt: 1, dropTag: s.fault === 'zone' ? 'zone C unreachable' : 'node NotReady' })
    ctx.log('zc', `${faultName[s.fault]}: ${o.podsLost} control-plane pods gone`, 'err')
    ctx.log('zc', `${o.hit} shoots lose ${o.etcdLost} of ${o.replicas.etcd} etcd members`, 'warn')
  }
  const effect: Step = (ctx) => {
    if (s.fault === 'none') {
      ctx.emit({ hops: ['users', 'za'], color: COLORS.request, tag: 'kubectl get pods', back: true, backColor: COLORS.hit, backTag: '200 OK' })
      ctx.log('users', 'all shoot API servers answer', 'ok')
      return
    }
    if (o.down > 0) {
      ctx.emit({ hops: ['users', 'zc'], color: COLORS.request, tag: 'kubectl apply', dropAt: 1, dropTag: 'API server unreachable' })
      ctx.log('users', `${o.down} shoot API servers down until ${o.downUntil}`, 'err')
      ctx.log('users', 'their workloads keep running on the shoot worker nodes, but nothing can change them', 'warn')
    } else {
      const other = s.tolerance === 'zone' ? 'za' : 'zc'
      ctx.emit({ hops: ['users', other], color: COLORS.request, tag: 'kubectl apply', back: true, backColor: COLORS.hit, backTag: '201 Created' })
      ctx.log('users', `etcd keeps ${o.replicas.etcd - o.etcdLost} of ${o.replicas.etcd} members: quorum held, no shoot API server down`, 'ok')
    }
  }
  const after: Step = (ctx) => {
    if (s.fault === 'node' && s.tolerance === 'none') {
      ctx.emit({ hops: ['garden', 'zc'], color: COLORS.sync, tag: 'recreate etcd in zone C' })
      ctx.log('zc', 'non-HA: the pod is recreated best-effort on another zone C node; its volume stays in zone C', 'warn')
    } else if (s.fault === 'zone' && s.tolerance !== 'zone') {
      ctx.emit({ hops: ['garden', 'za'], color: COLORS.request, tag: 'move to zone A?', dropAt: 0.8, dropTag: 'volumes bound to zone C' })
      ctx.log('garden', 'the etcd volumes live in zone C: the control planes wait for the zone', 'err')
    } else if (s.tolerance === 'zone' && s.fault === 'zone') {
      ctx.emit({ hops: ['zb', 'za'], color: COLORS.sync, tag: 'etcd 2 of 3', back: true, backColor: COLORS.hit, backTag: 'quorum' })
      ctx.log('garden', 'zones A and B keep 2 of 3 etcd members and serve every shoot', 'ok')
    } else {
      ctx.emit({ hops: ['users', 'zb'], color: COLORS.request, tag: 'kubectl get pods', back: true, backColor: COLORS.hit, backTag: '200 OK' })
    }
    ctx.log('garden', `seed capacity: ${s.shoots} of ${K8SHOST_CAPACITY} shoots; ${o.podsTotal} control-plane pods`, 'info')
  }
  return [normal, place, fault, effect, after, () => {}]
}

/** One step of the placement and the fault per cycle, then a pause before it repeats. */
export function k8shostCycle(round: number, ctx: SimContext) {
  const steps = k8shostSteps(k8shostParams(ctx.params))
  const i = round % steps.length
  steps[i](ctx)
  return i === steps.length - 1 ? 2 : 1.6
}

export function k8shostStats(ctx: SimContext): Stat[] {
  const s = k8shostParams(ctx.params)
  const o = k8shostOutcome(s)
  const zc = s.fault === 'zone' ? 'down' : s.fault === 'node' ? '1 node down' : 'healthy'
  return [
    { node: 'users', label: 'Shoot API servers down', value: String(o.down), num: o.down, tone: o.down ? 'bad' : 'good', failure: o.down ? `${o.down} shoot control planes lost etcd quorum` : undefined },
    { node: 'users', label: 'Down until', value: o.downUntil, tone: o.down ? 'bad' : 'good' },
    { node: 'garden', label: 'Failure tolerance', value: tolName[s.tolerance] },
    { node: 'garden', label: 'Pods per control plane', value: String(o.podsPerShoot), num: o.podsPerShoot },
    { node: 'garden', label: 'Seed zones required', value: String(o.zonesRequired), num: o.zonesRequired },
    { node: 'garden', label: 'Seed capacity left', value: `${o.capacityLeft} shoots`, num: o.capacityLeft },
    { node: 'za', label: 'Control-plane pods on seed', value: String(o.podsTotal), num: o.podsTotal },
    { node: 'zb', label: 'Pods per seed zone', value: String(o.podsPerZone), num: o.podsPerZone },
    { node: 'zc', label: 'Zone C', value: zc, tone: s.fault === 'none' ? 'good' : 'bad' },
    { node: 'zc', label: 'Shoots hit', value: String(o.hit), num: o.hit },
    { node: 'zc', label: 'etcd members lost, each', value: `${o.etcdLost} of ${o.replicas.etcd}`, num: o.etcdLost, tone: o.down ? 'bad' : 'neutral' },
  ]
}

export function k8shostConfig(ctx: SimContext): ConfigFile[] {
  const s = k8shostParams(ctx.params)
  const o = k8shostOutcome(s)
  const shoot = s.tolerance === 'none'
    ? ['apiVersion: core.gardener.cloud/v1beta1', 'kind: Shoot', 'spec:', '  controlPlane: {}   # no highAvailability']
    : ['apiVersion: core.gardener.cloud/v1beta1', 'kind: Shoot', 'spec:', '  controlPlane:', '    highAvailability:', '      failureTolerance:', `        type: ${s.tolerance}`]
  return [{
    node: 'garden',
    path: 'shoot.yaml (every shoot in this example)',
    text: shoot.join('\n'),
  }, {
    node: 'zc',
    path: 'this example',
    text: [
      `seed zones: A, B, C; ${K8SHOST_NODES_PER_ZONE} seed nodes per zone`,
      `shoots on the seed: ${s.shoots} (gardenlet capacity ${K8SHOST_CAPACITY})`,
      `per shoot: etcd ${o.replicas.etcd}, kube-apiserver ${o.replicas.apiserver}, kube-controller-manager ${o.replicas.controllerManager}, kube-scheduler ${o.replicas.scheduler}`,
      `fault: ${faultName[s.fault]}`,
      `shoot API servers down: ${o.down}`,
    ].join('\n'),
  }]
}
