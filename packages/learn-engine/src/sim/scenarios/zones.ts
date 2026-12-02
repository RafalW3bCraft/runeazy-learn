import type { Params } from '../../types'
import type { ConfigFile, SimContext, Stat } from '../types'
import { COLORS, p } from '../types'
import { DEMAND, PER_INSTANCE, placeInstances, ZONES } from './regions'

// ── Availability zones as failure domains: a zone failure is contained only if nothing crosses into that zone ──
//
// A teaching model of one service in three zones behind a load balancer. Every request makes one outbound call
// through a NAT gateway (to a payment provider, say). The NAT gateway is either one per zone, each zone using its
// own, or a single one in zone A that every zone uses. Zone A then fails in one of two ways: it goes down, which
// health checks see, or it turns gray, failing half of what touches it while health checks still pass. A zonal
// shift tells the load balancer to stop sending to zone A. Demand and per-instance capacity are the regions
// lesson's teaching constants; the rest is exact arithmetic over the placement.

export type NatPlacement = 'each' | 'zone-a'
export type ZoneFault = 'none' | 'down' | 'gray'
export interface ZoneSetup { instances: number; nat: NatPlacement; fault: ZoneFault; shift: boolean }
/** Share of requests a gray zone fails, each time a request touches it. */
export const GRAY_FAILS = 0.5
const NAME = ['Zone A', 'Zone B', 'Zone C']
const zoneNode = (i: number) => `z${ZONES[i]}`

export function zoneParams(params: Params): ZoneSetup {
  return {
    instances: Number(p(params, 'instances', 9)),
    nat: p(params, 'nat', 'each') as NatPlacement,
    fault: p(params, 'fault', 'none') as ZoneFault,
    shift: p(params, 'shift', 'off') === 'on',
  }
}

/** The zone whose NAT gateway an instance in zone `i` uses. */
export const natZone = (i: number, nat: NatPlacement) => (nat === 'each' ? i : 0)

export function zoneOutcome(s: ZoneSetup) {
  const perZone = placeInstances(s.instances, 3)
  const down = (z: number) => z === 0 && s.fault === 'down'
  const gray = (z: number) => z === 0 && s.fault === 'gray'
  // Health checks call the instance only, so they fail for a dead zone and pass for a gray one.
  const detected = (z: number) => down(z)
  const receiving = perZone.map((n, z) => (detected(z) || (s.shift && z === 0) ? 0 : n))
  const inService = receiving.reduce((a, b) => a + b, 0)
  const capacity = inService * PER_INSTANCE
  const accepted = Math.min(DEMAND, capacity)
  // A request succeeds if its instance and its NAT gateway both answer: a dead zone answers nothing, a gray one half.
  const ok = (z: number) => (down(z) ? 0 : gray(z) ? 1 - GRAY_FAILS : 1)
  let served = 0, crossZone = 0
  receiving.forEach((n, z) => {
    if (!n) return
    const share = (accepted * n) / inService
    served += share * ok(z) * ok(natZone(z, s.nat))
    if (natZone(z, s.nat) !== z) crossZone += share
  })
  const failedPct = Math.round(((DEMAND - served) / DEMAND) * 1000) / 10
  return {
    perZone, receiving, inService, capacity, accepted,
    served: Math.round(served),
    failedPct,
    shedPct: Math.round(((DEMAND - accepted) / DEMAND) * 1000) / 10,
    crossZonePct: accepted ? Math.round((crossZone / accepted) * 100) : 0,
    loadPct: inService ? Math.round((accepted / capacity) * 100) : 0,
    healthy: perZone.map((_, z) => !detected(z)),
    /** Zones whose failure would take the whole service down: here, the zone holding a shared NAT gateway. */
    singlePoints: s.nat === 'zone-a' ? 1 : 0,
  }
}

