import type { Params } from '../../types'
import type { ConfigFile, SimContext, Stat } from '../types'
import { COLORS, p } from '../types'

// ── How Sentinel fails over: SDOWN, ODOWN, the leader vote, the replica choice and failover-timeout ──
//
// High availability with Valkey Sentinel (valkey.io/topics/sentinel): a Sentinel marks a primary SDOWN when it gets
// no acceptable reply to PING for down-after-milliseconds; SDOWN becomes ODOWN when at least `quorum` Sentinels
// report it, gathered with SENTINEL IS-PRIMARY-DOWN-BY-ADDR. ODOWN only triggers the failover: the Sentinel that
// tries must be elected leader by a majority of the Sentinels, "or more than the majority if the quorum is set to a
// number greater than the majority". With 5 Sentinels and quorum 2, 2 can trigger it but 3 must authorize it.
// Sentinels never forget Sentinels they have seen, so a Sentinel that is down still counts in the majority. A
// Sentinel that voted for another will not try to fail over the same primary for 2 * failover-timeout.
// Replica selection skips replicas that are SDOWN, disconnected or with replica-priority 0, then sorts by lower
// replica-priority, larger replication offset, lexicographically smaller run ID.
// sentinel.conf (Valkey 9.2.2): sentinel monitor mymaster 127.0.0.1 6379 2, down-after-milliseconds 30000,
// parallel-syncs 1, failover-timeout 180000; valkey.conf: replica-priority 100.
// src/sentinel.c (9.2.2): sentinelCheckObjectivelyDown counts itself plus the Sentinels that replied "down";
// sentinelGetLeader needs max_votes >= voters / 2 + 1 (voters = every known Sentinel + itself) and >= quorum;
// sentinelVoteLeader votes once per epoch and, after voting for another Sentinel, sets failover_start_time to now
// (+ rand() % 1000 ms); sentinelStartFailoverIfNeeded refuses to start while now - failover_start_time <
// failover_timeout * 2; sentinelFailoverWaitStart aborts with -failover-abort-not-elected after
// min(10000 ms, failover-timeout); compareReplicasForPromotion sorts priority, offset, run ID.
//
// The story: 5 Sentinels on 5 machines watch one primary with two replicas. At t = 0 the primary crashes. Sentinels
// 3 to 5 can be lost first; or Sentinel 1 wins the election and crashes at once, like SENTINEL SIMULATE-FAILURE
// crash-after-election.
// Simplifications, all this example's: every reachable Sentinel marks SDOWN exactly at down-after-milliseconds
// (30000, fixed) and ODOWN is reached at the same moment; every reachable Sentinel votes for the first candidate, so
// there is no split vote; the election, REPLICAOF NO ONE and the promotion take 1 s together; after a leader crash the
// others vote at 30 s and may try again exactly 2 * failover-timeout later; replica 1 has the larger offset and both
// replicas keep replica-priority 100, so replica 1 is chosen; lost Sentinels stay down for the whole run.

export type VksentinLost = 'none' | 'one' | 'two' | 'three' | 'leader'
export interface VksentinSetup { lost: VksentinLost; quorum: number; timeout: number }

export const VKSENTIN_SENTINELS = 5
/** sentinel.conf: down-after-milliseconds 30000, in seconds. Fixed in this model. */
export const VKSENTIN_DOWN_S = 30
/** This example's: the vote, REPLICAOF NO ONE and the promotion together. */
export const VKSENTIN_ELECT_S = 1
/** sentinel.c: sentinel_election_timeout 10000 ms. */
export const VKSENTIN_ELECTION_TIMEOUT_S = 10
const LOST: Record<VksentinLost, number> = { none: 0, one: 1, two: 2, three: 3, leader: 0 }

export function vksentinParams(params: Params): VksentinSetup {
  const l = String(p(params, 'lost', 'none'))
  return {
    lost: (['one', 'two', 'three', 'leader'].includes(l) ? l : 'none') as VksentinLost,
    quorum: Math.min(5, Math.max(1, Number(p(params, 'quorum', 2)))),
    timeout: Math.max(10, Number(p(params, 'timeout', 180))),
  }
}

