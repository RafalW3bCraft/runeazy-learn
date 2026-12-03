import type { Params } from '../../types'
import type { ConfigFile, SimContext, Stat } from '../types'
import { COLORS, p } from '../types'

// ── Control plane and data plane: what keeps working when the control plane does not ──
//
// A service runs on servers in three Availability Zones, behind a load balancer; demand is 100 units. The control
// plane launches servers and pushes configuration; the data plane serves requests. Statically stable servers keep
// a local copy of their configuration and keep serving while the control plane is down; servers that look up the
// control plane for every request fail with it. Overprovisioned by 50% (AWS: each zone at 66% of tested capacity),
// losing a zone leaves 100 units, enough for all demand without launching anything. Planned at exactly 100, losing
// a zone leaves 66.7 units until replacements are launched, which needs the control plane. When the control plane
// comes back, the data-plane fleet (100 times its size, as AWS describes; 10,000 servers here) asks it for updates:
// all within one second, or spread with jitter over 60 seconds. The control plane's capacity, 2,000 requests a
// second, is an assumption.

export const DEMAND = 100
export const FLEET = 10_000
export const CP_CAPACITY = 2000
export const JITTER_S = 60
export interface CtlSetup { control: string; data: string; plan: string; zone: string; reconnect: string }

export function ctlParams(params: Params): CtlSetup {
  return {
    control: String(p(params, 'control', 'up')),
    data: String(p(params, 'data', 'static')),
    plan: String(p(params, 'plan', 'over')),
    zone: String(p(params, 'zone', 'ok')),
    reconnect: String(p(params, 'reconnect', 'jitter')),
  }
}

const r1 = (x: number) => Math.round(x * 10) / 10

export function ctlOutcome(s: CtlSetup) {
  const up = s.control === 'up'
  const perZone = (s.plan === 'over' ? 150 : 100) / 3
  const zones = s.zone === 'impaired' ? 2 : 3
  let capacity = perZone * zones
  const short = capacity < DEMAND
  const launched = short && up
  if (launched) capacity = DEMAND
  const needsCp = s.data === 'lookup'
  const servedPct = needsCp && !up ? 0 : Math.round(Math.min(1, capacity / DEMAND) * 100)
  const burst = s.reconnect === 'burst' ? FLEET : FLEET / JITTER_S
  return {
    up, capacity: r1(capacity), launched, needsCp,
    servedPct,
    headroomPct: Math.round(Math.max(0, capacity / DEMAND - 1) * 100),
    reconnectRps: Math.round(burst),
    reconnectPct: Math.round((burst / CP_CAPACITY) * 100),
    loadPct: Math.round((DEMAND / capacity) * 100),
  }
}

/** Requests flow through the data plane; the control plane launches servers and pushes configuration. */
export function ctlCycle(round: number, ctx: SimContext) {
  const s = ctlParams(ctx.params)
  const o = ctlOutcome(s)
  if (o.servedPct === 0) {
    ctx.emit({ hops: ['users', 'lb', 'servers', 'control'], color: COLORS.error, tag: 'look up config', dropAt: 3, dropTag: 'control plane down' })
    ctx.log('servers', 'every request asks the control plane, which is down: nothing is served', 'err')
  } else {
    ctx.emit({ hops: ['users', 'lb', 'servers'], color: o.servedPct < 100 ? COLORS.miss : COLORS.hit, tag: `${o.servedPct}% served` })
    ctx.log('servers', `capacity ${o.capacity} for demand ${DEMAND}: ${o.servedPct}% served${o.up ? '' : ', on the last known configuration'}`, o.servedPct < 100 ? 'warn' : 'ok')
  }
  if (o.up) {
    ctx.emit({ hops: ['control', 'servers'], color: COLORS.sync, tag: o.launched ? 'launch replacements' : 'config update', delay: 0.6 })
  } else {
    ctx.emit({ hops: ['control', 'servers'], color: COLORS.error, tag: 'no updates', delay: 0.6, dropAt: 0, dropTag: 'control plane down' })
  }
  if (s.zone === 'impaired') ctx.log('zone', `one of three zones impaired: ${o.launched ? 'replacements launched in the other two' : s.plan === 'over' ? 'the other two already have the capacity' : 'cannot launch replacements'}`, o.servedPct < 100 ? 'err' : 'warn')
  if (round % 3 === 2) {
    ctx.emit({ hops: ['servers', 'control'], color: o.reconnectPct > 100 ? COLORS.error : COLORS.sync, tag: `${o.reconnectRps.toLocaleString('en-GB')} req/s on reconnect`, delay: 1.2 })
    if (o.reconnectPct > 100) ctx.log('control', `${FLEET.toLocaleString('en-GB')} servers call at once: ${o.reconnectPct}% of capacity`, 'err')
  }
  return 2.6
}

export function ctlStats(ctx: SimContext): Stat[] {
  const s = ctlParams(ctx.params)
  const o = ctlOutcome(s)
  return [
    { node: 'users', label: 'Requests served', value: `${o.servedPct}%`, num: o.servedPct, tone: o.servedPct < 100 ? 'bad' : 'good', ...(o.servedPct < 100 ? { failure: `${100 - o.servedPct}% of requests fail` } : {}) },
    { node: 'servers', label: 'Capacity for demand 100', value: String(o.capacity), num: o.capacity },
    { node: 'zone', label: 'Spare capacity', value: `${o.headroomPct}%`, num: o.headroomPct },
    { node: 'control', label: 'Can launch servers', value: o.up ? 'yes' : 'no', num: o.up ? 1 : 0, tone: o.up ? 'good' : 'bad' },
    { node: 'servers', label: 'Configuration', value: o.up ? 'current' : 'last known', num: o.up ? 1 : 0 },
    { node: 'control', label: 'Reconnect load', value: `${o.reconnectPct}%`, num: o.reconnectPct, tone: o.reconnectPct > 100 ? 'bad' : 'good' },
  ]
}

export function ctlConfig(ctx: SimContext): ConfigFile[] {
  const s = ctlParams(ctx.params)
  const o = ctlOutcome(s)
  return [
    { node: 'servers', path: 'capacity', text: `${s.plan === 'over' ? 'overprovisioned: 150 across 3 zones' : 'exact: 100 across 3 zones'}, ${r1((s.plan === 'over' ? 150 : 100) / 3)} each\nzones serving: ${s.zone === 'impaired' ? 2 : 3}; demand is ${o.loadPct}% of capacity\ncapacity now: ${o.capacity}${o.launched ? ' (replacements launched)' : ''}` },
    { node: 'control', path: 'control plane', text: `state: ${s.control}\ndata plane ${o.needsCp ? 'looks up every request' : 'keeps a local copy (statically stable)'}\nreconnect: ${FLEET.toLocaleString('en-GB')} servers ${s.reconnect === 'burst' ? 'within 1 s' : `over ${JITTER_S} s`} = ${o.reconnectRps.toLocaleString('en-GB')} req/s of ${CP_CAPACITY.toLocaleString('en-GB')} (assumed)` },
  ]
}
