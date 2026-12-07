import type { Params } from '../../types'
import type { ConfigFile, SimContext, Stat } from '../types'
import { COLORS, p } from '../types'

// ── Upgrading a node pool: maxSurge, maxUnavailable and the quota the surge nodes need ──
//
// GKE documentation (Node upgrade strategies; Ensure resources for node upgrades; About GKE cluster upgrades;
// cloud.google.com/kubernetes-engine/docs, as read 2026-12-07): surge upgrades are the default strategy for Standard
// node pools. maxSurge (default 1) is the number of extra nodes GKE may add, per zone; for each it provisions a new
// node, waits for it to be ready, cordons and drains an old node, then deletes it. maxUnavailable (default 0) is the
// number of nodes that may be unavailable at once, per zone; each such node is cordoned, drained, recreated with the
// new configuration and uncordoned, and "if no other nodes have capacity" its Pods wait in Pending. GKE upgrades
// maxSurge + maxUnavailable nodes at a time (at most 100 in Standard mode, and no more than the nodes in the zone);
// multi-zone pools are upgraded one zone at a time. Surge nodes are subject to the project's quota, resource
// availability and reservations: with fewer extra nodes available than maxSurge, fewer nodes are upgraded in parallel
// (maxSurge 5, maxUnavailable 1, room for 2 extra nodes: 3 in parallel); with none and maxUnavailable 0 the "upgrade
// fails ... GKE continues to try automatically upgrading until the operation succeeds". The drain respects
// PodDisruptionBudget and graceful termination for up to one hour, then forcibly evicts what is left. Blue-green
// upgrades temporarily double the nodes of the pool, drain the old ("blue") nodes in batches (batch node count 1 by
// default), soak for NODE_POOL_SOAK_DURATION (3600 s by default) and can be rolled back until the blue pool is
// deleted; a completed surge upgrade cannot be rolled back, only downgraded. Terraform's google_container_node_pool
// says maxSurge and maxUnavailable must not both be zero.
//
// The story: one single-zone Standard node pool of 6 nodes moves to a new GKE version. It runs a customer's web
// Deployment, 4 Pods per node, and the nodes have no room for more. The learner sets maxSurge, maxUnavailable and how
// many extra VMs the project's quota still allows.
// Simplifications, all this example's: 6 nodes, 4 Pods per node and no spare room on any node; one zone; every
// round (create or recreate a node, drain, delete) takes 10 minutes, and the drain never waits on a PDB; surge nodes
// beyond the quota are simply not created (no partial retries); the pool is not autoscaled during the upgrade. The
// one-hour PDB limit and blue-green upgrades are described, not modelled.

export interface K8spoolSetup { surge: number; unavailable: number; quota: number }

/** This example's pool: nodes, and Pods of the customer's Deployment on each (no room for more). */
export const K8SPOOL_NODES = 6
export const K8SPOOL_PODS_PER_NODE = 4
/** This example's minutes for one round: bring up or recreate a node, drain one, delete it. */
export const K8SPOOL_ROUND_MIN = 10
/** GKE: drains respect PodDisruptionBudgets for up to one hour, then remaining Pods are forcibly evicted. */
export const K8SPOOL_PDB_LIMIT_MIN = 60

export function k8spoolParams(params: Params): K8spoolSetup {
  return {
    surge: Number(p(params, 'surge', 1)),
    unavailable: Number(p(params, 'unavailable', 0)),
    quota: Number(p(params, 'quota', 1)),
  }
}

export type K8spoolStatus = 'done' | 'invalid' | 'no-quota'

export function k8spoolOutcome(s: K8spoolSetup) {
  const N = K8SPOOL_NODES
  /** Surge nodes GKE can actually create: maxSurge, capped by the extra VMs the quota allows. */
  const surgeVms = Math.min(s.surge, s.quota)
  const unavailable = Math.min(s.unavailable, N)
  const parallel = Math.min(surgeVms + unavailable, N)
  const status: K8spoolStatus = s.surge === 0 && s.unavailable === 0 ? 'invalid' : parallel === 0 ? 'no-quota' : 'done'
  const rounds = status === 'done' ? Math.ceil(N / parallel) : null
  const minutes = rounds === null ? null : rounds * K8SPOOL_ROUND_MIN
  const running = status === 'done'
  return {
    ...s,
    surgeVms: running ? surgeVms : 0,
    capped: s.surge > s.quota,
    parallel: running ? parallel : 0,
    status,
    rounds,
    minutes,
    upgraded: running ? N : 0,
    /** The pool never drops below this many serving nodes. */
    fewestNodes: running ? N - unavailable : N,
    /** And never grows above this many. */
    mostNodes: running ? N + surgeVms : N,
    /** Pods drained from the nodes that are down with no surge node to take them. */
    pending: running ? unavailable * K8SPOOL_PODS_PER_NODE : 0,
    evictedAtOnce: running ? parallel * K8SPOOL_PODS_PER_NODE : 0,
  }
}

