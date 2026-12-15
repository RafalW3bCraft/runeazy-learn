import type { Params } from '../../types'
import type { ConfigFile, SimContext, Stat } from '../types'
import { COLORS, p } from '../types'

// ── The cluster bus and gossip in Valkey cluster mode: heartbeats, gossip sections, failure reports and epochs ──
//
// What the sources say (read 2026-12-15).
// Valkey Cluster specification (valkey.io/topics/cluster-spec): every node listens on a cluster bus port, by default
// the client port + 10000. Nodes exchange PING and PONG packets ("heartbeat packets"); a node pings a few random nodes
// every second, and also every node it has not heard from in half the NODE_TIMEOUT. Worked example: 100 nodes with a
// 60 s node timeout send 99 pings every 30 s each, 3.3 a second, 330 a second in the whole cluster. Each heartbeat has
// a common header (node ID, currentEpoch, configEpoch, flags, a bitmap of the 16384 hash slots, ports, state) and a
// gossip section about a few random nodes, proportional to the cluster size. A node flags another PFAIL when a ping
// has been pending for longer than NODE_TIMEOUT; PFAIL becomes FAIL when a majority of primaries signalled PFAIL or
// FAIL within NODE_TIMEOUT * 2 (FAIL_REPORT_VALIDITY_MULT), and the node that sees it broadcasts a FAIL message. If
// only a minority flags a node, no replica is promoted. A replica that wins votes from a majority of primaries is
// promoted; it first increments its currentEpoch; a primary votes once per epoch (lastVoteEpoch). The suggested
// maximum cluster size is on the order of 1000 nodes.
// Source, valkey-io/valkey tag 9.2.2:
//  - src/cluster_legacy.h: CLUSTER_PORT_INCR 10000; CLUSTER_FAIL_REPORT_VALIDITY_MULT 2; the clusterMsg header puts
//    its data union at offset 2256 (static_assert), myslots is CLUSTER_SLOTS / 8 = 2048 bytes; one
//    clusterMsgDataGossip entry is a 40-byte name, ping_sent, pong_received, a 46-byte IP and five uint16 = 104 bytes.
//  - src/cluster_legacy.c clusterSendPing: wanted = nodes * cluster_message_gossip_perc / 100 (default 10, a hidden
//    config in config.c), at least 3, at most nodes - 2; plus every node in PFAIL ("so that failure reports are faster
//    to propagate"). clusterCron: one random node every second (the oldest PONG of 5 random picks), and any node whose
//    PONG is older than cluster_ping_interval, which defaults to node_timeout / 2 (cluster-ping-interval 0, hidden).
//    clusterProcessGossipSection adds a failure report only when the sender is a voting primary (a primary with
//    slots); markNodeAsFailingIfNeeded needs size / 2 + 1 reports, counting itself if it is a voting primary, then
//    logs "Marking node ... as failing (quorum reached)." and calls clusterSendFail. clusterHandleReplicaFailover:
//    delay = min(node_timeout / 30, 500) ms; auth time = now + delay + random % delay + replica rank * 2 * delay +
//    failed-primary rank * delay, and the best ranked replica (rank 0, failed-primary rank 0) starts at once;
//    currentEpoch++ then FAILOVER_AUTH_REQUEST; won with size / 2 + 1 votes. clusterUpdateState: fewer than
//    size / 2 + 1 reachable primaries is "I am part of a minority partition."
//  - valkey.conf: cluster-node-timeout 15000; cluster-port 0 (command port + 10000); cluster-require-full-coverage yes.
//
// The story: a cluster of N nodes, N / 2 primaries with one replica each. Primary P1 has replica R1. The fault is a
// crash of P1; P1 unreachable from one other primary only (a broken link); or P1 and P2 crashing at the same moment.
// Simplifications, all this example's: in steady state every node pings each other node once per half node timeout,
// or once a second if that is more often, and every ping gets a PONG; message size is the fixed header plus 104 bytes
// per gossip entry, without ping extensions (hostname, shard id and others) or TCP overhead; every primary that cannot
// reach P1 flags it PFAIL at exactly the node timeout; a failure report then reaches the node that counts the majority
// within half the node timeout, the worst case of the periodic pings, so FAIL is taken at 1.5 x the timeout; the vote
// round trip is not counted, so the first replica is promoted at FAIL and the second waits its worst case,
// 3 x min(timeout / 30, 500 ms). Slots are spread evenly. The epoch the cluster starts at (6) is this example's.

export type VkgossipFault = 'none' | 'crash' | 'partial' | 'two'
export interface VkgossipSetup { nodes: number; timeout: number; fault: VkgossipFault }