export function vksentinOutcome(s: VksentinSetup) {
  const known = VKSENTIN_SENTINELS
  const majority = Math.floor(known / 2) + 1
  const needed = Math.max(majority, s.quorum)
  const reachable = known - LOST[s.lost]
  const agreeing = reachable
  const odown = agreeing >= s.quorum
  const firstVotes = odown ? reachable : 0
  const firstElected = odown && firstVotes >= needed
  const electionTimeout = Math.min(VKSENTIN_ELECTION_TIMEOUT_S, s.timeout)
  const retryGap = 2 * s.timeout
  let promotedAt: number | null = null
  let votes = firstVotes
  let leader: string = 'none elected'
  let nextTry: number | null = null
  let leaderCrashed = false
  let reachableEnd = reachable
  if (firstElected && s.lost !== 'leader') {
    promotedAt = VKSENTIN_DOWN_S + VKSENTIN_ELECT_S
    leader = 'Sentinel 1, epoch 1'
  } else if (firstElected && s.lost === 'leader') {
    leaderCrashed = true
    reachableEnd = reachable - 1
    nextTry = VKSENTIN_DOWN_S + retryGap
    const stillOdown = reachableEnd >= s.quorum
    votes = stillOdown ? reachableEnd : 0
    if (stillOdown && reachableEnd >= needed) {
      promotedAt = nextTry + VKSENTIN_ELECT_S
      leader = 'Sentinel 2, epoch 2'
    } else leader = 'Sentinel 1 crashed'
  } else if (odown) {
    nextTry = VKSENTIN_DOWN_S + retryGap
  }
  return {
    ...s,
    known,
    majority,
    needed,
    reachable,
    reachableEnd,
    agreeing,
    odown,
    odownAt: odown ? VKSENTIN_DOWN_S : null,
    votes,
    firstVotes,
    elected: promotedAt !== null,
    leader,
    leaderCrashed,
    promotedAt,
    nextTry,
    abortAt: odown && !firstElected ? VKSENTIN_DOWN_S + electionTimeout : null,
    electionTimeout,
    retryGap,
    failovers: promotedAt !== null ? 1 : 0,
    chosen: promotedAt !== null ? 'replica 1' : null,
  }
}

const lostName: Record<VksentinLost, string> = {
  none: 'no Sentinel lost',
  one: 'Sentinel 5 down',
  two: 'Sentinels 4 and 5 down',
  three: 'Sentinels 3 to 5 down',
  leader: 'the leader crashes after its election',
}

type Step = (ctx: SimContext) => void

