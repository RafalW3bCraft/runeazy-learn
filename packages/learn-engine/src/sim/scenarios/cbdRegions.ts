import type { Params } from '../../types'
import type { ConfigFile, SimContext, Stat } from '../types'
import { COLORS, p } from '../types'

// ── Zones as cells: siloed services and an AZ drain at the edge ──
//
// Slack Engineering, "Slack's Migration to a Cellular Architecture" (Cooper Bethea, 22 August 2023): on 2021-06-30 a
// network link between one Availability Zone of us-east-1 and several others had intermittent faults, a gray failure:
// systems inside the impacted AZ saw their own backends as available, systems in the other AZs saw it as unavailable.
// A single API request may fan out into hundreds of RPCs, and with backends spread across AZs errors showed in
// frontends in all AZs. Slack's answer is siloing: a siloed service only receives traffic from within its AZ and only
// sends traffic upstream to servers in its AZ, so each AZ is a cell, and redirecting user requests away from one AZ at
// the edge drains every siloed service in it. The edge load balancers run Envoy with per-AZ weighted clusters; Rotor,
// Slack's xDS control plane, sends new weights through RTDS; a weight of zero sends all new requests to the other AZs
// while in-flight requests finish; drains move in steps of 1% and should remove traffic within 5 minutes; the drain
// must not depend on anything in the drained AZ.
// Amazon Builders' Library, "Static stability using Availability Zones": with some simplifying assumptions, a request
// through one regional service calling another avoids an impaired AZ with chance 2/3 * 2/3 = 4/9; for N regional
// services on the path it is (2/3)^N, and it stays 2/3 when the services are zonal (each calls its own AZ).
// Amazon ARC zonal shift: before shifting traffic away from an AZ you must prescale the others.
//
// The story: three AZs, A, B and C; C has the gray failure. The edge sends each new request to one AZ by weight;
// each service on the call path then calls the next one either anywhere in the region ("regional") or in its own AZ
// ("siloed"). Simplifications, all this example's: the AZs get equal weight (1 each) and equal load; every
// regional call picks each AZ with chance 1/3, independently; a request "touches" zone C if any service on its path
// runs there, and touching C is what exposes it to the failure (how many of those actually fail is not modelled);
// the drain is all or nothing (weight 0), not Slack's 1% steps; the internal calls of regional services are not
// drained by the edge, since that would need a change in every service's client; the number of services on the path
// stands for Slack's fan-out of hundreds of RPCs.

export type CbregionRouting = 'regional' | 'silo'
export interface CbregionSetup { routing: CbregionRouting; services: number; drain: boolean }

export function cbregionParams(params: Params): CbregionSetup {
  const r = String(p(params, 'routing', 'regional'))
  return {
    routing: r === 'silo' ? 'silo' : 'regional',
    services: Math.max(1, Math.min(4, Math.round(Number(p(params, 'services', 3))))),
    drain: Boolean(p(params, 'drain', false)),
  }
}

export function cbregionOutcome(s: CbregionSetup) {
  const n = s.services
  const zones = s.drain ? 2 : 3
  /** Chance that the first service the edge picks is in zone C. */
  const firstInC = s.drain ? 0 : 1 / 3
  /** Chance that a request never touches zone C. */
  const avoid = s.routing === 'silo' ? 1 - firstInC : (1 - firstInC) * Math.pow(2 / 3, n - 1)
  const touching = Math.round((1 - avoid) * 100)
  const share = Math.round(100 / zones)
  const shareC = s.drain ? 0 : share
  /** Expected cross-zone calls per request: each regional call after the first lands in another AZ 2 times in 3. */
  const crossZone = s.routing === 'silo' ? 0 : Math.round(((n - 1) * 2) / 3 * 10) / 10
  /** Where a drain has to be applied: the edge alone, or the edge and the client of every calling service. */
  const places = s.routing === 'silo' ? 1 : n
  return {
    ...s,
    zones,
    touching,
    share,
    shareC,
    crossZone,
    places,
    loadVsNormal: Math.round((3 / zones) * 100),
    contained: s.routing === 'silo',
  }
}

const zoneId = ['za', 'zb', 'zc'] as const

