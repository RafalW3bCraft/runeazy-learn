import type { Params } from '../../types'
import type { ConfigFile, SimContext, Stat } from '../types'
import { COLORS, p } from '../types'

// ── Automatic failover in Valkey cluster mode: node timeout, FAIL, the replica election and the cut-off primary ──
//
// Valkey Cluster specification (valkey.io/topics/cluster-spec): a node flags another PFAIL when a ping to it has
// been pending for longer than NODE_TIMEOUT; PFAIL becomes FAIL when a majority of primaries have reported PFAIL or
// FAIL within NODE_TIMEOUT * 2, and a FAIL message is broadcast. A replica of a FAIL primary waits, then asks every
// primary for a vote and wins with a majority. The spec gives the wait as 500 ms + a random 0 to 500 ms +
// REPLICA_RANK * 1000 ms (rank 0 is the replica with the highest replication offset); the 9.2.2 source scales it
// with the node timeout (below). Replication is asynchronous. "For a primary
// to be failed over it must be unreachable by the majority of primaries for at least NODE_TIMEOUT, so if the
// partition is fixed before that time, no writes are lost"; past it, writes the minority side accepted may be lost,
// but the minority side refuses writes once NODE_TIMEOUT has elapsed without contact with the majority. The majority
// side is available again after NODE_TIMEOUT plus a few seconds for the election.
// valkey.conf (9.2.2): cluster-node-timeout 15000; a replica will not fail over when it has not talked with its
// primary for longer than (node-timeout * cluster-replica-validity-factor) + repl-ping-replica-period, with
// cluster-replica-validity-factor 10 and repl-ping-replica-period 10; cluster-require-full-coverage yes stops the
// whole cluster accepting queries when a hash slot is not served. Source, valkey-io/valkey 9.2.2 src/cluster_legacy.c:
// clusterHandleReplicaFailover takes delay = min(cluster_node_timeout / 30, 500) ms and sets
// failover_auth_time = now + delay + random() % delay + rank * 2 * delay + failed primary rank * delay, so 500 ms,
// up to 1 s and 1000 ms per rank at the default 15000 ms, as in 8.1; but a replica of rank 0 with data starts at
// once when all replicas of the primary see it FAIL (myselfIsBestRankedReplica, new in 9.x);
// clusterUpdateState turns the state to FAIL ("I am part of a minority partition") when fewer than size / 2 + 1
// primaries are reachable; src/cluster.c answers "-CLUSTERDOWN The cluster is down".
//
// The story: three shards, primaries A, B and C. Primary A has replica-a1 (rank 0, the freshest) and replica-a2.
// The app writes to keys in primary A's slots. The fault is a crash of primary A, or a network cut that leaves
// primary A and the app together on the minority side, for 4 s (a blip) or 60 s (a split).
// Simplifications, all this example's: every node marks A PFAIL exactly NODE_TIMEOUT after the fault and the FAIL
// spreads at once; the election takes its worst case for rank 0, 2 * delay (1 s at a timeout of 15 s or more),
// the case where replica-a2 has not yet seen A FAIL, so replica-a1 cannot start at once; the vote round trip is
// not counted; the app
// follows the new primary as soon as it is promoted, or as soon as the cut heals; the app writes 1000 times a second
// to A's slots; in a crash the replicas are taken to be fully caught up, so the few writes in flight are not counted;
// the cut-off primary is taken to refuse writes exactly NODE_TIMEOUT after the cut. The rejoin delay, replica
// migration and manual failover are described, not modelled.

export type VkfailFault = 'crash' | 'blip' | 'split'
export interface VkfailSetup { fault: VkfailFault; timeout: number; replicas: number }

/** This example's: writes a second to keys in primary A's slots. */
export const VKFAIL_RATE = 1000
/** This example's: how long the short cut and the long cut last, in seconds. */
export const VKFAIL_CUT: Record<VkfailFault, number> = { crash: Infinity, blip: 4, split: 60 }
/** The base failover delay in ms, min(cluster_node_timeout / 30, 500) (Valkey 9.2.2 cluster_legacy.c). */
export function vkfailDelayMs(timeoutS: number) {
  return Math.min(Math.floor((timeoutS * 1000) / 30), 500)
}
/** Worst case for the rank 0 replica, in seconds: delay fixed + up to delay random. */
export function vkfailElectionS(timeoutS: number) {
  return (2 * vkfailDelayMs(timeoutS)) / 1000
}
const round2 = (x: number) => Math.round(x * 100) / 100
export const VKFAIL_VALIDITY_FACTOR = 10
export const VKFAIL_REPL_PING = 10