function vksentinSteps(s: VksentinSetup): Step[] {
  const o = vksentinOutcome(s)
  const normal: Step = (ctx) => {
    ctx.emit({ hops: ['sa', 'pri'], color: COLORS.request, tag: 'PING', back: true, backColor: COLORS.hit, backTag: 'PONG' })
    ctx.emit({ hops: ['sb', 'pri'], color: COLORS.request, tag: 'PING', back: true, backColor: COLORS.hit, backTag: 'PONG', delay: 0.2 })
    ctx.emit({ hops: ['pri', 'r1'], color: COLORS.sync, tag: 'replication stream', delay: 0.4 })
    ctx.emit({ hops: ['pri', 'r2'], color: COLORS.sync, tag: 'replication stream', delay: 0.5 })
    ctx.log('sa', `5 Sentinels monitor mymaster, quorum ${s.quorum}; ${lostName[s.lost]}`, 'info')
  }
  const crash: Step = (ctx) => {
    ctx.emit({ hops: ['sa', 'pri'], color: COLORS.request, tag: 'PING', dropAt: 1, dropTag: 'no reply' })
    if (o.reachable > 2) ctx.emit({ hops: ['sb', 'pri'], color: COLORS.request, tag: 'PING', dropAt: 1, dropTag: 'no reply', delay: 0.3 })
    ctx.log('pri', 't=0  the primary crashes', 'err')
    ctx.log('sb', `${o.reachable} of ${o.known} Sentinels reachable`, o.reachable >= o.needed ? 'info' : 'warn')
  }
  const detect: Step = (ctx) => {
    ctx.log('sa', `t=${VKSENTIN_DOWN_S}  +sdown master mymaster on ${o.agreeing} Sentinels`, 'warn')
    ctx.emit({ hops: ['sa', 'sb'], color: COLORS.request, tag: 'IS-MASTER-DOWN-BY-ADDR', back: true, backColor: o.odown ? COLORS.hit : COLORS.error, backTag: `${o.agreeing} say down` })
    if (o.odown) ctx.log('sa', `+odown master mymaster #quorum ${o.agreeing}/${s.quorum}`, 'warn')
    else ctx.log('sa', `no ODOWN: ${o.agreeing} agree, quorum ${s.quorum}; no failover is triggered`, 'err')
  }
  const elect: Step = (ctx) => {
    if (!o.odown) {
      ctx.emit({ hops: ['sa', 'pri'], color: COLORS.request, tag: 'PING', dropAt: 1, dropTag: 'still down' })
      ctx.log('r1', 'no election: the primary is only SDOWN', 'err')
      return
    }
    ctx.emit({ hops: ['sa', 'sb'], color: COLORS.request, tag: 'vote for Sentinel 1, epoch 1', back: true, backColor: o.firstVotes >= o.needed ? COLORS.hit : COLORS.error, backTag: `${o.firstVotes} votes of ${o.needed}` })
    ctx.log('sa', '+try-failover master mymaster', 'info')
    if (o.firstVotes < o.needed) {
      ctx.log('sa', `t=${o.abortAt}  -failover-abort-not-elected: ${o.firstVotes} votes, ${o.needed} needed`, 'err')
      ctx.log('sb', `next try not before t=${o.nextTry} (2 x failover-timeout)`, 'warn')
    } else if (o.leaderCrashed) {
      ctx.log('sa', '+elected-leader, then Sentinel 1 crashes (crash-after-election)', 'err')
      ctx.log('sb', `the voters wait 2 x failover-timeout: no new try before t=${o.nextTry}`, 'warn')
    } else ctx.log('sa', `+elected-leader master mymaster: ${o.firstVotes} votes, ${o.needed} needed`, 'ok')
  }
  const promote: Step = (ctx) => {
    if (o.promotedAt === null) {
      ctx.emit({ hops: ['sa', 'pri'], color: COLORS.request, tag: 'PING', dropAt: 1, dropTag: 'still down' })
      ctx.log('r1', 'no new primary: writes keep failing', 'err')
      return
    }
    if (o.leaderCrashed) ctx.emit({ hops: ['sa', 'sb'], color: COLORS.request, tag: 'vote for Sentinel 2, epoch 2', back: true, backColor: COLORS.hit, backTag: `${o.votes} votes` })
    ctx.emit({ hops: ['sa', 'r1'], color: COLORS.request, tag: 'REPLICAOF NO ONE', back: true, backColor: COLORS.hit, backTag: 'role: master', delay: 0.3 })
    ctx.log('r1', '+selected-slave replica 1: priority 100, largest offset', 'info')
    ctx.log('r1', `t=${o.promotedAt}  +promoted-slave replica 1`, 'ok')
  }
  const reconf: Step = (ctx) => {
    if (o.promotedAt === null) {
      ctx.log('r2', 'replica 2 still points at the dead primary', 'warn')
      return
    }
    ctx.emit({ hops: ['sa', 'r2'], color: COLORS.sync, tag: 'REPLICAOF replica 1' })
    ctx.emit({ hops: ['r1', 'r2'], color: COLORS.sync, tag: 'replication stream', delay: 0.4 })
    ctx.log('r2', '+slave-reconf-done: replica 2 follows replica 1 (parallel-syncs 1)', 'ok')
    ctx.log('sa', '+switch-master mymaster: every Sentinel takes the new configuration', 'ok')
  }
  return [normal, crash, detect, elect, promote, reconf, () => {}]
}