/** One user request per cycle: the edge picks an AZ, then the request walks the services on its path. */
export function cbregionCycle(round: number, ctx: SimContext) {
  const s = cbregionParams(ctx.params)
  const o = cbregionOutcome(s)
  if (s.drain && round % 3 === 0) {
    ctx.emit({ hops: ['rotor', 'edge'], color: COLORS.sync, tag: 'RTDS: A 1, B 1, C 0' })
    ctx.log('rotor', 'drain zone C: weight 0 pushed to every edge Envoy', 'info')
  }
  const entry = s.drain ? zoneId[round % 2] : zoneId[round % 3]
  const enteredC = entry === 'zc'
  ctx.emit({ hops: ['edge', entry], color: enteredC ? COLORS.miss : COLORS.request, tag: enteredC ? 'into zone C: slow' : `GET /history`, delay: 0.2 })
  let reachedC = enteredC
  if (s.routing === 'regional' && s.services > 1 && !enteredC) {
    // In this cycle the second service on the path lands in zone C every other round (a regional call can land anywhere).
    if (round % 2 === 1) {
      reachedC = true
      ctx.emit({ hops: [entry, 'zc'], color: COLORS.miss, tag: 'RPC to zone C: retransmits', delay: 0.9 })
    } else {
      const other = entry === 'za' ? 'zb' : 'za'
      ctx.emit({ hops: [entry, other], color: COLORS.request, tag: 'RPC across zones', delay: 0.9 })
    }
  }
  if (round % 2 === 0) {
    ctx.log('edge', `${o.touching}% of requests touch zone C (${s.routing === 'silo' ? 'siloed' : 'regional'}, ${s.services} service${s.services > 1 ? 's' : ''} on the path${s.drain ? ', zone C drained' : ''})`, o.touching ? 'warn' : 'ok')
  }
  if (reachedC) ctx.log('zc', 'gray failure: slow, degraded connections', 'err')
  return 2.2
}

export function cbregionStats(ctx: SimContext): Stat[] {
  const s = cbregionParams(ctx.params)
  const o = cbregionOutcome(s)
  return [
    { node: 'edge', label: 'Requests touching zone C', value: `${o.touching}%`, num: o.touching, tone: o.touching === 0 ? 'good' : o.touching > 34 ? 'bad' : 'neutral', failure: o.touching > 34 ? 'One bad zone reaches most requests' : undefined },
    { node: 'rotor', label: 'Places a drain must reach', value: String(o.places), num: o.places, tone: o.places === 1 ? 'good' : 'bad' },
    { node: 'za', label: 'Zone A share at the edge', value: `${o.share}%`, num: o.share },
    { node: 'za', label: 'Zone A load vs normal', value: `${o.loadVsNormal}%`, num: o.loadVsNormal, tone: o.loadVsNormal > 100 ? 'bad' : 'neutral' },
    { node: 'zb', label: 'Cross-AZ calls per request', value: String(o.crossZone), num: o.crossZone },
    { node: 'zc', label: 'Zone C share at the edge', value: `${o.shareC}%`, num: o.shareC, tone: o.shareC === 0 ? 'good' : 'neutral' },
  ]
}

export function cbregionConfig(ctx: SimContext): ConfigFile[] {
  const s = cbregionParams(ctx.params)
  const o = cbregionOutcome(s)
  return [{
    node: 'edge',
    path: 'edge Envoy route (weighted_clusters)',
    text: [
      'route:',
      '  weighted_clusters:',
      '    runtime_key_prefix: routing.az',
      '    clusters:',
      '    - name: core_az_a',
      '      weight: 1',
      '    - name: core_az_b',
      '      weight: 1',
      '    - name: core_az_c',
      `      weight: ${s.drain ? 0 : 1}`,
    ].join('\n'),
  }, {
    node: 'za',
    path: 'this example',
    text: [
      `routing between services: ${s.routing === 'silo' ? 'siloed, each calls its own AZ' : 'regional, any AZ'}`,
      `services on the call path: ${s.services}`,
      `zone C drained at the edge: ${s.drain ? 'yes' : 'no'}`,
      `requests touching zone C: ${o.touching}%`,
      `zone A and B each take ${o.share}% of new requests, ${o.loadVsNormal}% of normal`,
    ].join('\n'),
  }]
}
