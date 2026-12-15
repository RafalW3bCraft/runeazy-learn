import type { Params } from '../../types'
import type { ConfigFile, SimContext, Stat } from '../types'
import { COLORS, p } from '../types'

// ── Replicas and Sentinel from the client's side: a partitioned primary, min-replicas-to-write, and discovery ──
//
// Valkey docs, High availability with Valkey Sentinel (valkey.io/topics/sentinel), "Example 2: basic setup with three
// boxes": three boxes, each running a Valkey process and a Sentinel, quorum 2. If a partition isolates the old primary
// M1, the replica R2 is promoted, but clients like C1 on the old primary's side "may continue to write data to the old
// primary. This data will be lost forever since when the partition will heal, the primary will be reconfigured as a
// replica of the new primary, discarding its data set." Mitigation: min-replicas-to-write 1 and min-replicas-max-lag 10:
// a primary "will stop accepting writes if it can't write to at least 1 replica", so the old primary "will become
// unavailable after 10 seconds"; and "if the two replicas are down, the primary will stop accepting writes. It's a trade
// off." "Consistency under partitions": a Sentinel in the minority partition keeps the old configuration until the
// partition heals; the merge function is "last failover wins". Sentinel never fails over in the minority partition
// (failover needs the votes of a majority of Sentinels).
// Valkey docs, Replication, "Allow writes only with N attached replicas": replicas ping the primary every second; if
// the conditions are not met the primary replies with an error. valkey.conf (9.2.2): min-replicas-to-write is 0 by
// default (feature disabled), min-replicas-max-lag 10; the lag is counted from the last ping received from the replica.
// src/replication.c (9.2.2) refreshGoodReplicasCount: a replica is good when it is ONLINE and its lag <= max lag;
// src/server.c (9.2.2) processCommand rejects a write with "-NOREPLICAS Not enough good replicas to write." when
// checkGoodReplicasStatus fails; replica-read-only yes (default) makes a replica answer writes with
// "-READONLY You can't write against a read only replica.".
// Valkey docs, Sentinel clients guidelines: a client takes a list of Sentinels and a service name, asks
// SENTINEL get-master-addr-by-name, checks ROLE, and resolves the address again on every reconnection; Sentinel sends
// CLIENT KILL TYPE normal after it reconfigures an instance (src/sentinel.c sentinelSendReplicaOf, 9.2.2), which forces
// clients to resolve again. sentinel.conf (9.2.2): sentinel down-after-milliseconds mymaster 30000.
//
// The story, this example's: three boxes as in Example 2 (Valkey 1 primary, Valkey 2 and 3 replicas, one Sentinel on
// each, quorum 2), two app servers each sending 100 writes a second for 90 s. The fault lasts from t = 0 to t = 60 s:
// either a partition that leaves Valkey 1, Sentinel 1 and app server 1 on one side and everything else on the other, or
// replica Valkey 3 down. All three instances carry the same min-replicas-to-write (0, 1 or 2) with min-replicas-max-lag
// 10. Simplifications, all this example's: time moves in whole seconds; a cut-off replica stops counting as good 10 s
// after the cut (the last ping just before t = 0); Sentinels 2 and 3 promote Valkey 2 at t = 31 s
// (down-after-milliseconds 30000 plus 1 s for the vote and REPLICAOF NO ONE); Valkey 3 follows Valkey 2 at once; when the
// partition heals at 60 s Valkey 1 is demoted, resynchronised and good again within that second; a client that asks
// Sentinel reconnects within the same second; a pinned client keeps the first primary's address for ever. A write
// that is not accepted is counted once (no retries). Retries, WAIT, replica reads and the election itself (lesson 315)
// are not modelled.

export type VksentFault = 'none' | 'partition' | 'replica'
export interface VksentSetup { fault: VksentFault; minrep: number; discover: boolean }

/** This example's: writes a second from each app server. */
export const VKSENT_RATE = 100
/** This example's: the fault lasts from t = 0 until t = 60 s. */
export const VKSENT_HEAL = 60
/** sentinel.conf down-after-milliseconds 30000, plus 1 s this example takes for the vote and the promotion. */
export const VKSENT_PROMOTED = 31
/** valkey.conf default min-replicas-max-lag 10. */
export const VKSENT_LAG = 10
/** This example's: the run lasts 90 s. */
export const VKSENT_END = 90

export function vksentParams(params: Params): VksentSetup {
  const f = String(p(params, 'fault', 'partition'))
  return {
    fault: (f === 'none' || f === 'replica' ? f : 'partition') as VksentFault,
    minrep: Math.max(0, Math.min(2, Math.round(Number(p(params, 'minrep', 0))))),
    discover: Boolean(p(params, 'discover', true)),
  }
}

