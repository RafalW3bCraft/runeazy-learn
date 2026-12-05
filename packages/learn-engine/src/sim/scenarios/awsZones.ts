import type { Params } from '../../types'
import type { ConfigFile, SimContext, Stat } from '../types'
import { COLORS, p } from '../types'

// ── Availability Zones and static stability ──
//
// AWS Regions and Availability Zones (AWS docs): each Region has at least three Availability Zones; an AZ ID such as
// euw1-az1 is the same physical location in every account, while in the oldest Regions, for accounts created before
// November 2025, AZ codes (eu-west-1a) are mapped independently per account. "Static stability using Availability
// Zones" (Amazon Builders' Library): AWS runs load-balanced services in an Auto Scaling group across three or more
// AZs and overprovisions so the remaining AZs carry the load if one is impaired: with three AZs, by 50 percent, so each
// AZ runs at about 66 percent of its load-tested level. Instances in an impaired AZ fail health checks and the load
// balancer shifts traffic away; a statically stable service needs no new instances (no control-plane action) during
// the impairment. This example's numbers: a peak of 600 requests a second and 100 a second per instance at its
// load-tested level, so peak needs 6 healthy instances.

export type ZonesProvision = 'peak' | 'static'
export interface ZonesSetup { zones: number; provision: ZonesProvision; failed: boolean }

export const ZONES_DEMAND = 600
export const ZONES_PER_INSTANCE = 100
export const ZONES_NEED = ZONES_DEMAND / ZONES_PER_INSTANCE
export const ZONE_IDS = ['euw1-az1', 'euw1-az2', 'euw1-az3']

export function zonesParams(params: Params): ZonesSetup {
  return { zones: Number(p(params, 'zones', '3')), provision: p(params, 'provision', 'static') as ZonesProvision, failed: Boolean(p(params, 'failed', false)) }
}

export function zonesOutcome(s: ZonesSetup) {
  // enough per zone for peak across all zones, or across all zones but one
  const perZone = Math.ceil(ZONES_NEED / (s.provision === 'static' ? s.zones - 1 : s.zones))
  const total = perZone * s.zones
  const healthy = s.failed ? total - perZone : total
  const capacity = healthy * ZONES_PER_INSTANCE
  const served = Math.min(ZONES_DEMAND, capacity)
  return {
    perZone, total, healthy, capacity, served,
    dropped: ZONES_DEMAND - served,
    load: Math.round((ZONES_DEMAND / capacity) * 100),
    toLaunch: Math.max(0, ZONES_NEED - healthy),
    over: Math.round((total / ZONES_NEED - 1) * 100),
    perInstance: Math.round(ZONES_DEMAND / healthy),
  }
}

/** Requests reach the load balancer; it spreads them over the healthy zones; an impaired zone gets none. */
export function zonesCycle(round: number, ctx: SimContext) {
  const s = zonesParams(ctx.params)
  const o = zonesOutcome(s)
  const live = s.failed ? s.zones - 1 : s.zones
  const share = Math.round(o.served / live)
  ctx.emit({ hops: ['users', 'alb'], color: COLORS.request, tag: `${ZONES_DEMAND} req/s` })
  for (let z = 0; z < s.zones; z++) {
    const id = `az${z + 1}`
    if (s.failed && z === 0) ctx.emit({ hops: ['alb', id], color: COLORS.error, dropAt: 1, dropTag: 'failing checks', delay: 0.5 })
    else ctx.emit({ hops: ['alb', id], color: o.load > 100 ? COLORS.miss : COLORS.request, tag: `${share} req/s`, back: true, backColor: o.load > 100 ? COLORS.miss : COLORS.hit, delay: 0.5 })
  }
  if (o.dropped) ctx.emit({ hops: ['alb', 'users'], color: COLORS.error, tag: `${o.dropped} req/s dropped`, reply: true, delay: 1.2 })
  if (o.toLaunch) ctx.emit({ hops: ['asg', 'alb'], color: COLORS.miss, tag: `launch ${o.toLaunch} more`, delay: 0.8 })
  const turn = round % 3
  if (turn === 0) ctx.log('alb', `target group: ${o.healthy} healthy targets in ${ZONE_IDS.slice(s.failed ? 1 : 0, s.zones).join(', ')}`, 'info')
  if (turn === 1 && s.failed) ctx.log('alb', `${ZONE_IDS[0]}: ${o.perZone} targets failing health checks; traffic shifted to the other zones`, 'warn')
  if (turn === 2) ctx.log('alb', `each healthy instance at ${o.load}% of its load-tested level${o.dropped ? `; ${o.dropped} req/s cannot be served` : ''}`, o.load > 100 ? 'err' : 'ok')
  if (turn === 2 && o.toLaunch) ctx.log('asg', `capacity short by ${o.toLaunch} instances: recovery now depends on launching new instances during the event`, 'warn')
  if (turn === 2 && !o.toLaunch && s.failed) ctx.log('asg', 'no new instances needed: the remaining zones already carry peak', 'ok')
  return 1.8
}

export function zonesStats(ctx: SimContext): Stat[] {
  const s = zonesParams(ctx.params)
  const o = zonesOutcome(s)
  return [
    { node: 'users', label: 'Requests dropped', value: String(o.dropped), num: o.dropped, tone: o.dropped ? 'bad' : 'good' },
    { node: 'alb', label: 'Load vs tested', value: `${o.load}%`, num: o.load, tone: o.load > 100 ? 'bad' : 'good', failure: s.failed ? `Zone ${ZONE_IDS[0]} impaired` : undefined },
    { node: 'asg', label: 'Instances', value: String(o.total), num: o.total },
    { node: 'asg', label: 'Instances to launch', value: String(o.toLaunch), num: o.toLaunch, tone: o.toLaunch ? 'bad' : 'good' },
    ...[0, 1, 2].map((z): Stat => {
      const used = z < s.zones
      const down = s.failed && z === 0
      return { node: `az${z + 1}`, label: 'State', value: !used ? 'not used' : down ? `${o.perZone} failing` : `${o.perZone} serving`, tone: !used ? 'neutral' : down ? 'bad' : 'good' }
    }),
  ]
}

export function zonesConfig(ctx: SimContext): ConfigFile[] {
  const s = zonesParams(ctx.params)
  const o = zonesOutcome(s)
  return [
    {
      node: 'asg',
      path: 'Auto Scaling group (eu-west-1)',
      text: [
        `zones (AZ IDs): ${ZONE_IDS.slice(0, s.zones).join(', ')}`,
        `desired capacity: ${o.total}   (${o.perZone} per zone)`,
        s.provision === 'static'
          ? `sized so ${s.zones - 1} zones carry peak: ${ZONES_NEED} needed, ${o.over}% extra`
          : `sized for peak across all ${s.zones} zones: no spare zone`,
        'health check type: ELB',
      ].join('\n'),
    },
    {
      node: 'alb',
      path: 'this example',
      text: `peak ${ZONES_DEMAND} req/s; ${ZONES_PER_INSTANCE} req/s per instance at its load-tested level\nhealthy now: ${o.healthy} instances = ${o.capacity} req/s`,
    },
  ]
}
