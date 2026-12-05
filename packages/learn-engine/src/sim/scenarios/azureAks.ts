import type { Params } from '../../types'
import type { ConfigFile, SimContext, Stat } from '../types'
import { COLORS, p } from '../types'

// ── Upgrading an AKS node pool: max surge and Pod Disruption Budgets ──
//
// Microsoft Learn, "Configure rolling upgrades for AKS node pools" (read 2026-12-05): for each set of nodes AKS adds
// surge (buffer) nodes, cordons and drains as many old nodes at a time as there are surge nodes, reimages the drained
// nodes, which become the buffer for the next set, and removes the surge nodes at the end. Max surge defaults to one
// extra node; it can be an integer or a percentage of the pool, a percentage is rounded up to a whole node, and a
// value above the nodes left to upgrade is cut to that number. 100% drains every node at once (fastest, most
// disruptive); 33% is the recommendation for production. Surge nodes need compute and IP quota. The default node
// drain timeout is 30 minutes (5 minutes to 24 hours); if it elapses with Pods still running the upgrade stops.
// "Troubleshoot UpgradeFailed errors due to eviction failures caused by PDBs": when a PDB's ALLOWED DISRUPTIONS is 0,
// evictions are refused (Too Many Requests), the drain fails after several attempts, and the upgrade fails with
// UpgradeFailed, leaving the cluster or node pool in a Failed state. Fix: let the PDB allow 1 or more (change
// minAvailable or maxUnavailable, or add replicas), then run az aks upgrade again to the same version.
// AKS scheduler best practices: the Eviction API evaluates the PDB during the drain; allowed disruptions are the
// healthy Pods above minAvailable.
//
// Simplifications, this example's: one node pool of 6 nodes; one Deployment whose replicas sit one per node on the
// first nodes upgraded; a PDB with minAvailable 2 when it is on; every batch (add surge, drain, reimage) takes 10
// minutes and replacement Pods become ready well within the drain timeout. With a PDB, a batch evicts at most the
// allowed disruptions at once and evicts the rest as replacements become ready. A blocked drain is shown failing at
// the 30-minute drain timeout; AKS's retry timing, the undrainable node behavior settings (Cordon, max blocked
// nodes), max unavailable, soak time, force upgrade and the control plane upgrade are left out. Nodes with no
// replicas are drained like the others.

export interface AksSetup { surge: string; pdb: boolean; replicas: number }

export const AKS_NODES = 6
export const AKS_BATCH_MIN = 10
export const AKS_DRAIN_TIMEOUT = 30
export const AKS_MIN_AVAILABLE = 2

export function aksParams(params: Params): AksSetup {
  return { surge: String(p(params, 'surge', '1')), pdb: Boolean(p(params, 'pdb', true)), replicas: Number(p(params, 'replicas', 4)) }
}

/** Surge nodes for a max surge setting: an integer, or a percentage rounded up; never more than the nodes to upgrade. */
export function aksSurgeNodes(surge: string, nodes: number) {
  const n = surge.endsWith('%') ? Math.ceil((nodes * Number(surge.slice(0, -1))) / 100) : Math.floor(Number(surge))
  return Math.max(1, Math.min(nodes, n || 1))
}

export function aksOutcome(s: AksSetup) {
  const surgeNodes = aksSurgeNodes(s.surge, AKS_NODES)
  const batches = Math.ceil(AKS_NODES / surgeNodes)
  const allowed = s.pdb ? Math.max(0, s.replicas - AKS_MIN_AVAILABLE) : null
  const blocked = allowed === 0
  // Replicas sit one per node on the first nodes, so the first batch drains min(replicas, surge nodes) of them.
  const inFirstBatch = Math.min(s.replicas, surgeNodes)
  const evictedAtOnce = blocked ? 0 : allowed === null ? inFirstBatch : Math.min(allowed, inFirstBatch)
  return {
    surgeNodes, batches, allowed, blocked,
    peakNodes: AKS_NODES + surgeNodes,
    status: blocked ? 'UpgradeFailed' : 'Succeeded',
    minutes: blocked ? AKS_DRAIN_TIMEOUT : batches * AKS_BATCH_MIN,
    upgraded: blocked ? 0 : AKS_NODES,
    evictedAtOnce,
    minReady: s.replicas - evictedAtOnce,
  }
}