/** One step of the crash and the failover per cycle, then a pause before it repeats. */
export function vksentinCycle(round: number, ctx: SimContext) {
  const steps = vksentinSteps(vksentinParams(ctx.params))
  const i = round % steps.length
  steps[i](ctx)
  return i === steps.length - 1 ? 2 : 1.6
}

export function vksentinStats(ctx: SimContext): Stat[] {
  const s = vksentinParams(ctx.params)
  const o = vksentinOutcome(s)
  return [
    { node: 'pri', label: 'Primary', value: 'crashed at 0 s', tone: 'bad' },
    { node: 'pri', label: 'SDOWN after', value: `${VKSENTIN_DOWN_S} s`, num: VKSENTIN_DOWN_S },
    { node: 'sa', label: 'Sentinels agreeing', value: String(o.agreeing), num: o.agreeing, tone: o.odown ? 'good' : 'bad' },
    o.odownAt === null
      ? { node: 'sa', label: 'ODOWN at', value: 'never', tone: 'bad', failure: 'Fewer Sentinels agree than the quorum' }
      : { node: 'sa', label: 'ODOWN at', value: `${o.odownAt} s`, num: o.odownAt },
    { node: 'sa', label: 'Votes needed', value: String(o.needed), num: o.needed },
    { node: 'sa', label: 'Votes for the leader', value: String(o.votes), num: o.votes, tone: o.elected ? 'good' : 'bad' },
    { node: 'sa', label: 'Leader', value: o.leader, tone: o.elected ? 'good' : 'bad' },
    { node: 'sb', label: 'Sentinels reachable', value: String(o.reachableEnd), num: o.reachableEnd },
    o.nextTry === null
      ? { node: 'sb', label: 'Next try at', value: o.odown ? 'not needed' : 'no try: no ODOWN' }
      : { node: 'sb', label: 'Next try at', value: `${o.nextTry} s`, num: o.nextTry, tone: 'bad' },
    { node: 'sb', label: 'Election timeout', value: `${o.electionTimeout} s`, num: o.electionTimeout },
    o.promotedAt === null
      ? { node: 'r1', label: 'New primary at', value: 'never', tone: 'bad', failure: 'No Sentinel is elected to fail over' }
      : { node: 'r1', label: 'New primary at', value: `${o.promotedAt} s`, num: o.promotedAt, tone: o.promotedAt > 60 ? 'bad' : 'good' },
    { node: 'r1', label: 'Failovers completed', value: String(o.failovers), num: o.failovers },
    { node: 'r1', label: 'Chosen replica', value: o.chosen ?? 'none' },
    { node: 'r2', label: 'Replica 2 follows', value: o.chosen ? 'replica 1' : 'the dead primary' },
    { node: 'r2', label: 'failover-timeout', value: `${s.timeout} s`, num: s.timeout },
  ]
}

export function vksentinConfig(ctx: SimContext): ConfigFile[] {
  const s = vksentinParams(ctx.params)
  const o = vksentinOutcome(s)
  return [{
    node: 'sa',
    path: 'sentinel.conf (every Sentinel)',
    text: [
      'port 26379',
      `sentinel monitor mymaster 10.0.0.10 6379 ${s.quorum}`,
      `sentinel down-after-milliseconds mymaster ${VKSENTIN_DOWN_S * 1000}`,
      'sentinel parallel-syncs mymaster 1',
      `sentinel failover-timeout mymaster ${s.timeout * 1000}`,
    ].join('\n'),
  }, {
    node: 'r1',
    path: 'this example',
    text: [
      `the primary crashes at t=0; ${lostName[s.lost]}`,
      `Sentinels known 5, reachable ${o.reachable}; votes needed max(${o.majority}, quorum ${s.quorum}) = ${o.needed}`,
      o.odown ? `ODOWN at ${o.odownAt} s` : `no ODOWN: ${o.agreeing} agree, quorum ${s.quorum}`,
      o.promotedAt === null ? 'no new primary' : `replica 1 promoted at ${o.promotedAt} s`,
      'replica 1 and replica 2: replica-priority 100; replica 1 has the larger offset',
    ].join('\n'),
  }]
}
