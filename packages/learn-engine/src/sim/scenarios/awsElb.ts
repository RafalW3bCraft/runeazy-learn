import type { Params } from '../../types'
import type { ConfigFile, SimContext, Stat } from '../types'
import { COLORS, p } from '../types'

// ── Elastic Load Balancing: cross-zone load balancing and target health ──
//
// Elastic Load Balancing User Guide, "How Elastic Load Balancing works": enabling an Availability Zone creates a load
// balancer node there. In the guide's example of two zones with 2 and 8 targets, each node receives 50% of the client
// traffic; with cross-zone load balancing off a node distributes only to the targets in its own zone, so each of the
// 2 targets receives 25% and each of the 8 receives 6.25%; with it on, each of the 10 receives 10%. Cross-zone is
// always on at the load balancer level for Application Load Balancers (it can be turned off per target group) and
// off by default for Network Load Balancers. Health checks (ALB and NLB guides): HealthCheckIntervalSeconds defaults
// to 30 (range 5-300), UnhealthyThresholdCount to 2 and HealthyThresholdCount to 5 consecutive checks. NLB guide: if
// a target group has no healthy target in an enabled zone, that zone's IP address is removed from DNS.
// This example's numbers: 800 requests a second over 10 targets that each serve 100 a second. Simplifications: the
// split inside a node's scope is even (round robin; a Network Load Balancer picks a target per connection with a
// flow hash); a failed target is removed after threshold x interval seconds, ignoring where in the interval it
// failed and the check timeout; a zone with no healthy target leaves DNS at once, ignoring the 60-second TTL of the
// DNS record; requests above a target's 100 a second are counted as over capacity, not followed further.

export interface ElbSetup { cross: boolean; zoneA: number; fail: string }

export const ELB_TARGETS = 10
export const ELB_RATE = 800
export const ELB_PER_TARGET = 100
export const ELB_INTERVAL = 30
export const ELB_UNHEALTHY_THRESHOLD = 2
export const ELB_HEALTHY_THRESHOLD = 5

export function elbParams(params: Params): ElbSetup {
  return { cross: Boolean(p(params, 'cross', false)), zoneA: Number(p(params, 'zoneA', 2)), fail: String(p(params, 'fail', 'none')) }
}

const percent = (rate: number) => Math.round((rate * 10000) / ELB_RATE) / 100

export function elbOutcome(s: ElbSetup) {
  const a = Math.min(5, Math.max(1, Math.round(s.zoneA)))
  const b = ELB_TARGETS - a
  const failed = s.fail !== 'none'
  const interval = failed ? Number(s.fail) : ELB_INTERVAL
  const detect = ELB_UNHEALTHY_THRESHOLD * interval
  const half = ELB_RATE / 2
  // What the target that fails was receiving while every target was healthy.
  const before = s.cross ? ELB_RATE / ELB_TARGETS : half / a
  // After the load balancer has taken the failed zone A target out of service.
  const healthyA = failed ? a - 1 : a
  const healthy = healthyA + b
  const zoneOut = !s.cross && healthyA === 0
  const perA = healthyA === 0 ? 0 : s.cross ? ELB_RATE / healthy : half / healthyA
  const perB = s.cross || zoneOut ? ELB_RATE / healthy : half / b
  const over = healthyA * Math.max(0, perA - ELB_PER_TARGET) + b * Math.max(0, perB - ELB_PER_TARGET)
  return {
    a, b, healthyA, healthy, interval, detect, zoneOut,
    recover: ELB_HEALTHY_THRESHOLD * interval,
    nodeA: zoneOut ? 0 : 50,
    nodeB: zoneOut ? 100 : 50,
    perA: Math.round(perA),
    perB: Math.round(perB),
    shareA: percent(perA),
    shareB: percent(perB),
    over: Math.round(over),
    sentToFailed: failed ? Math.round(before * detect) : 0,
    beforeFailure: Math.round(before),
  }
}