export function vkfailParams(params: Params): VkfailSetup {
  const f = String(p(params, 'fault', 'crash'))
  return {
    fault: (f === 'blip' || f === 'split' ? f : 'crash') as VkfailFault,
    timeout: Number(p(params, 'timeout', 15)),
    replicas: Number(p(params, 'replicas', 2)),
  }
}

export function vkfailOutcome(s: VkfailSetup) {
  const cut = VKFAIL_CUT[s.fault]
  const t = s.timeout
  // A is flagged PFAIL, then FAIL, only if it stays unreachable for longer than the node timeout.
  const detected = cut > t
  const failover = detected && s.replicas > 0
  const election = vkfailElectionS(t)
  const promotedAt = failover ? round2(t + election) : null
  // Writes A accepted on the minority side between the cut and NODE_TIMEOUT are gone once a replica is promoted.
  const lost = failover && s.fault !== 'crash' ? t * VKFAIL_RATE : 0
  let failing: number | null
  if (s.fault === 'crash') failing = failover ? round2(t + election) : null
  else failing = detected ? cut - t : 0
  /** A slot range with no primary and cluster-require-full-coverage yes: every shard refuses queries. */
  const clusterDown = detected && s.replicas === 0
  const refusesAt = s.fault !== 'crash' && detected ? t : null
  const unneeded = s.fault === 'blip' && failover
  return {
    ...s,
    cut,
    detected,
    failover,
    promotedAt,
    lost,
    failing,
    clusterDown,
    refusesAt,
    unneeded,
    failAt: detected ? t : null,
    rank2: s.replicas >= 2 ? 1 : null,
    delayMs: vkfailDelayMs(t),
    election,
    dataAgeLimit: t * VKFAIL_VALIDITY_FACTOR + VKFAIL_REPL_PING,
    winner: failover ? 'replica-a1' : null,
  }
}

const faultName: Record<VkfailFault, string> = { crash: 'primary A crashes', blip: 'a 4 s cut', split: 'a 60 s split' }

type Step = (ctx: SimContext) => void