/** offsetof(clusterMsg, data) in cluster_legacy.h (9.2.2): the header every PING and PONG carries. */
export const VKGOSSIP_HEADER = 2256
/** sizeof(clusterMsgDataGossip): 40 + 4 + 4 + 46 + 5 x 2 bytes. */
export const VKGOSSIP_ENTRY = 104
export const VKGOSSIP_SLOTS = 16384
/** This example's starting currentEpoch. */
export const VKGOSSIP_EPOCH = 6

export function vkgossipParams(params: Params): VkgossipSetup {
  const f = String(p(params, 'fault', 'crash'))
  const nodes = Math.max(6, Math.round(Number(p(params, 'nodes', 6)) / 2) * 2)
  return {
    nodes,
    timeout: Math.max(1, Number(p(params, 'timeout', 15))),
    fault: (f === 'none' || f === 'partial' || f === 'two' ? f : 'crash') as VkgossipFault,
  }
}

const r1 = (x: number) => Math.round(x * 10) / 10

export function vkgossipOutcome(s: VkgossipSetup) {
  const n = s.nodes
  const t = s.timeout
  const primaries = n / 2
  const needed = Math.floor(primaries / 2) + 1
  // Heartbeats: a random node every second, and every node not heard from in half the node timeout.
  const perNode = Math.max(1, (n - 1) / (t / 2))
  const pings = Math.round(n * perNode)
  const entries = Math.min(n - 2, Math.max(3, Math.floor((n * 10) / 100)))
  const bytes = VKGOSSIP_HEADER + VKGOSSIP_ENTRY * entries
  // Each node receives perNode PINGs and perNode PONGs a second.
  const busKb = (2 * perNode * bytes) / 1000
  const gossipPerNode = Math.round(2 * perNode * entries)
  const failed = s.fault === 'crash' ? 1 : s.fault === 'two' ? 2 : 0
  // Voting primaries that report P1 as PFAIL.
  const reports = s.fault === 'none' ? 0 : s.fault === 'partial' ? 1 : primaries - failed
  const detected = failed > 0 && reports >= needed
  const pfailAt = s.fault === 'none' ? null : t
  const failBy = detected ? r1(1.5 * t) : null
  const votes = detected ? primaries - failed : 0
  const delayS = Math.min((t * 1000) / 30, 500) / 1000
  const promotedBy = detected ? r1(1.5 * t) : null
  const secondBy = detected && failed === 2 ? r1(1.5 * t + 3 * delayS) : null
  const epoch = VKGOSSIP_EPOCH + (detected ? failed : 0)
  const down = failed === 2 && !detected
  const unserved = down ? Math.round((VKGOSSIP_SLOTS * 2) / primaries) : 0
  return {
    ...s,
    primaries,
    needed,
    perNode: r1(perNode),
    pings,
    entries,
    bytes,
    busKb: busKb < 10 ? r1(busKb) : Math.round(busKb),
    gossipPerNode,
    failed,
    reports,
    detected,
    pfailAt,
    failBy,
    votes,
    promotedBy,
    secondBy,
    epoch,
    down,
    unserved,
    validity: 2 * t,
    delayMs: Math.round(delayS * 1000),
  }
}

const faultName: Record<VkgossipFault, string> = {
  none: 'no fault',
  crash: 'primary P1 crashes',
  partial: 'P1 unreachable from one primary only',
  two: 'P1 and P2 crash at once',
}

type Step = (ctx: SimContext) => void