type Step = (ctx: SimContext) => void

function k8spoolSteps(s: K8spoolSetup): Step[] {
  const o = k8spoolOutcome(s)
  const ask: Step = (ctx) => {
    ctx.log('gke', `upgrade node pool web-pool to the new version: maxSurge ${s.surge}, maxUnavailable ${s.unavailable}`, 'info')
    if (o.status === 'invalid') {
      ctx.log('gke', 'maxSurge and maxUnavailable are both 0: one of them must be above 0', 'err')
      return
    }
    if (s.surge === 0) {
      ctx.log('quota', 'no surge nodes asked for: the upgrade uses the pool\'s own capacity', 'info')
      return
    }
    ctx.emit({ hops: ['gke', 'quota'], color: COLORS.request, tag: `${s.surge} extra VM${s.surge > 1 ? 's' : ''}`, back: true,
      backColor: o.surgeVms > 0 ? COLORS.hit : COLORS.error, backTag: o.surgeVms > 0 ? `${o.surgeVms} allowed` : 'QUOTA_EXCEEDED' })
    if (o.capped && o.surgeVms > 0) ctx.log('quota', `quota allows ${s.quota} extra VM${s.quota > 1 ? 's' : ''}, not ${s.surge}: fewer nodes in parallel`, 'warn')
    else if (o.surgeVms > 0) ctx.log('quota', `${o.surgeVms} extra VM${o.surgeVms > 1 ? 's' : ''} fit in the quota`, 'ok')
  }
  const create: Step = (ctx) => {
    if (o.status !== 'done') {
      ctx.emit({ hops: ['gke', 'quota'], color: COLORS.request, tag: 'create surge VM', dropAt: 1, dropTag: 'QUOTA_EXCEEDED' })
      ctx.log('gke', 'Insufficient quota to satisfy the request: no surge node, and maxUnavailable 0 forbids taking one down', 'err')
      return
    }
    if (o.surgeVms > 0) {
      ctx.emit({ hops: ['quota', 'new'], color: COLORS.sync, tag: `${o.surgeVms} surge node${o.surgeVms > 1 ? 's' : ''}` })
      ctx.log('new', `${o.surgeVms} new node${o.surgeVms > 1 ? 's' : ''} on the new version, waiting for Ready`, 'info')
    }
    if (o.fewestNodes < K8SPOOL_NODES) {
      ctx.emit({ hops: ['gke', 'old'], color: COLORS.request, tag: `take ${s.unavailable} node${s.unavailable > 1 ? 's' : ''} down`, delay: 0.3 })
      ctx.log('old', `${Math.min(s.unavailable, K8SPOOL_NODES)} old node${s.unavailable > 1 ? 's' : ''} cordoned to be recreated in place`, 'warn')
    }
  }
  const drain: Step = (ctx) => {
    if (o.status !== 'done') {
      ctx.log('gke', 'the upgrade fails; GKE keeps retrying until it succeeds', 'err')
      ctx.log('old', `all ${K8SPOOL_NODES} nodes stay on the old version`, 'warn')
      return
    }
    ctx.emit({ hops: ['gke', 'old'], color: COLORS.request, tag: `cordon, drain ${o.parallel}` })
    ctx.emit({ hops: ['old', 'pods'], color: COLORS.request, tag: `evict ${o.evictedAtOnce} Pods`, delay: 0.3 })
    ctx.log('old', `${o.parallel} node${o.parallel > 1 ? 's' : ''} cordoned and drained; PDBs respected for up to ${K8SPOOL_PDB_LIMIT_MIN} min`, 'info')
  }
  const land: Step = (ctx) => {
    if (o.status !== 'done') {
      ctx.emit({ hops: ['pods', 'old'], color: COLORS.hit, tag: 'still serving, old version' })
      return
    }
    const moved = o.evictedAtOnce - o.pending
    if (moved > 0) ctx.emit({ hops: ['pods', 'new'], color: COLORS.hit, tag: `${moved} Pods rescheduled` })
    if (o.pending > 0) {
      ctx.emit({ hops: ['pods', 'old'], color: COLORS.request, tag: `${o.pending} Pods`, dropAt: 1, dropTag: 'Pending: no room', delay: 0.3 })
      ctx.log('pods', `${o.pending} Pods Pending until their node comes back`, 'warn')
    } else ctx.log('pods', 'every evicted Pod found room on a surge node', 'ok')
  }
  const finish: Step = (ctx) => {
    if (o.status !== 'done') return
    ctx.emit({ hops: ['gke', 'old'], color: COLORS.sync, tag: o.surgeVms > 0 ? 'delete old node' : 'recreate node' })
    ctx.log('gke', `${o.rounds} round${o.rounds! > 1 ? 's' : ''} of ${o.parallel} node${o.parallel > 1 ? 's' : ''}: ${o.minutes} min in this example`, 'ok')
  }
  return [ask, create, drain, land, finish, () => {}]
}