function vkfailSteps(s: VkfailSetup): Step[] {
  const o = vkfailOutcome(s)
  const cutOff = s.fault !== 'crash'
  const normal: Step = (ctx) => {
    ctx.emit({ hops: ['app', 'pa'], color: COLORS.request, tag: 'SET driver:42', back: true, backColor: COLORS.hit, backTag: 'OK' })
    if (s.replicas > 0) ctx.emit({ hops: ['pa', 'a1'], color: COLORS.sync, tag: 'replication stream', delay: 0.3 })
    if (s.replicas > 1) ctx.emit({ hops: ['pa', 'a2'], color: COLORS.sync, tag: 'replication stream', delay: 0.4 })
    ctx.emit({ hops: ['pa', 'bc'], color: COLORS.sync, tag: 'PING (cluster bus)', back: true, backColor: COLORS.hit, backTag: 'PONG', delay: 0.6 })
    ctx.log('pa', `primary A serves its slots; the app writes ${VKFAIL_RATE} times a second`, 'info')
    ctx.log('bc', `cluster-node-timeout ${s.timeout * 1000}; cluster_state:ok`, 'info')
  }
  const fault: Step = (ctx) => {
    if (s.fault === 'crash') {
      ctx.emit({ hops: ['app', 'pa'], color: COLORS.request, tag: 'SET driver:42', dropAt: 1, dropTag: 'connection refused' })
      ctx.emit({ hops: ['bc', 'pa'], color: COLORS.request, tag: 'PING', dropAt: 1, dropTag: 'no PONG', delay: 0.3 })
      ctx.log('pa', 't=0  primary A crashes', 'err')
    } else {
      ctx.emit({ hops: ['app', 'pa'], color: COLORS.request, tag: 'SET driver:42', back: true, backColor: COLORS.hit, backTag: 'OK, on the cut-off side' })
      ctx.emit({ hops: ['bc', 'pa'], color: COLORS.request, tag: 'PING', dropAt: 0.5, dropTag: 'network cut', delay: 0.3 })
      ctx.log('pa', `t=0  ${faultName[s.fault]}: primary A and the app are cut off from B, C and the replicas`, 'warn')
      ctx.log('pa', 'primary A still answers the app: OK', 'info')
    }
  }
  const detect: Step = (ctx) => {
    if (!o.detected) {
      ctx.emit({ hops: ['bc', 'pa'], color: COLORS.request, tag: 'PING', back: true, backColor: COLORS.hit, backTag: 'PONG', })
      ctx.log('bc', `t=${o.cut}  the cut heals before ${s.timeout} s: A never flagged PFAIL`, 'ok')
      ctx.log('app', 'every write primary A acknowledged is kept', 'ok')
      return
    }
    ctx.emit({ hops: ['bc', 'pa'], color: COLORS.request, tag: 'PING', dropAt: 1, dropTag: `pending > ${s.timeout} s` })
    ctx.log('bc', `t=${s.timeout}  ping pending longer than cluster-node-timeout: A flagged PFAIL`, 'warn')
    ctx.log('bc', 'Marking node A as failing (quorum reached).', 'warn')
    if (cutOff) {
      ctx.emit({ hops: ['app', 'pa'], color: COLORS.request, tag: 'SET driver:42', back: true, backColor: COLORS.error, backTag: 'CLUSTERDOWN', delay: 0.4 })
      ctx.log('pa', `t=${s.timeout}  Cluster is currently down: I am part of a minority partition.`, 'err')
      ctx.log('pa', `${o.lost} writes acknowledged since t=0 exist only on primary A`, 'warn')
    }
  }
  const elect: Step = (ctx) => {
    if (!o.detected) {
      ctx.emit({ hops: ['app', 'pa'], color: COLORS.request, tag: 'SET driver:42', back: true, backColor: COLORS.hit, backTag: 'OK' })
      ctx.log('a1', 'no election: primary A is not in FAIL state', 'info')
      return
    }
    if (!o.failover) {
      ctx.emit({ hops: ['app', 'pa'], color: COLORS.request, tag: 'SET driver:42', dropAt: 1, dropTag: 'CLUSTERDOWN' })
      ctx.log('bc', 'Cluster is currently down: At least one hash slot is not served by any available node.', 'err')
      ctx.log('bc', 'no replica of A: every shard answers -CLUSTERDOWN The cluster is down', 'err')
      return
    }
    ctx.emit({ hops: ['a1', 'bc'], color: COLORS.request, tag: 'FAILOVER_AUTH_REQUEST', back: true, backColor: COLORS.hit, backTag: 'FAILOVER_AUTH_ACK x2' })
    ctx.log('a1', `Start of election delayed for ${o.delayMs} to ${2 * o.delayMs} milliseconds (rank #0), or none once every replica sees A FAIL`, 'info')
    if (s.replicas > 1) ctx.log('a2', `rank #1: would start ${2 * o.delayMs} ms later, so replica-a1 asks first`, 'info')
    ctx.log('a1', `t=${o.promotedAt}  Failover election won: I'm the new primary.`, 'ok')
  }
  const after: Step = (ctx) => {
    if (o.failover) {
      if (s.fault === 'crash') {
        ctx.emit({ hops: ['app', 'a1'], color: COLORS.request, tag: 'SET driver:42', back: true, backColor: COLORS.hit, backTag: 'OK' })
        ctx.log('app', `t=${o.promotedAt}  writes go to replica-a1, the new primary: ${o.failing} s of failed writes`, 'ok')
      } else {
        ctx.emit({ hops: ['app', 'a1'], color: COLORS.request, tag: 'SET driver:42', back: true, backColor: COLORS.hit, backTag: 'OK, after the cut heals', delay: 0.2 })
        ctx.emit({ hops: ['a1', 'pa'], color: COLORS.sync, tag: 'higher configEpoch', delay: 0.4 })
        ctx.log('pa', `t=${o.cut}  the cut heals; A sees a newer configEpoch and becomes a replica of replica-a1`, 'warn')
        ctx.log('app', `${o.lost} acknowledged writes lost${o.unneeded ? ' to a failover the 4 s cut did not need' : ''}`, 'err')
      }
      if (s.replicas > 1) ctx.emit({ hops: ['a1', 'a2'], color: COLORS.sync, tag: 'replication stream', delay: 0.6 })
    } else if (o.detected) {
      ctx.emit({ hops: ['app', 'pa'], color: COLORS.request, tag: 'SET driver:42', dropAt: 1, dropTag: 'CLUSTERDOWN' })
      ctx.log('app', s.fault === 'crash' ? 'writes wait until primary A returns' : `writes refused until the cut heals at ${o.cut} s`, 'err')
    } else {
      ctx.emit({ hops: ['app', 'pa'], color: COLORS.request, tag: 'SET driver:42', back: true, backColor: COLORS.hit, backTag: 'OK' })
      ctx.log('app', 'no failover, nothing lost', 'ok')
    }
  }
  return [normal, fault, detect, elect, after, () => {}]
}