function vkgossipSteps(s: VkgossipSetup): Step[] {
  const o = vkgossipOutcome(s)
  const heartbeat: Step = (ctx) => {
    ctx.emit({ hops: ['peers', 'p1'], color: COLORS.sync, tag: `PING + ${o.entries} gossip`, back: true, backColor: COLORS.hit, backTag: 'PONG' })
    ctx.emit({ hops: ['bus', 'peers'], color: COLORS.sync, tag: 'PING', back: true, backColor: COLORS.hit, backTag: 'PONG', delay: 0.3 })
    ctx.emit({ hops: ['app', 'p1'], color: COLORS.request, tag: 'SET user:42', back: true, backColor: COLORS.hit, backTag: 'OK', delay: 0.5 })
    ctx.log('bus', `${s.nodes} nodes, ${o.primaries} primaries: ${o.pings} pings a second in the cluster`, 'info')
    ctx.log('bus', `each heartbeat: ${VKGOSSIP_HEADER}-byte header + ${o.entries} gossip entries x ${VKGOSSIP_ENTRY} bytes`, 'info')
  }
  const fault: Step = (ctx) => {
    if (s.fault === 'none') {
      ctx.emit({ hops: ['peers', 'p1'], color: COLORS.sync, tag: 'PING', back: true, backColor: COLORS.hit, backTag: 'PONG' })
      ctx.log('peers', 'every ping answered: no PFAIL, no failure reports', 'ok')
      return
    }
    if (s.fault === 'partial') {
      ctx.emit({ hops: ['peers', 'p1'], color: COLORS.request, tag: 'PING from P2', dropAt: 0.5, dropTag: 'link broken' })
      ctx.emit({ hops: ['app', 'p1'], color: COLORS.request, tag: 'SET user:42', back: true, backColor: COLORS.hit, backTag: 'OK', delay: 0.3 })
      ctx.log('peers', 't=0  P2 loses its link to P1; every other node still reaches P1', 'warn')
      return
    }
    ctx.emit({ hops: ['peers', 'p1'], color: COLORS.request, tag: 'PING', dropAt: 1, dropTag: 'no PONG' })
    ctx.emit({ hops: ['app', 'p1'], color: COLORS.request, tag: 'SET user:42', dropAt: 1, dropTag: 'connection refused', delay: 0.3 })
    ctx.log('p1', `t=0  ${faultName[s.fault]}`, 'err')
  }
  const pfail: Step = (ctx) => {
    if (o.pfailAt === null) {
      ctx.emit({ hops: ['bus', 'peers'], color: COLORS.sync, tag: 'PING', back: true, backColor: COLORS.hit, backTag: 'PONG' })
      ctx.log('peers', 'nothing to report', 'info')
      return
    }
    ctx.emit({ hops: ['peers', 'bus'], color: COLORS.miss, tag: 'gossip: P1 PFAIL' })
    ctx.emit({ hops: ['peers', 'p1'], color: COLORS.request, tag: 'PING', dropAt: 1, dropTag: `pending > ${s.timeout} s`, delay: 0.3 })
    ctx.log('peers', `t=${s.timeout}  ping pending longer than cluster-node-timeout: P1 flagged PFAIL`, 'warn')
    ctx.log('peers', `failure reports for P1: ${o.reports} of the ${o.needed} needed (a majority of ${o.primaries} primaries)`, o.reports >= o.needed ? 'info' : 'warn')
  }
  const fail: Step = (ctx) => {
    if (!o.detected) {
      if (o.down) {
        ctx.emit({ hops: ['app', 'peers'], color: COLORS.request, tag: 'GET user:7', back: true, backColor: COLORS.error, backTag: 'CLUSTERDOWN' })
        ctx.log('peers', 'Cluster state changed: fail. I am part of a minority partition.', 'err')
        ctx.log('app', `${o.unserved} hash slots have no reachable primary; no replica may be elected`, 'err')
      } else {
        ctx.emit({ hops: ['app', 'p1'], color: COLORS.request, tag: 'SET user:42', back: true, backColor: COLORS.hit, backTag: 'OK' })
        ctx.log('peers', s.fault === 'none' ? 'P1 is healthy' : 'one report is no majority: P1 is never marked FAIL', 'ok')
      }
      return
    }
    ctx.emit({ hops: ['peers', 'r1'], color: COLORS.error, tag: 'FAIL P1' })
    ctx.emit({ hops: ['peers', 'bus'], color: COLORS.error, tag: 'FAIL P1', delay: 0.2 })
    ctx.log('peers', `by t=${o.failBy}  Marking node P1 as failing (quorum reached).`, 'warn')
  }
  const elect: Step = (ctx) => {
    if (!o.detected) {
      ctx.emit({ hops: ['bus', 'peers'], color: COLORS.sync, tag: 'PING', back: true, backColor: COLORS.hit, backTag: 'PONG' })
      ctx.log('r1', 'no election: P1 is not in FAIL state', 'info')
      return
    }
    ctx.emit({ hops: ['r1', 'peers'], color: COLORS.request, tag: `FAILOVER_AUTH_REQUEST e${VKGOSSIP_EPOCH + 1}`, back: true, backColor: COLORS.hit, backTag: `FAILOVER_AUTH_ACK x${o.votes}` })
    ctx.log('r1', `Starting a failover election for epoch ${VKGOSSIP_EPOCH + 1}`, 'info')
    ctx.log('r1', `Failover election won: I'm the new primary. (${o.votes} votes, ${o.needed} needed)`, 'ok')
    if (o.secondBy !== null) ctx.log('peers', `P2's replica waits its failed-primary rank, then wins epoch ${VKGOSSIP_EPOCH + 2} by ${o.secondBy} s`, 'ok')
  }
  const after: Step = (ctx) => {
    if (o.detected) {
      ctx.emit({ hops: ['app', 'r1'], color: COLORS.request, tag: 'SET user:42', back: true, backColor: COLORS.hit, backTag: 'OK' })
      ctx.emit({ hops: ['r1', 'bus'], color: COLORS.sync, tag: `PONG, configEpoch ${VKGOSSIP_EPOCH + 1}`, delay: 0.3 })
      ctx.log('app', `cluster_state:ok; currentEpoch ${o.epoch}`, 'ok')
    } else if (o.down) {
      ctx.emit({ hops: ['app', 'peers'], color: COLORS.request, tag: 'SET user:9', dropAt: 1, dropTag: 'CLUSTERDOWN' })
      ctx.log('app', 'the cluster waits for P1 or P2 to come back', 'err')
    } else {
      ctx.emit({ hops: ['app', 'p1'], color: COLORS.request, tag: 'SET user:42', back: true, backColor: COLORS.hit, backTag: 'OK' })
      ctx.log('app', 'P1 keeps serving its slots', 'ok')
    }
  }
  return [heartbeat, fault, pfail, fail, elect, after, () => {}]
}