type Fate = 'kept' | 'lost' | 'noreplicas' | 'readonly' | 'unreachable'
type Node = 'v1' | 'v2' | 'v3'

/** Runs the 90 s second by second and counts what happened to every write of both app servers. */
export function vksentOutcome(s: VksentSetup) {
  const count: Record<Fate, number> = { kept: 0, lost: 0, noreplicas: 0, readonly: 0, unreachable: 0 }
  const byApp = { app1: { ...count }, app2: { ...count } }
  const partition = s.fault === 'partition'
  const cut = (t: number) => s.fault !== 'none' && t < VKSENT_HEAL
  // the primary the majority side (and Sentinel's latest configuration) knows at second t
  const primary = (t: number): Node => (partition && t >= VKSENT_PROMOTED ? 'v2' : 'v1')
  // whether an instance acts as a primary at second t: the cut-off Valkey 1 still does until it is demoted at the heal
  const actsAsPrimary = (n: Node, t: number) => (n === 'v1' ? !(partition && t >= VKSENT_HEAL) : n === 'v2' && partition && t >= VKSENT_PROMOTED)
  // good replicas of an instance acting as primary at second t (lag <= 10 s, ONLINE)
  const good = (n: Node, t: number): number => {
    if (s.fault === 'none') return 2
    if (s.fault === 'replica') return t < VKSENT_LAG || t >= VKSENT_HEAL ? 2 : 1
    if (n === 'v1') return t < VKSENT_LAG ? 2 : 0 // both replicas are on the other side
    return t >= VKSENT_HEAL ? 2 : 1 // the promoted Valkey 2 has Valkey 3, and Valkey 1 after the heal
  }
  const accepts = (n: Node, t: number) => s.minrep === 0 || good(n, t) >= s.minrep
  // where each app server sends its writes at second t
  const target = (app: 'app1' | 'app2', t: number): Node | null => {
    if (!s.discover) return 'v1' // pinned to the first primary's address
    if (!partition) return 'v1'
    if (app === 'app1') return t < VKSENT_HEAL ? 'v1' : 'v2' // Sentinel 1 is stale until the heal
    return t < VKSENT_PROMOTED ? null : 'v2' // no Sentinel on its side reports a primary it can reach
  }
  const reachable = (app: 'app1' | 'app2', n: Node, t: number) => !partition || !cut(t) || (app === 'app1') === (n === 'v1')
  let firstRefusal: number | null = null
  for (let t = 0; t < VKSENT_END; t++) {
    for (const app of ['app1', 'app2'] as const) {
      const n = target(app, t)
      let fate: Fate
      if (n === null || !reachable(app, n, t)) fate = 'unreachable'
      else if (!actsAsPrimary(n, t)) fate = 'readonly'
      else if (!accepts(n, t)) fate = 'noreplicas'
      // a write the old primary took while cut off is discarded when it rejoins as a replica
      else if (partition && n === 'v1' && t < VKSENT_HEAL) fate = 'lost'
      else fate = 'kept'
      if (fate === 'noreplicas' && firstRefusal === null) firstRefusal = t
      count[fate] += VKSENT_RATE
      byApp[app][fate] += VKSENT_RATE
    }
  }
  const total = 2 * VKSENT_RATE * VKSENT_END
  const endTarget = (app: 'app1' | 'app2') => target(app, VKSENT_END - 1)
  const pinnedOnOld = partition && !s.discover ? 2 : 0
  return {
    ...s,
    total,
    kept: count.kept,
    lost: count.lost,
    noreplicas: count.noreplicas,
    readonly: count.readonly,
    unreachable: count.unreachable,
    byApp,
    firstRefusal,
    promotedAt: partition ? VKSENT_PROMOTED : null,
    primaryAtEnd: primary(VKSENT_END - 1),
    v1EndsAs: partition ? 'replica of Valkey 2' : 'primary',
    app1On: endTarget('app1'),
    app2On: endTarget('app2'),
    /** App servers still sending writes to Valkey 1 after it was demoted. */
    onOldPrimary: pinnedOnOld,
    /** Good replicas of Valkey 1 from second 10 to 59. */
    v1GoodDuringFault: good('v1', 30),
  }
}

type Step = (ctx: SimContext) => void
const NAME: Record<Node, string> = { v1: 'Valkey 1', v2: 'Valkey 2', v3: 'Valkey 3' }
const fmt = (n: number) => String(n)