/** One step of the fault and the failover per cycle, then a pause before it repeats. */
export function vkfailCycle(round: number, ctx: SimContext) {
  const steps = vkfailSteps(vkfailParams(ctx.params))
  const i = round % steps.length
  steps[i](ctx)
  return i === steps.length - 1 ? 2 : 1.6
}

export function vkfailStats(ctx: SimContext): Stat[] {
  const s = vkfailParams(ctx.params)
  const o = vkfailOutcome(s)
  const failover = o.failover
    ? `replica-a1 promoted at ${o.promotedAt} s`
    : o.detected ? 'none: no replica' : `none: cut healed first`
  return [
    { node: 'app', label: 'Writes lost', value: String(o.lost), num: o.lost, tone: o.lost ? 'bad' : 'good' },
    o.failing === null
      ? { node: 'app', label: 'Writes failing, worst case', value: 'until A returns', tone: 'bad' }
      : { node: 'app', label: 'Writes failing, worst case', value: `${o.failing} s`, num: o.failing, tone: o.failing ? 'neutral' : 'good' },
    { node: 'pa', label: 'Primary A', value: s.fault === 'crash' ? 'crashed at 0 s' : o.refusesAt !== null ? `refuses writes at ${o.refusesAt} s` : 'kept serving' , tone: s.fault === 'crash' || o.refusesAt !== null ? 'bad' : 'good' },
    { node: 'bc', label: 'Marked FAIL at', value: o.failAt === null ? 'never' : `${o.failAt} s`, num: o.failAt ?? undefined },
    { node: 'bc', label: 'Cluster state', value: o.clusterDown ? 'fail: slots not served' : 'ok', tone: o.clusterDown ? 'bad' : 'good', failure: o.clusterDown ? 'A hash slot range has no primary' : undefined },
    { node: 'a1', label: 'Failover', value: failover, tone: o.failover ? (o.unneeded ? 'bad' : 'good') : o.detected ? 'bad' : 'neutral' },
    { node: 'a1', label: 'Election delay, worst case', value: `${o.election} s`, num: o.election },
    { node: 'a2', label: 'Rank of replica-a2', value: o.rank2 === null ? 'no replica-a2' : `1: asks ${(2 * o.delayMs) / 1000} s later` },
    { node: 'a2', label: 'Replica data age limit', value: `${o.dataAgeLimit} s`, num: o.dataAgeLimit },
  ]
}

export function vkfailConfig(ctx: SimContext): ConfigFile[] {
  const s = vkfailParams(ctx.params)
  const o = vkfailOutcome(s)
  return [{
    node: 'bc',
    path: 'valkey.conf (every node)',
    text: [
      'cluster-enabled yes',
      `cluster-node-timeout ${s.timeout * 1000}`,
      'cluster-replica-validity-factor 10',
      'repl-ping-replica-period 10',
      'cluster-require-full-coverage yes',
      'cluster-migration-barrier 1',
    ].join('\n'),
  }, {
    node: 'app',
    path: 'this example',
    text: [
      `fault: ${faultName[s.fault]}${s.fault === 'crash' ? '' : `, primary A and the app on the minority side for ${o.cut} s`}`,
      `replicas of primary A: ${s.replicas}`,
      `writes to A's slots: ${VKFAIL_RATE} a second`,
      o.detected ? `A flagged FAIL at ${s.timeout} s` : `cut of ${o.cut} s is not longer than ${s.timeout} s: no FAIL`,
      o.failover ? `replica-a1 (rank 0) promoted by ${o.promotedAt} s, worst case` : 'no promotion',
    ].join('\n'),
  }]
}