/** One step of the story per cycle, then a pause before it repeats. */
export function vkgossipCycle(round: number, ctx: SimContext) {
  const steps = vkgossipSteps(vkgossipParams(ctx.params))
  const i = round % steps.length
  steps[i](ctx)
  return i === steps.length - 1 ? 2 : 1.6
}

export function vkgossipStats(ctx: SimContext): Stat[] {
  const s = vkgossipParams(ctx.params)
  const o = vkgossipOutcome(s)
  const p1 = s.fault === 'crash' ? 'crashed' : s.fault === 'two' ? 'crashed, with P2' : s.fault === 'partial' ? 'serving; P2 cannot reach it' : 'serving'
  const failover = o.detected
    ? o.secondBy !== null ? `R1 by ${o.promotedBy} s, P2's by ${o.secondBy} s` : `R1 promoted by ${o.promotedBy} s`
    : o.failed ? 'none: no majority' : 'none needed'
  const state = o.down ? 'fail: minority' : 'ok'
  return [
    { node: 'app', label: 'Cluster state', value: state, tone: o.down ? 'bad' : 'good', failure: o.down ? 'No majority of primaries is reachable' : undefined },
    { node: 'app', label: 'Slots unserved', value: String(o.unserved), num: o.unserved, tone: o.unserved ? 'bad' : 'good' },
    { node: 'p1', label: 'Primary P1', value: p1, tone: o.failed ? 'bad' : 'good' },
    { node: 'p1', label: 'PFAIL at', value: o.pfailAt === null ? 'not flagged' : `${o.pfailAt} s`, num: o.pfailAt ?? undefined },
    { node: 'peers', label: 'Failure reports', value: s.fault === 'none' ? '0' : `${o.reports} of ${o.needed} needed`, num: o.reports, tone: s.fault === 'none' ? 'neutral' : o.reports >= o.needed ? 'good' : 'bad' },
    o.failBy === null
      ? { node: 'peers', label: 'FAIL by, worst case', value: 'never' }
      : { node: 'peers', label: 'FAIL by, worst case', value: `${o.failBy} s`, num: o.failBy },
    { node: 'peers', label: 'Votes for R1', value: o.detected ? `${o.votes} of ${o.needed} needed` : '0', num: o.votes },
    { node: 'r1', label: 'Failover', value: failover, tone: o.detected ? 'good' : o.failed ? 'bad' : 'neutral' },
    { node: 'r1', label: 'Cluster epoch', value: String(o.epoch), num: o.epoch },
    { node: 'bus', label: 'Pings per second', value: String(o.pings), num: o.pings },
    { node: 'bus', label: 'Gossip entries per ping', value: String(o.entries), num: o.entries },
    { node: 'bus', label: 'Gossip read per node', value: `${o.gossipPerNode}/s`, num: o.gossipPerNode, tone: o.gossipPerNode > 1000 ? 'bad' : 'neutral' },
    { node: 'bus', label: 'Bus traffic per node', value: `${o.busKb} KB/s`, num: o.busKb },
  ]
}

export function vkgossipConfig(ctx: SimContext): ConfigFile[] {
  const s = vkgossipParams(ctx.params)
  const o = vkgossipOutcome(s)
  return [{
    node: 'bus',
    path: 'valkey.conf (every node)',
    text: [
      'cluster-enabled yes',
      'cluster-port 0            # client port + 10000',
      `cluster-node-timeout ${s.timeout * 1000}`,
      'cluster-require-full-coverage yes',
    ].join('\n'),
  }, {
    node: 'peers',
    path: 'this example',
    text: [
      `${s.nodes} nodes: ${o.primaries} primaries, one replica each`,
      `fault: ${faultName[s.fault]}`,
      `each node pings ${o.perNode} nodes a second; ${o.pings} in the cluster`,
      `heartbeat: ${o.bytes} bytes (${o.entries} gossip entries)`,
      `FAIL needs ${o.needed} of ${o.primaries} primaries within ${o.validity} s`,
    ].join('\n'),
  }]
}