function vksentSteps(s: VksentSetup): Step[] {
  const o = vksentOutcome(s)
  const normal: Step = (ctx) => {
    ctx.emit({ hops: ['app1', 'v1'], color: COLORS.request, tag: 'SET order:1 ...', back: true, backColor: COLORS.hit, backTag: 'OK' })
    ctx.emit({ hops: ['app2', 'v1'], color: COLORS.request, tag: 'SET order:2 ...', back: true, backColor: COLORS.hit, backTag: 'OK', delay: 0.3 })
    ctx.emit({ hops: ['v1', 'v2'], color: COLORS.sync, tag: 'replication stream', back: true, backColor: COLORS.sync, backTag: 'REPLCONF ACK', delay: 0.5 })
    ctx.emit({ hops: ['v1', 'v3'], color: COLORS.sync, tag: 'replication stream', back: true, backColor: COLORS.sync, backTag: 'REPLCONF ACK', delay: 0.6 })
    ctx.log('v1', `t=0  primary of gitlab-redis, 2 good replicas; min-replicas-to-write ${s.minrep}${s.minrep ? '' : ' (disabled)'}`, 'info')
  }
  if (s.fault === 'none') {
    const quiet: Step = (ctx) => {
      normal(ctx)
      ctx.log('v1', `no fault: ${fmt(o.kept)} of ${fmt(o.total)} writes kept`, 'ok')
    }
    return [normal, quiet, normal, quiet]
  }
  if (s.fault === 'replica') {
    const down: Step = (ctx) => {
      ctx.emit({ hops: ['v1', 'v3'], color: COLORS.sync, tag: 'replication stream', dropAt: 0.5, dropTag: 'Valkey 3 down' })
      ctx.emit({ hops: ['app1', 'v1'], color: COLORS.request, tag: 'SET order:1 ...', back: true, backColor: COLORS.hit, backTag: 'OK', delay: 0.3 })
      ctx.log('v3', 't=0  Valkey 3 goes down for 60 s; Valkey 2 still acknowledges every second', 'warn')
    }
    const lag: Step = (ctx) => {
      if (s.minrep >= 2) {
        ctx.emit({ hops: ['app1', 'v1'], color: COLORS.request, tag: 'SET order:1 ...', back: true, backColor: COLORS.error, backTag: '-NOREPLICAS' })
        ctx.emit({ hops: ['app2', 'v1'], color: COLORS.request, tag: 'SET order:2 ...', back: true, backColor: COLORS.error, backTag: '-NOREPLICAS', delay: 0.3 })
        ctx.log('v1', `t=${VKSENT_LAG}  only 1 good replica, min-replicas-to-write 2: every write refused until 60 s`, 'err')
      } else {
        ctx.emit({ hops: ['app2', 'v1'], color: COLORS.request, tag: 'SET order:2 ...', back: true, backColor: COLORS.hit, backTag: 'OK' })
        ctx.emit({ hops: ['v1', 'v2'], color: COLORS.sync, tag: 'replication stream', back: true, backColor: COLORS.sync, backTag: 'REPLCONF ACK', delay: 0.4 })
        ctx.log('v1', `t=${VKSENT_LAG}  1 good replica is enough for min-replicas-to-write ${s.minrep}`, 'ok')
      }
    }
    const back: Step = (ctx) => {
      ctx.emit({ hops: ['v1', 'v3'], color: COLORS.sync, tag: 'PSYNC: catch up', back: true, backColor: COLORS.sync, backTag: 'REPLCONF ACK' })
      ctx.log('v3', `t=${VKSENT_HEAL}  Valkey 3 is back and catches up`, 'ok')
      ctx.log('v1', `${fmt(o.kept)} writes kept, ${fmt(o.noreplicas)} refused with NOREPLICAS, none lost`, o.noreplicas ? 'err' : 'ok')
    }
    return [normal, down, lag, back]
  }
  const split: Step = (ctx) => {
    ctx.emit({ hops: ['v1', 'v2'], color: COLORS.sync, tag: 'replication stream', dropAt: 0.5, dropTag: 'partition' })
    ctx.emit({ hops: ['app2', 'v1'], color: COLORS.request, tag: 'SET order:2 ...', dropAt: 0.5, dropTag: 'timeout', delay: 0.2 })
    ctx.emit({ hops: ['app1', 'v1'], color: COLORS.request, tag: 'SET order:1 ...', back: true, backColor: COLORS.hit, backTag: 'OK', delay: 0.4 })
    ctx.log('v1', 't=0  partition: Valkey 1, Sentinel 1 and app server 1 are cut off from the rest', 'warn')
    ctx.log('app1', 'app server 1 still reaches Valkey 1: OK, OK, OK', 'info')
  }
  const lag: Step = (ctx) => {
    if (s.minrep >= 1) {
      ctx.emit({ hops: ['app1', 'v1'], color: COLORS.request, tag: 'SET order:1 ...', back: true, backColor: COLORS.error, backTag: '-NOREPLICAS' })
      ctx.log('v1', `t=${VKSENT_LAG}  no replica acknowledged for 10 s: writes refused with NOREPLICAS`, 'warn')
    } else {
      ctx.emit({ hops: ['app1', 'v1'], color: COLORS.request, tag: 'SET order:1 ...', back: true, backColor: COLORS.hit, backTag: 'OK' })
      ctx.log('v1', `t=${VKSENT_LAG}  min-replicas-to-write 0: Valkey 1 keeps answering OK with no replica`, 'err')
    }
  }
  const promote: Step = (ctx) => {
    ctx.emit({ hops: ['v2', 'v3'], color: COLORS.sync, tag: 'replication stream', back: true, backColor: COLORS.sync, backTag: 'REPLCONF ACK' })
    ctx.log('v2', `t=${VKSENT_PROMOTED}  Sentinels 2 and 3 promote Valkey 2; Valkey 3 follows it`, 'warn')
    if (s.discover) {
      ctx.emit({ hops: ['app2', 'v2'], color: COLORS.request, tag: 'SENTINEL get-master-addr-by-name', back: true, backColor: COLORS.hit, backTag: 'Valkey 2:6379', delay: 0.3 })
      const ok = s.minrep <= 1
      ctx.emit({ hops: ['app2', 'v2'], color: COLORS.request, tag: 'SET order:2 ...', back: true, backColor: ok ? COLORS.hit : COLORS.error, backTag: ok ? 'OK' : '-NOREPLICAS', delay: 0.7 })
      ctx.log('app2', ok ? 'app server 2 asked Sentinel and now writes to Valkey 2' : 'Valkey 2 has 1 good replica, min-replicas-to-write 2: refused', ok ? 'ok' : 'err')
    } else {
      ctx.emit({ hops: ['app2', 'v1'], color: COLORS.request, tag: 'SET order:2 ...', dropAt: 0.5, dropTag: 'timeout', delay: 0.3 })
      ctx.log('app2', 'app server 2 is pinned to Valkey 1 and still times out', 'err')
    }
  }
  const heal: Step = (ctx) => {
    ctx.emit({ hops: ['v2', 'v1'], color: COLORS.sync, tag: 'full resync from Valkey 2', back: true, backColor: COLORS.sync, backTag: 'REPLCONF ACK', delay: 0.3 })
    ctx.log('v1', `t=${VKSENT_HEAL}  heal: Sentinel sends REPLICAOF Valkey 2 and CLIENT KILL TYPE normal`, 'warn')
    ctx.log('v1', `Valkey 1 discards its data set: ${fmt(o.lost)} acknowledged writes lost`, o.lost ? 'err' : 'ok')
    if (s.discover) {
      ctx.emit({ hops: ['app1', 'v1'], color: COLORS.request, tag: 'SENTINEL get-master-addr-by-name', back: true, backColor: COLORS.hit, backTag: 'Valkey 2:6379', delay: 0.5 })
      ctx.emit({ hops: ['app1', 'v2'], color: COLORS.request, tag: 'SET order:1 ...', back: true, backColor: COLORS.hit, backTag: 'OK', delay: 0.8 })
      ctx.log('app1', 'disconnected, asked Sentinel 1 again: now writes to Valkey 2', 'ok')
    } else {
      ctx.emit({ hops: ['app1', 'v1'], color: COLORS.request, tag: 'SET order:1 ...', back: true, backColor: COLORS.error, backTag: '-READONLY', delay: 0.5 })
      ctx.emit({ hops: ['app2', 'v1'], color: COLORS.request, tag: 'SET order:2 ...', back: true, backColor: COLORS.error, backTag: '-READONLY', delay: 0.7 })
      ctx.log('app1', 'pinned to Valkey 1, now a replica: READONLY for every write', 'err')
    }
  }
  const sum: Step = (ctx) => {
    ctx.log('v2', `${fmt(o.kept)} kept, ${fmt(o.lost)} lost, ${fmt(o.noreplicas)} NOREPLICAS, ${fmt(o.readonly)} READONLY, ${fmt(o.unreachable)} timed out`, o.lost ? 'err' : 'info')
  }
  return [normal, split, lag, promote, heal, sum]
}