/** Each cycle: AKS adds surge nodes, then drains a batch of old nodes, then a pause. */
export function aksCycle(round: number, ctx: SimContext) {
  const s = aksParams(ctx.params)
  const o = aksOutcome(s)
  const turn = round % 3
  if (turn === 2) return 1.4
  if (turn === 0) {
    ctx.emit({ hops: ['ops', 'aks'], color: COLORS.request, tag: 'az aks upgrade' })
    ctx.emit({ hops: ['aks', 'surge'], color: COLORS.sync, tag: `+${o.surgeNodes} surge node${o.surgeNodes === 1 ? '' : 's'}`, delay: 0.5 })
    ctx.log('aks', `max surge ${s.surge}: ${o.surgeNodes} surge node${o.surgeNodes === 1 ? '' : 's'}, ${o.batches} batch${o.batches === 1 ? '' : 'es'} of ${AKS_NODES} nodes, peak ${o.peakNodes} nodes`, 'info')
  } else {
    ctx.emit({ hops: ['aks', 'pool'], color: COLORS.request, tag: `cordon + drain ${o.surgeNodes}` })
    if (o.blocked) {
      ctx.emit({ hops: ['pool', 'pods'], color: COLORS.request, tag: 'evict', back: true, backColor: COLORS.error, delay: 0.5 })
      ctx.emit({ hops: ['aks', 'ops'], color: COLORS.error, tag: 'UpgradeFailed', reply: true, delay: 1 })
      ctx.log('pods', `PDB minAvailable ${AKS_MIN_AVAILABLE} with ${s.replicas} replicas: 0 allowed disruptions; eviction refused, drain fails after ${AKS_DRAIN_TIMEOUT} min`, 'warn')
    } else {
      ctx.emit({ hops: ['pool', 'pods'], color: COLORS.request, tag: `evict ${o.evictedAtOnce} at once`, delay: 0.5 })
      ctx.emit({ hops: ['pods', 'surge'], color: COLORS.hit, tag: 'rescheduled', delay: 1 })
      ctx.log('pods', `${o.evictedAtOnce} of ${s.replicas} replicas evicted at once; at least ${o.minReady} stay ready${o.minReady === 0 ? ': the service is down until replacements start' : ''}`, o.minReady === 0 ? 'warn' : 'ok')
    }
  }
  return 1.3
}

export function aksStats(ctx: SimContext): Stat[] {
  const s = aksParams(ctx.params)
  const o = aksOutcome(s)
  return [
    { node: 'ops', label: 'Max surge', value: s.surge },
    { node: 'aks', label: 'Upgrade status', value: o.status, tone: o.blocked ? 'bad' : 'good' },
    { node: 'aks', label: 'Upgrade time', value: `${o.minutes} min`, num: o.minutes, tone: o.blocked ? 'bad' : undefined },
    { node: 'pool', label: 'Nodes upgraded', value: `${o.upgraded} of ${AKS_NODES}`, num: o.upgraded, tone: o.upgraded < AKS_NODES ? 'bad' : 'good' },
    { node: 'pool', label: 'Upgrade batches', value: String(o.batches), num: o.batches },
    { node: 'surge', label: 'Surge nodes', value: String(o.surgeNodes), num: o.surgeNodes },
    { node: 'surge', label: 'Peak node count', value: String(o.peakNodes), num: o.peakNodes },
    { node: 'pods', label: 'Allowed disruptions', value: o.allowed === null ? 'no PDB' : String(o.allowed), num: o.allowed ?? undefined, tone: o.blocked ? 'bad' : undefined },
    { node: 'pods', label: 'Fewest replicas ready', value: String(o.minReady), num: o.minReady, tone: o.minReady === 0 ? 'bad' : undefined },
  ]
}

export function aksConfig(ctx: SimContext): ConfigFile[] {
  const s = aksParams(ctx.params)
  const o = aksOutcome(s)
  const how = s.surge.endsWith('%') ? `${s.surge} of ${AKS_NODES} nodes, rounded up` : `${s.surge} extra node${s.surge === '1' ? '' : 's'}`
  return [
    { node: 'pool', path: 'upgradeSettings', text: `maxSurge: ${s.surge}  -> ${o.surgeNodes} surge (${how})\ndrainTimeoutInMinutes: ${AKS_DRAIN_TIMEOUT}\nbatches: ceil(${AKS_NODES} / ${o.surgeNodes}) = ${o.batches}, ${AKS_BATCH_MIN} min each (this example)` },
    { node: 'pods', path: 'pdb.yaml', text: s.pdb ? `kind: PodDisruptionBudget\nspec:\n  minAvailable: ${AKS_MIN_AVAILABLE}\n# ${s.replicas} replicas - ${AKS_MIN_AVAILABLE} = ${o.allowed} allowed disruptions` : `# no PodDisruptionBudget: a drain evicts\n# every replica on the drained nodes at once` },
  ]
}