export function zoneCycle(round: number, ctx: SimContext) {
  const s = zoneParams(ctx.params)
  const o = zoneOutcome(s)
  if (round % 4 === 3) {
    o.perZone.forEach((n, z) => {
      if (!n) return
      const dead = !o.healthy[z]
      ctx.emit({ hops: ['lb', zoneNode(z)], color: dead ? COLORS.error : COLORS.sync, tag: 'GET /health', ...(dead ? { dropAt: 1, dropTag: 'no answer' } : { back: true, backColor: COLORS.hit, backTag: '200' }) })
    })
    if (s.fault === 'gray') ctx.log('lb', 'Zone A answers its health checks: the checks call the instance only, not the path a real request takes', 'warn')
    else ctx.log('lb', o.healthy[0] ? 'all targets healthy' : 'Zone A fails its health checks: its targets are taken out of service', o.healthy[0] ? 'ok' : 'warn')
    return 2
  }
  ctx.emit({ hops: ['users', 'lb'], color: COLORS.request, tag: `${DEMAND} req/s` })
  let delay = 1
  o.receiving.forEach((n, z) => {
    if (!n) return
    const via = natZone(z, s.nat)
    const zoneBad = s.fault !== 'none' && z === 0
    const natBad = s.fault !== 'none' && via === 0
    const natNode = `nat${ZONES[via]}`
    ctx.emit({ hops: ['lb', zoneNode(z)], color: zoneBad ? COLORS.error : COLORS.request, tag: `${n} instance${n === 1 ? '' : 's'}`, delay, ...(zoneBad ? { dropAt: 1, dropTag: 'half fail' } : {}) })
    const hops = [zoneNode(z), natNode, 'api']
    if (s.fault === 'down' && via === 0) ctx.emit({ hops, color: COLORS.error, tag: via === z ? 'outbound' : 'outbound, cross-zone', delay: delay + 1, dropAt: 1, dropTag: 'NAT unreachable' })
    else ctx.emit({ hops, color: natBad ? COLORS.miss : COLORS.write, tag: via === z ? 'outbound' : 'outbound, cross-zone', delay: delay + 1, ...(natBad ? { dropAt: 1, dropTag: 'half fail' } : { back: true, backColor: COLORS.hit, backTag: '200' }) })
    delay += 0.35
  })
  if (o.accepted < DEMAND) {
    ctx.emit({ hops: ['users', 'lb'], color: COLORS.error, tag: 'over capacity', delay: 0.6, dropAt: 1, dropTag: '503' })
    ctx.log('lb', `${o.inService} instances in service take ${o.capacity} of ${DEMAND} req/s: ${o.shedPct}% are turned away`, 'warn')
  }
  if (s.shift) ctx.log('lb', 'zonal shift: Zone A gets no new requests; its instances stay running', 'info')
  ctx.log('users', o.failedPct ? `${o.failedPct}% of requests fail` : `all ${DEMAND} req/s succeed`, o.failedPct ? 'err' : 'ok')
  if (s.nat === 'zone-a') ctx.log('api', `${o.crossZonePct}% of outbound calls cross into Zone A for its NAT gateway`, s.fault === 'none' ? 'info' : 'err')
  return delay + 2.2
}

export function zoneStats(ctx: SimContext): Stat[] {
  const s = zoneParams(ctx.params)
  const o = zoneOutcome(s)
  return [
    { node: 'users', label: 'Requests failed', value: `${o.failedPct}%`, num: o.failedPct, tone: o.failedPct ? 'bad' : 'good', ...(o.failedPct ? { failure: `${o.failedPct}% of requests fail` } : {}) },
    { node: 'lb', label: 'Instances in service', value: `${o.inService} of ${s.instances}`, num: o.inService },
    { node: 'lb', label: 'Load per instance', value: `${o.loadPct}%`, num: o.loadPct, tone: o.loadPct > 100 ? 'bad' : 'neutral' },
    { node: 'lb', label: 'Turned away', value: `${o.shedPct}%`, num: o.shedPct, tone: o.shedPct ? 'bad' : 'good' },
    { node: 'za', label: 'Zone A health check', value: o.healthy[0] ? 'passing' : 'failing', num: o.healthy[0] ? 1 : 0, tone: s.fault === 'gray' ? 'bad' : o.healthy[0] ? 'good' : 'neutral' },
    { node: 'api', label: 'Cross-zone calls', value: `${o.crossZonePct}%`, num: o.crossZonePct, tone: o.crossZonePct ? 'bad' : 'good' },
    { node: 'nata', label: 'Single-zone dependencies', value: String(o.singlePoints), num: o.singlePoints, tone: o.singlePoints ? 'bad' : 'good' },
  ]
}

export function zoneConfig(ctx: SimContext): ConfigFile[] {
  const s = zoneParams(ctx.params)
  const o = zoneOutcome(s)
  const rows = o.perZone.map((n, z) => `${NAME[z]}: ${n} instances -> NAT in ${NAME[natZone(z, s.nat)]}${o.receiving[z] ? '' : '   (no traffic)'}`)
  return [
    { node: 'lb', path: 'placement and routes', text: `${rows.join('\n')}\ndemand: ${DEMAND} req/s, ${PER_INSTANCE} per instance` },
    { node: 'za', path: 'Zone A', text: `fault: ${s.fault === 'none' ? 'none' : s.fault === 'down' ? 'down (health checks fail)' : `gray (${GRAY_FAILS * 100}% of what touches it fails; health checks pass)`}\nzonal shift: ${s.shift ? 'on (no new requests to Zone A)' : 'off'}` },
    { node: 'users', path: 'outcome', text: `in service: ${o.inService} instances, ${o.capacity} req/s\naccepted: ${o.accepted} req/s, succeeded: ${o.served} req/s\nfailed: ${o.failedPct}%  cross-zone outbound: ${o.crossZonePct}%` },
  ]
}