/** Each cycle: a second of traffic, a round of health checks and, if a target fails, its removal and the traffic after. */
export function elbCycle(round: number, ctx: SimContext) {
  const s = elbParams(ctx.params)
  const o = elbOutcome(s)
  const failed = s.fail !== 'none'
  const half = ELB_RATE / 2
  const turn = round % (failed ? 5 : 3)
  if (turn === (failed ? 4 : 2)) return 1.4
  // Turns 0 and 1 show the state before the target is removed; turns 2 and 3 the state after.
  const after = failed && turn >= 2
  const state = after ? o : elbOutcome({ ...s, fail: 'none' })
  const traffic = () => {
    if (state.nodeA) ctx.emit({ hops: ['clients', 'nodeA'], color: COLORS.request, tag: `${(ELB_RATE * state.nodeA) / 100}/s` })
    ctx.emit({ hops: ['clients', 'nodeB'], color: COLORS.request, tag: `${(ELB_RATE * state.nodeB) / 100}/s` })
    const hotA = state.perA > ELB_PER_TARGET
    if (s.cross) {
      for (const node of ['nodeA', 'nodeB']) {
        ctx.emit({ hops: [node, 'zoneA'], color: COLORS.request, tag: `${state.perA}/s each`, back: true, backColor: COLORS.hit, delay: 0.4 })
        ctx.emit({ hops: [node, 'zoneB'], color: COLORS.request, tag: `${state.perB}/s each`, back: true, backColor: COLORS.hit, delay: 0.5 })
      }
    } else {
      if (state.nodeA) ctx.emit({ hops: ['nodeA', 'zoneA'], color: hotA ? COLORS.miss : COLORS.request, tag: `${half}/s to ${state.healthyA}`, back: true, backColor: hotA ? COLORS.miss : COLORS.hit, delay: 0.4 })
      ctx.emit({ hops: ['nodeB', 'zoneB'], color: COLORS.request, tag: `${(ELB_RATE * state.nodeB) / 100}/s to ${state.b}`, back: true, backColor: COLORS.hit, delay: 0.5 })
    }
  }
  if (turn === 0) {
    traffic()
    ctx.log('zoneA', `${state.healthyA} target${state.healthyA === 1 ? '' : 's'}, ${state.perA} req/s each (${state.shareA}% of the traffic); each serves ${ELB_PER_TARGET}${state.over ? `: ${state.over} req/s over capacity` : ''}`, state.over ? 'warn' : 'ok')
    ctx.log('zoneB', `${state.b} targets, ${state.perB} req/s each (${state.shareB}% of the traffic)`, 'info')
  } else if (turn === 1) {
    ctx.emit({ hops: ['nodeA', 'zoneA'], color: COLORS.sync, tag: failed ? 'health check 1' : 'health checks', back: !failed, backColor: COLORS.hit })
    ctx.emit({ hops: ['nodeB', 'zoneB'], color: COLORS.sync, tag: 'health checks', back: true, backColor: COLORS.hit, delay: 0.2 })
    if (failed) {
      ctx.emit({ hops: ['zoneA', 'nodeA'], color: COLORS.error, tag: `1 of ${ELB_UNHEALTHY_THRESHOLD} failed`, reply: true, delay: 0.7 })
      ctx.log('nodeA', `one zone A target stopped answering; it stays in service and is still sent ${o.beforeFailure} req/s`, 'warn')
    } else {
      ctx.log('nodeA', `health checks every ${ELB_INTERVAL} s: out after ${ELB_UNHEALTHY_THRESHOLD} failures in a row, back after ${ELB_HEALTHY_THRESHOLD} successes`, 'info')
    }
  } else if (turn === 2) {
    ctx.emit({ hops: ['nodeA', 'zoneA'], color: COLORS.sync, tag: 'health check 2' })
    ctx.emit({ hops: ['zoneA', 'nodeA'], color: COLORS.error, tag: `${ELB_UNHEALTHY_THRESHOLD} of ${ELB_UNHEALTHY_THRESHOLD} failed`, reply: true, delay: 0.7 })
    ctx.log('nodeA', `target unhealthy after ${o.detect} s (${ELB_UNHEALTHY_THRESHOLD} checks, ${o.interval} s apart): ${o.sentToFailed} requests were sent to it`, 'err')
    if (o.zoneOut) ctx.log('nodeA', 'no healthy target left in zone A: this node leaves DNS and clients use zone B', 'warn')
  } else {
    traffic()
    ctx.log('zoneA', o.healthyA ? `${o.healthyA} healthy, ${o.perA} req/s each${o.over ? `: ${o.over} req/s over capacity` : ''}` : 'no healthy target; the zone gets no traffic', o.over ? 'err' : 'ok')
  }
  return 1.3
}

export function elbStats(ctx: SimContext): Stat[] {
  const s = elbParams(ctx.params)
  const o = elbOutcome(s)
  return [
    { node: 'zoneA', label: 'Over capacity per second', value: String(o.over), num: o.over, tone: o.over ? 'bad' : 'good' },
    { node: 'zoneA', label: 'Zone A per target', value: `${o.perA}/s`, num: o.perA, tone: o.perA > ELB_PER_TARGET ? 'bad' : 'good' },
    { node: 'zoneA', label: 'Zone A target share', value: `${o.shareA}%`, num: o.shareA },
    { node: 'zoneA', label: 'Sent to failed target', value: String(o.sentToFailed), num: o.sentToFailed, tone: o.sentToFailed ? 'bad' : 'good' },
    { node: 'zoneB', label: 'Zone B per target', value: `${o.perB}/s`, num: o.perB, tone: o.perB > ELB_PER_TARGET ? 'bad' : 'good' },
    { node: 'zoneB', label: 'Zone B target share', value: `${o.shareB}%`, num: o.shareB },
    { node: 'nodeA', label: 'Node A traffic', value: `${o.nodeA}%`, num: o.nodeA },
    { node: 'nodeA', label: 'Unhealthy after', value: `${o.detect} s`, num: o.detect },
    { node: 'nodeB', label: 'Node B traffic', value: `${o.nodeB}%`, num: o.nodeB },
    { node: 'clients', label: 'Requests', value: `${ELB_RATE}/s`, num: ELB_RATE },
  ]
}

export function elbConfig(ctx: SimContext): ConfigFile[] {
  const s = elbParams(ctx.params)
  const o = elbOutcome(s)
  return [
    { node: 'nodeA', path: 'target group attributes and health check', text: `load_balancing.cross_zone.enabled: ${s.cross}\nHealthCheckIntervalSeconds: ${o.interval}\nUnhealthyThresholdCount: ${ELB_UNHEALTHY_THRESHOLD}  -> out after ${o.detect} s\nHealthyThresholdCount: ${ELB_HEALTHY_THRESHOLD}  -> back after ${o.recover} s` },
    { node: 'zoneA', path: 'this example', text: `${ELB_RATE} req/s, ${ELB_TARGETS} targets, ${ELB_PER_TARGET} req/s each at most\nzone A: ${o.healthyA} healthy of ${o.a}, zone B: ${o.b}\n${s.cross ? `cross-zone on: ${ELB_RATE} / ${o.healthy} = ${o.perA} req/s each` : o.zoneOut ? `zone A out of DNS: ${ELB_RATE} / ${o.b} = ${o.perB} req/s each in zone B` : `cross-zone off: ${ELB_RATE / 2} / ${o.healthyA} = ${o.perA} in A, ${ELB_RATE / 2} / ${o.b} = ${o.perB} in B`}` },
  ]
}