/** One step of the story per cycle, then a pause before it repeats. */
export function vksentCycle(round: number, ctx: SimContext) {
  const steps = vksentSteps(vksentParams(ctx.params))
  const i = round % steps.length
  steps[i](ctx)
  return i === steps.length - 1 ? 2 : 1.6
}

export function vksentStats(ctx: SimContext): Stat[] {
  const s = vksentParams(ctx.params)
  const o = vksentOutcome(s)
  const v3 = s.fault === 'none' ? 'replica of Valkey 1' : s.fault === 'replica' ? 'down 0 to 60 s' : 'replica of Valkey 2 from 31 s'
  return [
    { node: 'v1', label: 'Writes lost', value: fmt(o.lost), num: o.lost, tone: o.lost ? 'bad' : 'good', failure: o.lost ? 'Acknowledged writes discarded' : undefined },
    { node: 'v1', label: 'Refused with NOREPLICAS', value: fmt(o.noreplicas), num: o.noreplicas, tone: o.noreplicas ? 'bad' : 'good' },
    { node: 'v1', label: 'Valkey 1 ends as', value: o.v1EndsAs, tone: s.fault === 'partition' ? 'neutral' : 'good' },
    { node: 'v1', label: 'min-replicas-to-write', value: s.minrep ? `${s.minrep}, max lag 10 s` : '0 (disabled)', num: s.minrep },
    { node: 'v2', label: 'Writes kept', value: fmt(o.kept), num: o.kept, tone: o.kept === o.total ? 'good' : 'neutral' },
    { node: 'v2', label: 'Valkey 2 promoted at', value: o.promotedAt === null ? 'no failover' : `${o.promotedAt} s`, num: o.promotedAt ?? undefined },
    { node: 'v2', label: 'Primary at the end', value: NAME[o.primaryAtEnd] },
    { node: 'v3', label: 'Valkey 3 state', value: v3, tone: s.fault === 'replica' ? 'bad' : 'neutral' },
    { node: 'app1', label: 'App 1 writes go to', value: NAME[o.app1On!] },
    { node: 'app1', label: 'READONLY errors', value: fmt(o.readonly), num: o.readonly, tone: o.readonly ? 'bad' : 'good' },
    { node: 'app2', label: 'Timed out, no primary', value: fmt(o.unreachable), num: o.unreachable, tone: o.unreachable ? 'bad' : 'good' },
    { node: 'app2', label: 'Clients on the old primary', value: String(o.onOldPrimary), num: o.onOldPrimary, tone: o.onOldPrimary ? 'bad' : 'good' },
  ]
}