/** One step of an upgrade round per cycle, then a pause before it repeats. */
export function k8spoolCycle(round: number, ctx: SimContext) {
  const steps = k8spoolSteps(k8spoolParams(ctx.params))
  const i = round % steps.length
  steps[i](ctx)
  return i === steps.length - 1 ? 2 : 1.6
}

const statusText: Record<K8spoolStatus, string> = {
  done: 'upgraded',
  invalid: 'rejected: both settings 0',
  'no-quota': 'failing: no quota, retrying',
}

export function k8spoolStats(ctx: SimContext): Stat[] {
  const s = k8spoolParams(ctx.params)
  const o = k8spoolOutcome(s)
  const ok = o.status === 'done'
  return [
    { node: 'gke', label: 'Upgrade status', value: statusText[o.status], tone: ok ? 'good' : 'bad', failure: ok ? undefined : 'The node pool upgrade cannot start' },
    { node: 'gke', label: 'Nodes upgraded at once', value: String(o.parallel), num: o.parallel, tone: ok ? 'neutral' : 'bad' },
    o.minutes === null
      ? { node: 'gke', label: 'Upgrade time', value: 'never: still retrying', tone: 'bad' }
      : { node: 'gke', label: 'Upgrade time', value: `${o.minutes} min`, num: o.minutes },
    { node: 'quota', label: 'Spare VMs in quota', value: String(s.quota), num: s.quota },
    { node: 'quota', label: 'Surge VMs created', value: String(o.surgeVms), num: o.surgeVms, tone: o.capped ? 'bad' : 'neutral' },
    { node: 'old', label: 'Fewest nodes serving', value: `${o.fewestNodes} of ${K8SPOOL_NODES}`, num: o.fewestNodes, tone: o.fewestNodes < K8SPOOL_NODES ? 'bad' : 'good' },
    { node: 'new', label: 'Most nodes in the pool', value: String(o.mostNodes), num: o.mostNodes },
    { node: 'pods', label: 'Pods Pending, worst', value: String(o.pending), num: o.pending, tone: o.pending ? 'bad' : 'good' },
    { node: 'pods', label: 'Pods evicted at once', value: String(o.evictedAtOnce), num: o.evictedAtOnce },
  ]
}

export function k8spoolConfig(ctx: SimContext): ConfigFile[] {
  const s = k8spoolParams(ctx.params)
  const o = k8spoolOutcome(s)
  return [{
    node: 'gke',
    path: 'node pool upgrade settings (Terraform)',
    text: [
      'resource "google_container_node_pool" "web" {',
      `  node_count = ${K8SPOOL_NODES}`,
      '  upgrade_settings {',
      '    strategy        = "SURGE"',
      `    max_surge       = ${s.surge}`,
      `    max_unavailable = ${s.unavailable}`,
      '  }',
      '}',
    ].join('\n'),
  }, {
    node: 'pods',
    path: 'this example',
    text: [
      `pool: ${K8SPOOL_NODES} nodes in one zone, ${K8SPOOL_PODS_PER_NODE} web Pods on each, no spare room`,
      `extra VMs the quota allows: ${s.quota}`,
      `one round: ${K8SPOOL_ROUND_MIN} min`,
      o.status === 'done' ? `${o.parallel} node(s) at a time, ${o.rounds} round(s), ${o.minutes} min` : `upgrade ${statusText[o.status]}`,
    ].join('\n'),
  }]
}