export function vksentConfig(ctx: SimContext): ConfigFile[] {
  const s = vksentParams(ctx.params)
  const o = vksentOutcome(s)
  return [{
    node: 'v1',
    path: 'valkey.conf (all three instances)',
    text: [
      `min-replicas-to-write ${s.minrep}`,
      'min-replicas-max-lag 10',
      'replica-read-only yes',
    ].join('\n'),
  }, {
    node: 'v2',
    path: 'sentinel.conf (each box)',
    text: ['sentinel monitor gitlab-redis 10.0.0.1 6379 2', 'sentinel down-after-milliseconds gitlab-redis 30000', 'sentinel failover-timeout gitlab-redis 180000'].join('\n'),
  }, {
    node: 'app1',
    path: s.discover ? 'app server (valkey-py, asks Sentinel)' : 'app server (pinned address)',
    text: s.discover
      ? ['sentinel = Sentinel([("10.0.0.1", 26379),', '                     ("10.0.0.2", 26379),', '                     ("10.0.0.3", 26379)])', 'db = sentinel.master_for("gitlab-redis")'].join('\n')
      : ['db = Valkey(host="10.0.0.1", port=6379)'].join('\n'),
  }, {
    node: 'app2',
    path: 'this example',
    text: [
      `2 app servers x ${VKSENT_RATE} writes/s for ${VKSENT_END} s = ${o.total} writes`,
      s.fault === 'partition' ? `partition 0 to ${VKSENT_HEAL} s; Valkey 2 promoted at ${VKSENT_PROMOTED} s` : s.fault === 'replica' ? `Valkey 3 down 0 to ${VKSENT_HEAL} s` : 'no fault',
      `kept ${o.kept}, lost ${o.lost}, NOREPLICAS ${o.noreplicas}, READONLY ${o.readonly}, timed out ${o.unreachable}`,
    ].join('\n'),
  }]
}
